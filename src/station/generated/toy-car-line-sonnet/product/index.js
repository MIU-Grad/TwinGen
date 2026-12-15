import * as THREE from 'three';
import { box, cylinder, group, roundedBox } from '../../../kit/Geometry.js';
import { productHandle } from '../../../kit/Ports.js';

/**
 * The line's product: a small wooden toy car. Product only: no machines, no motion.
 * Product frame: origin at the middle of the car's underside, on the belt; +X flow (the car's
 * front), +Y up, +Z across the car (operator side).
 */
export const STAGES = Object.freeze(['body', 'drilled', 'axled', 'checked']);

export const CAR = Object.freeze({
  size: [0.1, 0.045, 0.04],
  bodySize: [0.1, 0.045, 0.024],
  lowerHeight: 0.025,
  cabin: { size: [0.05, 0.02, 0.024] },
  axleX: [-0.03, 0.03],
  axleY: 0.015,
  rod: { radius: 0.002, length: 0.046 },
  wheel: { radius: 0.015, thickness: 0.008, centerZ: 0.016 },
  hole: { radius: 0.0021 },
});

export const COLORS = Object.freeze({ wood: 0xd9b27c, grain: 0xc29a62, wheel: 0xe3c28f, steel: 0xc4cad0, hole: 0x2a1c10, ok: 0x3fae5a });

/** Where each axle assembly's centre sits when fitted, in the product frame. */
export const AXLE_POINTS = Object.freeze({
  AxleA: Object.freeze([-0.03, 0.015, 0]),
  AxleB: Object.freeze([0.03, 0.015, 0]),
});
export function axlePoint(name) {
  return new THREE.Vector3(...AXLE_POINTS[name]);
}

function makeMaterials() {
  return {
    wood: new THREE.MeshStandardMaterial({ color: COLORS.wood, roughness: 0.8, metalness: 0 }),
    grain: new THREE.MeshStandardMaterial({ color: COLORS.grain, roughness: 0.85, metalness: 0 }),
    wheel: new THREE.MeshStandardMaterial({ color: COLORS.wheel, roughness: 0.75, metalness: 0 }),
    steel: new THREE.MeshStandardMaterial({ color: COLORS.steel, roughness: 0.3, metalness: 0.9 }),
    hole: new THREE.MeshStandardMaterial({ color: COLORS.hole, roughness: 1, metalness: 0 }),
    ok: new THREE.MeshStandardMaterial({ color: COLORS.ok, roughness: 0.5, metalness: 0 }),
  };
}

function wheelAt(parent, m, x, z, name) {
  const { radius, thickness } = CAR.wheel;
  return cylinder(parent, radius, thickness, [x, CAR.axleY, z], m.wheel, name, { segments: 16, axis: 'z' });
}

/** Rod and its two wheels, centred on `centre` (a loose axle assembly's own space when 0,0,0). */
function addAxleParts(parent, m, names) {
  const { radius, length } = CAR.rod;
  const z = CAR.wheel.centerZ;
  const [cx, cy] = [0, 0];
  cylinder(parent, radius, length, [cx, cy, 0], m.steel, names.rod, { segments: 8, axis: 'z' });
  for (const [sign, name] of [[1, names.near], [-1, names.far]]) {
    const w = cylinder(parent, CAR.wheel.radius, CAR.wheel.thickness, [cx, cy, sign * z], m.wheel, name, { segments: 16, axis: 'z' });
    cylinder(w, radius * 1.1, 0.0004, [0, 0, 0], m.steel, `${name} hub`, { segments: 8, axis: 'z' }).position.z = sign * (CAR.wheel.thickness / 2);
  }
}

/** One loose axle assembly (rod + two wheels), origin at the rod's centre. `name` is 'AxleA' or 'AxleB'. */
export function createAxle(name) {
  const m = makeMaterials();
  const g = group(null, name);
  addAxleParts(g, m, { rod: `${name} rod`, near: `${name} wheel, operator side`, far: `${name} wheel, back side` });
  g.userData.materials = Object.values(m);
  return g;
}
export const createAxleA = () => createAxle('AxleA');
export const createAxleB = () => createAxle('AxleB');

/** Shows the parts a car has at `stage` and sets `product.stage`. */
export function setStage(product, stage) {
  const index = STAGES.indexOf(stage);
  if (index < 0) throw new Error(`Unknown stage "${stage}"`);
  const set = (name, visible) => {
    const o = product.root.getObjectByName(name);
    if (o) o.visible = visible;
  };
  ['AxleHole1', 'AxleHole2'].forEach((n) => { set(`${n} near`, index >= 1); set(`${n} far`, index >= 1); });
  ['FrontAxle', 'RearAxle', 'WheelFrontNear', 'WheelFrontFar', 'WheelRearNear', 'WheelRearFar'].forEach((n) => set(n, index >= 2));
  set('CheckedMark', index >= 3);
  product.stage = stage;
}

/** Shows the axle holes: 0, 1 (rear, x = -0.03) or 2 (both). For a drill that shows each hole as it ends. */
export function setHoles(product, count) {
  for (const i of [1, 2]) {
    for (const side of ['near', 'far']) product.root.getObjectByName(`AxleHole${i} ${side}`).visible = count >= i;
  }
}

/** A new car at `stage`, numbered `serial`: { root, serial, stage, data, dispose() } (Ports.js). */
export function createProduct({ stage = 'body', serial } = {}) {
  const m = makeMaterials();
  const root = group(null, 'ToyCar');
  const bodyH = CAR.bodySize[1];
  // CarBody: origin at the body's centre (y = 0.0225). Body (inside): origin at the bottom.
  const carBody = group(root, 'CarBody', [0, bodyH / 2, 0]);
  const body = group(carBody, 'Body', [0, -bodyH / 2, 0]);
  const [bl, , bw] = CAR.bodySize;
  roundedBox(body, [bl, CAR.lowerHeight, bw], [0, CAR.lowerHeight / 2, 0], m.wood, 'Lower block', 0.003, 1);
  roundedBox(body, CAR.cabin.size, [0, CAR.lowerHeight + CAR.cabin.size[1] / 2, 0], m.wood, 'Cabin block', 0.003, 1);
  [0.006, 0.014].forEach((y, i) => box(body, [bl + 0.0004, 0.002, bw + 0.0004], [0, y, 0], m.grain, `Grain stripe ${i + 1}`));
  const hz = bw / 2 - 0.0004;
  CAR.axleX.forEach((x, i) => {
    for (const [side, sign] of [['near', 1], ['far', -1]]) {
      cylinder(body, CAR.hole.radius, 0.001, [x, CAR.axleY, sign * hz], m.hole, `AxleHole${i + 1} ${side}`, { segments: 10, axis: 'z' });
    }
  });
  // Axles and wheels fitted (top level, product frame).
  const rodNames = ['RearAxle', 'FrontAxle'];
  CAR.axleX.forEach((x, i) => {
    cylinder(root, CAR.rod.radius, CAR.rod.length, [x, CAR.axleY, 0], m.steel, rodNames[i], { segments: 8, axis: 'z' });
  });
  const wheelNames = { '-1,1': 'WheelRearNear', '-1,-1': 'WheelRearFar', '1,1': 'WheelFrontNear', '1,-1': 'WheelFrontFar' };
  for (const x of CAR.axleX) {
    for (const sign of [1, -1]) {
      const w = wheelAt(root, m, x, sign * CAR.wheel.centerZ, wheelNames[`${Math.sign(x)},${sign}`]);
      cylinder(w, CAR.rod.radius * 1.1, 0.0004, [0, 0, sign * CAR.wheel.thickness / 2], m.steel, `${w.name} hub`, { segments: 8, axis: 'z' });
    }
  }
  box(root, [0.03, 0.0015, 0.016], [0, CAR.size[1] + 0.00075, 0], m.ok, 'CheckedMark');
  const product = productHandle(root, { serial, stage, materials: Object.values(m) });
  setStage(product, stage);
  return product;
}
