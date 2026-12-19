import * as THREE from 'three';
import { box, group, latheGeometry, addMesh } from '../../../kit/Geometry.js';
import { productHandle } from '../../../kit/Ports.js';

/**
 * The line's product: one coffee capsule (silver aluminium cup, dark brown label, optional coffee
 * fill, foil lid, and at the last stage the carton box it is packed in). Product only: no
 * machines, no motion. Stages: 'empty', 'filled', 'sealed', 'packed'.
 *
 * Product frame: the origin is the middle of the capsule's underside (on the carrier's top face
 * at the stations), +X is the flow direction, +Y up.
 */
export const STAGES = Object.freeze(['empty', 'filled', 'sealed', 'packed']);

export const CAPSULE = Object.freeze({
  size: [0.04, 0.05, 0.04],
  baseRadius: 0.017,
  rimRadius: 0.02,
  height: 0.05,
  floor: 0.003,
  label: { y0: 0.012, y1: 0.04 },
});
export const COFFEE = Object.freeze({ size: [0.032, 0.025, 0.032], at: [0, 0.003, 0] });
export const LID = Object.freeze({ size: [0.044, 0.003, 0.044], at: [0, 0.0515, 0] });
export const BOX = Object.freeze({
  size: [0.26, 0.06, 0.15],
  wall: 0.004,
  slotX: [-0.1, -0.05, 0, 0.05, 0.1],
  slotZ: [-0.03, 0.03],
});

const COLORS = { aluminium: 0xc9ced3, label: 0x4a2a17, text: 0xf5f5f5, coffee: 0x3b2314, foil: 0xdfe3e6, cardboard: 0xf2efe8 };

// One set of materials for every product of the line (shared: never disposed with a unit).
let shared = null;
function materials() {
  shared ??= {
    aluminium: new THREE.MeshStandardMaterial({ color: COLORS.aluminium, metalness: 0.85, roughness: 0.3, side: THREE.DoubleSide }),
    label: new THREE.MeshStandardMaterial({ color: COLORS.label, metalness: 0, roughness: 0.7 }),
    text: new THREE.MeshStandardMaterial({ color: COLORS.text, metalness: 0, roughness: 0.6 }),
    coffee: new THREE.MeshStandardMaterial({ color: COLORS.coffee, metalness: 0, roughness: 0.95 }),
    foil: new THREE.MeshStandardMaterial({ color: COLORS.foil, metalness: 0.9, roughness: 0.2 }),
    cardboard: new THREE.MeshStandardMaterial({ color: COLORS.cardboard, metalness: 0, roughness: 0.9 }),
  };
  return shared;
}

function lathe(parent, profile, position, material, name, segments) {
  return addMesh(parent, latheGeometry(profile, { segments }), material, name, position);
}

/** Radius of the cup's outer wall at height y. */
function wallRadius(y) {
  return CAPSULE.baseRadius + (CAPSULE.rimRadius - CAPSULE.baseRadius) * (y / CAPSULE.height);
}

/** The loose ground coffee (origin: middle of its underside, 25 mm high; scale y to grow it). */
export function createCoffee(name = 'Coffee') {
  const mesh = lathe(null, [[0, 0], [0.016, 0], [0.016, 0.021], [0.01, 0.0245], [0, 0.025]], [0, 0, 0], materials().coffee, name, 16);
  return mesh;
}

/** One loose foil lid (origin: middle of the disc, 3 mm thick, 44 mm across). */
export function createFoilLid(name = 'FoilLid') {
  const profile = [[0, -0.0015], [0.022, -0.0015], [0.022, 0.0015], [0.019, 0.0015], [0.019, 0.0005], [0, 0.0005]];
  return lathe(null, profile, [0, 0, 0], materials().foil, name, 20);
}

/** One loose carton box, open on top (origin: middle of the underside of its floor). */
export function createCartonBox(name = 'CartonBox') {
  const m = materials().cardboard;
  const [w, h, d] = BOX.size;
  const t = BOX.wall;
  const root = group(null, name);
  box(root, [w, t, d], [0, t / 2, 0], m, 'Box floor');
  box(root, [w, h - t, t], [0, t + (h - t) / 2, -(d - t) / 2], m, 'Box wall back');
  box(root, [w, h - t, t], [0, t + (h - t) / 2, (d - t) / 2], m, 'Box wall front');
  box(root, [t, h - t, d - 2 * t], [-(w - t) / 2, t + (h - t) / 2, 0], m, 'Box wall left');
  box(root, [t, h - t, d - 2 * t], [(w - t) / 2, t + (h - t) / 2, 0], m, 'Box wall right');
  return root;
}

/** Slot `index` (0-9) of the box, in the box frame: where a capsule's base centre sits in it. */
export function slotPoint(index) {
  const row = Math.floor(index / 5) % 2;
  return new THREE.Vector3(BOX.slotX[index % 5], BOX.wall, BOX.slotZ[row]);
}

/** Shows and hides the parts a capsule has at `stage` and sets `product.stage`. */
export function setStage(product, stage) {
  const n = STAGES.indexOf(stage);
  if (n < 0) throw new Error(`Unknown stage ${stage}`);
  const { root } = product;
  const capsule = root.getObjectByName('Capsule');
  const get = (name) => root.getObjectByName(name);
  get('Coffee').visible = n >= 1;
  get('FoilLid').visible = n >= 2;
  const boxed = n >= 3;
  const carton = get('CartonBox');
  carton.visible = boxed;
  if (boxed) {
    const slot = slotPoint(0);
    carton.position.set(-slot.x, 0, -slot.z);
    capsule.position.set(0, BOX.wall, 0);
  } else {
    capsule.position.set(0, 0, 0);
  }
  product.stage = stage;
}

/** A new capsule at `stage`, numbered `serial`: { root, serial, stage, data, dispose() } (Ports.js). */
export function createProduct({ stage = 'empty', serial }) {
  const m = materials();
  const root = group(null, 'CoffeeCapsule');
  const capsule = group(root, 'Capsule');
  const body = group(capsule, 'CapsuleBody');
  const { height, floor, rimRadius } = CAPSULE;
  const wall = 0.002;
  const cup = [
    [0, 0], [CAPSULE.baseRadius, 0], [rimRadius, height], [rimRadius + 0.0008, height], [rimRadius + 0.0008, height - 0.001],
    [rimRadius - wall, height - 0.001], [CAPSULE.baseRadius - wall, floor], [0, floor],
  ];
  lathe(body, cup, [0, 0, 0], m.aluminium, 'Cup shell', 20);
  const { y0, y1 } = CAPSULE.label;
  const band = [[wallRadius(y0) - 0.0005, y0], [wallRadius(y0) + 0.0015, y0], [wallRadius(y1) + 0.0015, y1], [wallRadius(y1) - 0.0005, y1], [wallRadius(y0) - 0.0005, y0]];
  lathe(body, band, [0, 0, 0], m.label, 'Label band', 20);
  // White text strips on the +Z side of the label.
  const zf = wallRadius(0.026) + 0.0017;
  [[0.032, 0.016], [0.026, 0.022], [0.02, 0.012]].forEach(([y, w], i) => {
    box(body, [w, 0.003, 0.0006], [0, y, zf], m.text, `Label text ${i + 1}`);
  });
  const coffee = createCoffee();
  coffee.position.set(...COFFEE.at);
  capsule.add(coffee);
  const lid = createFoilLid();
  lid.position.set(...LID.at);
  capsule.add(lid);
  const carton = createCartonBox();
  root.add(carton);
  const product = productHandle(root, { serial, stage });
  setStage(product, stage);
  return product;
}
