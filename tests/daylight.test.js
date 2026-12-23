import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { collectOccluders, computeDaylight, evaluate, sampleGrid } from '../src/next/look/daylight.ts';

const box = { min: [0, 0, 0], max: [4, 2.5, 4] };
const clip = { min: [-1, -1, -1], max: [5, 4, 5] };
const sky = {
  zenith: new THREE.Color(1, 1, 1), horizon: new THREE.Color(1, 1, 1), ground: new THREE.Color(1, 1, 1),
  sunDir: new THREE.Vector3(-1, 1, 0).normalize(), sun: new THREE.Color(0, 0, 0)
};
const wall = (color, w, h, d, x, y, z) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color }));
  m.position.set(x, y, z);
  return m;
};
// A closed room whose west side is open above 1 m.
function room(east = '#ffffff') {
  const g = new THREE.Group();
  g.add(wall('#fff', 4.4, .2, 4.4, 2, -.1, 2), wall('#fff', 4.4, .2, 4.4, 2, 2.6, 2),
    wall('#fff', 4.4, 2.5, .2, 2, 1.25, -.1), wall('#fff', 4.4, 2.5, .2, 2, 1.25, 4.1),
    wall(east, .2, 2.5, 4, 4.1, 1.25, 2), wall('#fff', .2, 1, 4, -.1, .5, 2));
  return g;
}
const at = (grid, p, n) => { const o = [0, 0, 0]; sampleGrid(grid, new THREE.Vector3(...p), new THREE.Vector3(...n), o); return o; };

test('an unobstructed uniform sky gives pi irradiance in every direction', () => {
  const grid = computeDaylight(collectOccluders([new THREE.Group().add(wall('#fff', .1, .1, .1, 50, 50, 50))],
    { min: [-99, -99, -99], max: [99, 99, 99] }), box, sky, { cell: 1, bounces: 1 });
  for (const n of [[1, 0, 0], [0, 1, 0], [0, 0, -1]]) assert.ok(Math.abs(at(grid, [2, 1, 2], n)[0] - Math.PI) < .05);
});

test('daylight falls away from the window and faces it', () => {
  const grid = computeDaylight(collectOccluders([room()], clip), box, sky);
  const near = at(grid, [.6, 1.4, 2], [-1, 0, 0])[0], far = at(grid, [3.4, 1.4, 2], [-1, 0, 0])[0];
  assert.ok(near > far * 1.5, `${near} ${far}`);
  assert.ok(far > at(grid, [3.4, 1.4, 2], [1, 0, 0])[0], 'surfaces turned away receive less');
  assert.ok(near < Math.PI, 'never brighter than the open sky');
});

test('coloured surfaces tint nearby light, and removed ones stop doing so', () => {
  const tint = east => { const [r, , b] = at(computeDaylight(collectOccluders([room(east)], clip), box, sky), [3.6, 1.2, 2], [1, 0, 0]); return r / b; };
  assert.ok(tint('#d02010') > 1.3);
  assert.ok(Math.abs(tint('#ffffff') - 1) < .01);
});

test('sunlight enters only through the opening', () => {
  const sunny = { ...sky, sun: new THREE.Color(10, 10, 10) };
  const inside = s => at(computeDaylight(collectOccluders([room()], clip), box, s), [3, 1.2, 2], [0, 1, 0])[0];
  assert.ok(inside(sunny) > inside(sky) * 1.2);
  assert.ok(Math.abs(inside({ ...sunny, sunDir: new THREE.Vector3(1, 1, 0).normalize() }) - inside(sky)) < .02);
});

test('directional light never evaluates below zero', () => {
  for (const x of [-1, 0, 1]) assert.ok(evaluate(1, 2, 0, 0, { x, y: 0, z: 0 }) >= 0);
  assert.equal(evaluate(0, 0, 0, 0, { x: 1, y: 0, z: 0 }), 0);
});

test('a ceiling lamp lights a closed room, brighter below it than behind a screen', () => {
  const bounds = { min: [0, 0, 0], max: [3, 2.5, 3] };
  const shell = new THREE.Mesh(new THREE.BoxGeometry(3, 2.5, 3), new THREE.MeshStandardMaterial({ color: '#ddd', side: THREE.DoubleSide }));
  shell.position.set(1.5, 1.25, 1.5);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(.05, 2.5, 2), new THREE.MeshStandardMaterial({ color: '#ddd' }));
  screen.position.set(1.8, 1.25, 1);
  const sky = { zenith: new THREE.Color(0, 0, 0), horizon: new THREE.Color(0, 0, 0), ground: new THREE.Color(0, 0, 0), sun: new THREE.Color(0, 0, 0), sunDir: new THREE.Vector3(0, 1, 0) };
  const grid = computeDaylight(collectOccluders([shell, screen], bounds), bounds, sky,
    { cell: .3, rays: 128, lamps: [{ at: [.8, 2.3, .8], colour: [2, 1.8, 1.6] }] });
  const up = new THREE.Vector3(0, 1, 0), at = (x, z) => { const out = []; sampleGrid(grid, new THREE.Vector3(x, .2, z), up, out); return out; };
  const [near, hidden] = [at(.8, .8), at(2.6, .5)];
  assert.ok(near[0] > .4 && near[0] < 4, near.join());
  assert.ok(hidden[0] > .02 && hidden[0] < near[0] * .6, hidden.join());
  assert.ok(near[0] > near[2], 'the lamp is warm');
});
