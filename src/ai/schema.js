import { RECIPES, buildRecipeParts } from './recipes.js';
import { WOOD_FINISHES } from '../catalogs/materials.js';

const number = (minimum, maximum) => ({ type: 'number', minimum, maximum });
const vector = (min, max) => ({ type: 'array', minItems: 3, maxItems: 3, items: number(min, max) });
const object = (properties, required) => ({ type: 'object', additionalProperties: false, properties, required });
const choice = values => ({ type: 'string', enum: values });
const material = object({
  type: choice(['wood', 'metal', 'marble', 'fabric', 'mirror', 'glass', 'emissive', 'matte']),
  finish: choice(Object.keys(WOOD_FINISHES)),
  color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
  roughness: number(0, 1)
}, ['type']);

const part = object({
  shape: choice(['box', 'cylinder', 'sphere', 'torus', 'cone', 'arch']),
  pos: vector(-4, 4), size: vector(0.001, 4), rot: vector(-2 * Math.PI, 2 * Math.PI),
  radiusBottom: number(0, 2), arc: number(0.001, 2 * Math.PI), bevel: number(0, 0.05), mat: material,
  role: choice(['leg', 'body', 'top', 'handle', 'seat', 'decor'])
}, ['shape', 'pos', 'size', 'mat']);

// JSON Schema is shared by the provider prompts and the local validator.
// Limits are in metres, with Y vertical. Recipe-only metadata stays local.
export const MODEL_SCHEMA = object({
  name: { type: 'string', minLength: 1, maxLength: 120, pattern: '^[^<>]+$' },
  w: number(0.2, 3.5), d: number(0.2, 3), h: number(0.15, 2.45),
  parts: { type: 'array', minItems: 1, maxItems: 128, items: part }
}, ['w', 'd', 'h', 'parts']);

const specSchema = object({
  ...MODEL_SCHEMA.properties, recipe: choice(RECIPES),
  mainMat: material, accentMetal: material, fabricMat: material
}, MODEL_SCHEMA.required);

export class ModelValidationError extends Error {}

// Deliberately limited to keywords in this fixed schema. Never execute a
// provider's schema, patterns or code. Keep errors free of model content.
function check(value, rule, path) {
  function requireValid(condition) {
    if (!condition) throw new ModelValidationError('Invalid model at ' + path);
  }
  switch (rule.type) {
    case 'object':
      requireValid(value !== null && typeof value === 'object' && !Array.isArray(value));
      for (const key of rule.required) requireValid(Object.hasOwn(value, key));
      for (const key of Object.keys(value)) {
        requireValid(Object.hasOwn(rule.properties, key));
        check(value[key], rule.properties[key], path + '.' + key);
      }
      break;
    case 'array':
      requireValid(Array.isArray(value) && value.length >= rule.minItems && value.length <= rule.maxItems);
      for (let i = 0; i < value.length; i++) check(value[i], rule.items, path + '[' + i + ']');
      break;
    case 'number':
      requireValid(Number.isFinite(value) && value >= rule.minimum && value <= rule.maximum);
      break;
    case 'string':
      requireValid(typeof value === 'string');
      if (rule.enum) requireValid(rule.enum.includes(value));
      if (rule.pattern) requireValid(new RegExp(rule.pattern).test(value));
      if (rule.minLength) requireValid(value.trim().length >= rule.minLength);
      if (rule.maxLength) requireValid(value.length <= rule.maxLength);
      break;
    default:
      throw new ModelValidationError('Unsupported schema rule');
  }
}

export function validateSpec(value, schema = specSchema) {
  check(value, schema, 'model');
  return value;
}

export function validateDesignItem(item) {
  if (!item?.spec) throw new ModelValidationError('Missing model');
  const spec = { w: item.w, d: item.d, h: item.h, ...item.spec };
  if (RECIPES.includes(spec.recipe) && spec.parts == null) {
    spec.parts = buildRecipeParts(spec.recipe, spec);
  }
  validateSpec(spec);
  for (const axis of ['w', 'd', 'h']) {
    if (item[axis] !== undefined && item[axis] !== spec[axis]) {
      throw new ModelValidationError('Inconsistent model dimensions');
    }
  }
  return { ...item, w: spec.w, d: spec.d, h: spec.h, spec };
}
