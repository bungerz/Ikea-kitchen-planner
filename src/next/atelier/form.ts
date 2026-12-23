import type { Lookup } from './ai/pipeline.ts';
import { parseCm, parsePrice } from './fields.ts';
import type { Photo } from './images.ts';

export type Field = 'name' | 'price' | 'width' | 'height' | 'depth' | 'mount';
export interface Form {
  name: string; url: string; price: string; width: string; height: string; depth: string;
  mount: 'floor' | 'ceiling'; photos: Photo[];
  /** Fields filled from a page, until the user has looked at them. */ unchecked: Field[];
}

export const EMPTY: Form = { name: '', url: '', price: '', width: '', height: '', depth: '', mount: 'floor', photos: [], unchecked: [] };

/** What still has to be given before a model can be built. The price may stay empty. */
export function missing(form: Form) {
  return (['photo', 'width', 'height', 'depth'] as const).filter(key => key === 'photo' ? !form.photos.length : parseCm(form[key]) === null);
}

export function sizeInMetres(form: Form): [number, number, number] | null {
  const [w, h, d] = [parseCm(form.width), parseCm(form.height), parseCm(form.depth)];
  return w === null || h === null || d === null ? null : [w / 100, h / 100, d / 100];
}

export const priceOf = (form: Form) => form.price.trim() ? parsePrice(form.price) : null;

/** Fill empty fields from a page. What the user typed is never replaced. */
export function applyLookup(form: Form, found: Lookup, format: (v: number) => string) {
  const next: Form = { ...form, unchecked: [...form.unchecked] };
  let count = 0;
  const fill = (field: Exclude<Field, 'mount'>, value: string | null) => {
    if (value === null || next[field].trim()) return;
    next[field] = value;
    if (!next.unchecked.includes(field)) next.unchecked.push(field);
    count++;
  };
  fill('name', found.name);
  fill('price', found.price === null ? null : format(found.price));
  fill('width', found.width === null ? null : format(found.width));
  fill('height', found.height === null ? null : format(found.height));
  fill('depth', found.depth === null ? null : format(found.depth));
  if (found.mount && found.mount !== next.mount) {
    next.mount = found.mount;
    next.unchecked.push('mount');
  }
  return { form: next, count };
}
