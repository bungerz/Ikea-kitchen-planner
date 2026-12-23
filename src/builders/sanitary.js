/* Ceramics and fittings for the bathroom, WC and heating. Metres, floor at y = 0. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const ceramic = new THREE.MeshPhysicalMaterial({ color: '#f7f7f4', roughness: .16, clearcoat: .6, clearcoatRoughness: .08 });
export const chrome = new THREE.MeshStandardMaterial({ color: '#d6dade', roughness: .12, metalness: 1 });
const white = new THREE.MeshStandardMaterial({ color: '#f4f4f1', roughness: .42 });
const dark = new THREE.MeshStandardMaterial({ color: '#25272a', roughness: .25, metalness: .3 });
const joint = new THREE.MeshStandardMaterial({ color: '#8d8a84', roughness: .9 });
const mirrorGlass = new THREE.MeshStandardMaterial({ color: '#eef2f3', roughness: .02, metalness: 1 });
for (const m of [ceramic, chrome, white, dark, joint, mirrorGlass]) m.userData.shared = true;

/** A smooth skin through rounded rings: { y, w, d, z = 0, e = 2 }, from round (2) to square (20).
 * Rings run upwards on the outside and downwards on the inside of a hollow. */
export function loft(rings, { closeStart = false, closeEnd = true, segments = 64 } = {}) {
  const position = [], index = [];
  for (const { y, w, d, z = 0, e = 2 } of rings) for (let i = 0; i < segments; i++) {
    const a = i / segments * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    // Evenly spread along the straight sides: very long, thin triangles draw as specks.
    const r = (Math.abs(c) ** e + Math.abs(s) ** e) ** (-1 / e);
    position.push(c * r * w / 2, y, z + s * r * d / 2);
  }
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < segments; i++) {
    const a = r * segments + i, b = r * segments + (i + 1) % segments;
    index.push(a, a + segments, b, b, a + segments, b + segments);
  }
  const close = (r, flip) => {
    const centre = position.length / 3, { y, z = 0 } = rings[r];
    position.push(0, y, z);
    for (let i = 0; i < segments; i++) {
      const a = r * segments + i, b = r * segments + (i + 1) % segments;
      index.push(...(flip ? [centre, a, b] : [centre, b, a]));
    }
  };
  if (closeStart) close(0, true);
  if (closeEnd) close(rings.length - 1, false);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

function add(parent, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
const box = (parent, [w, h, d], material, at, r = .004) => add(parent,
  r < .005 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 2, r), material, ...at);
const rod = (parent, points, r, material = chrome) => add(parent,
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), false, 'centripetal'), 32, r, 12), material);

/** Hollow bath, long side along X. The tiled apron is the caller's. */
export function bathtub(w, d, h) {
  const g = new THREE.Group();
  add(g, loft([
    { y: h - .035, w, d, e: 24 }, { y: h - .004, w, d, e: 24 }, { y: h, w: w - .008, d: d - .008, e: 24 },
    { y: h, w: w - .11, d: d - .11, e: 10 }, { y: h - .006, w: w - .125, d: d - .125, e: 9 }, { y: h - .03, w: w - .14, d: d - .14, e: 8 },
    { y: h - .2, w: w - .22, d: d - .18, e: 6 }, { y: h - .36, w: w - .38, d: d - .24, e: 5 },
    { y: h - .41, w: w - .50, d: d - .32, e: 4 }, { y: h - .42, w: w - .8, d: d - .5, e: 3 }
  ], { segments: 96 }), ceramic);
  add(g, new THREE.CylinderGeometry(.03, .03, .006, 24), chrome, w / 2 - .45, h - .416, 0);
  return g;
}

/** Washbasin top with a hollow, wall behind at -Z. */
export function basin(w, d, y, t = .05) {
  const g = new THREE.Group(), hollow = Math.min(w * .68, .56), deep = d * .60, z = d * .08;
  add(g, loft([
    { y: y - t, w, d, e: 22 }, { y: y - .003, w, d, e: 22 }, { y, w: w - .006, d: d - .006, e: 22 },
    { y, w: hollow, d: deep, z, e: 5 }, { y: y - .008, w: hollow - .014, d: deep - .014, z, e: 5 },
    { y: y - .07, w: hollow - .05, d: deep - .05, z, e: 4 }, { y: y - .10, w: hollow * .6, d: deep * .55, z, e: 3 }
  ], { segments: 80 }), ceramic);
  add(g, new THREE.CylinderGeometry(.02, .02, .006, 20), chrome, 0, y - .097, z);
  return g;
}

/** Mixer tap, spout towards +Z. */
export function mixer(size = 1, material = chrome) {
  const g = new THREE.Group();
  add(g, new THREE.CylinderGeometry(.019, .022, .11, 24), material, 0, .055, 0);
  rod(g, [[0, .085, 0], [0, .10, .05], [0, .09, .115], [0, .075, .12]], .010, material);
  const lever = box(g, [.014, .008, .075], material, [0, .125, .018], .003);
  lever.rotation.x = -.25;
  g.scale.setScalar(size);
  return g;
}

/** Vanity unit with drawers, mirror and light, back against -Z. */
export function vanity(w, d) {
  const g = new THREE.Group(), top = .86, h = .50;
  box(g, [w - .02, h - .08, d - .04], joint, [0, top - .09 - h / 2, -.01]);
  for (const x of [-1, 1]) box(g, [.018, h, d - .02], white, [x * (w / 2 - .009), top - .05 - h / 2, -.01]);
  for (const i of [0, 1]) {
    box(g, [w - .004, h / 2 - .012, .018], white, [0, top - .055 - h / 4 - i * h / 2, d / 2 - .012]);
    box(g, [.26, .010, .014], chrome, [0, top - .085 - i * h / 2, d / 2 + .004], .003);
  }
  g.add(basin(w, d, top));
  const tap = mixer();
  tap.position.set(0, top, -d / 2 + .08);
  g.add(tap);
  box(g, [w - .04, .80, .018], mirrorGlass, [0, 1.48, -d / 2 + .02], .002);
  const light = new THREE.MeshStandardMaterial({ color: '#fff8eb', emissive: '#ffe4b5', emissiveIntensity: 1.25 });
  box(g, [.60, .03, .05], light, [0, 1.93, -d / 2 + .035]);
  return g;
}

/** Front-loading washing machine facing +Z. */
export function washingMachine() {
  const g = new THREE.Group(), front = .30;
  box(g, [.60, .84, .58], white, [0, .43, -.01], .012);
  box(g, [.585, .10, .012], new THREE.MeshStandardMaterial({ color: '#e6e6e3', roughness: .4 }), [0, .78, front - .02]);
  box(g, [.10, .035, .004], dark, [.06, .78, front - .012], .001);
  const turn = m => { m.rotation.x = Math.PI / 2; return m; };
  turn(add(g, new THREE.CylinderGeometry(.026, .026, .03, 24), chrome, .20, .78, front - .005));
  add(g, new THREE.TorusGeometry(.185, .024, 14, 48), chrome, 0, .42, front - .018);
  const glass = add(g, new THREE.SphereGeometry(.18, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), dark, 0, .42, front - .03);
  glass.rotation.x = Math.PI / 2;
  glass.scale.set(1, .28, 1);
  return g;
}

/** Ladder radiator for towels, back against -Z. */
export function towelRail(w, h) {
  const g = new THREE.Group();
  for (const x of [-1, 1]) add(g, new THREE.CylinderGeometry(.014, .014, h, 14), white, x * (w / 2 - .014), 0, 0);
  for (const [from, count] of [[-h / 2 + .06, 7], [-h / 2 + .06 + 7.8 * .04 + .10, 7], [-h / 2 + .06 + 15.6 * .04 + .20, 6]]) {
    for (let i = 0; i < count; i++) rod(g, [[-w / 2 + .014, from + i * .045, 0], [0, from + i * .045, .012], [w / 2 - .014, from + i * .045, 0]], .009, white);
  }
  const towel = new THREE.MeshStandardMaterial({ color: '#c9b9a3', roughness: 1 });
  box(g, [w * .72, .46, .03], towel, [0, .14, .025], .012);
  return g;
}

/** Close-coupled toilet, back against -Z at z = 0. */
export function toilet() {
  const g = new THREE.Group();
  add(g, loft([
    { y: 0, w: .22, d: .42, z: .33, e: 3 }, { y: .03, w: .22, d: .42, z: .33, e: 3 }, { y: .16, w: .235, d: .43, z: .335, e: 2.8 },
    { y: .28, w: .31, d: .47, z: .355, e: 2.6 }, { y: .36, w: .355, d: .50, z: .37, e: 2.5 }, { y: .395, w: .36, d: .505, z: .372, e: 2.5 },
    { y: .40, w: .35, d: .495, z: .372, e: 2.5 }
  ]), ceramic);
  // Seat and closed lid.
  for (const [y, t, grow] of [[.402, .016, .004], [.421, .018, .008]]) add(g, loft([
    { y, w: .345 + grow, d: .44 + grow, z: .40, e: 2.5 }, { y: y + t * .6, w: .352 + grow, d: .447 + grow, z: .40, e: 2.5 },
    { y: y + t, w: .33 + grow, d: .425 + grow, z: .40, e: 2.5 }
  ], { closeStart: true }), white);
  box(g, [.37, .36, .155], ceramic, [0, .575, .09], .03);
  box(g, [.38, .028, .165], ceramic, [0, .768, .09], .012);
  add(g, new THREE.CylinderGeometry(.022, .022, .01, 24), chrome, 0, .786, .09);
  return g;
}

/** Steel panel radiator with fluted front, back against -Z at z = 0. */
export function radiator(w, h) {
  const g = new THREE.Group(), y = .15 + h / 2;
  box(g, [w, h, .05], white, [0, y, .045], .008);
  const flutes = Math.round((w - .06) / .05), shape = new THREE.CapsuleGeometry(.011, h - .13, 4, 10);
  for (let i = 0; i < flutes; i++) add(g, shape, white, -w / 2 + .03 + (i + .5) * (w - .06) / flutes, y, .066);
  for (let i = 0; i < Math.round(w / .03); i++) box(g, [.012, .004, .035], joint, [-w / 2 + .03 + i * (w - .06) / (Math.round(w / .03) - 1), y + h / 2 + .001, .045], .001);
  // Thermostat valve and pipes.
  const head = add(g, new THREE.CylinderGeometry(.018, .020, .06, 20), white, w / 2 + .035, .24, .045);
  head.rotation.z = Math.PI / 2;
  for (const x of [w / 2 + .01, w / 2 - .05]) add(g, new THREE.CylinderGeometry(.007, .007, .2, 10), chrome, x, .10, .045);
  return g;
}

export { box as fittingBox, rod as fittingRod, mirrorGlass, white as lacquer, joint as shadowGap };
