import { buildBlueprint, type Blueprint } from '../../furniture/blueprint.ts';
import { loadSurfaces } from '../../furniture/materials.ts';
import type { Renders } from '../ai/pipeline.ts';
import { createStage, FRONT, type View } from './stage.ts';

/** Lets the page paint its progress text before a heavy step. */
export const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve)));

export async function buildForView(blueprint: Blueprint) {
  const surfaces = await loadSurfaces(blueprint);
  await paint();
  return buildBlueprint(blueprint, surfaces).group;
}

/** The two pictures of the model that are sent back to be compared with the photos. */
export async function renderForReview(blueprint: Blueprint, view: View): Promise<Renders> {
  const group = await buildForView(blueprint);
  const stage = createStage(document.createElement('canvas'));
  try {
    stage.setModel(group, blueprint.mount);
    return { view: stage.snapshot(view), front: stage.snapshot(FRONT) };
  } finally {
    stage.dispose(true);
  }
}
