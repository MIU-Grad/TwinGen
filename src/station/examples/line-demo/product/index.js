import * as THREE from 'three';
import { cylinder, group, roundedBox } from '../../../kit/Geometry.js';
import { productHandle } from '../../../kit/Ports.js';

/**
 * The line's product (D36): a tray with three pockets. Each press of the line drops one puck
 * into its pocket, so the stages are 'empty', 'one', 'two', 'three'. Product only: no machines,
 * no motion. Every station of the line imports this file and nothing else from outside the kit.
 *
 * Product frame: the origin is the middle of the tray's underside, on the belt. +X is the flow
 * direction, as at every station.
 */
export const STAGES = Object.freeze(['empty', 'one', 'two', 'three']);
export const TRAY = Object.freeze({ size: [0.3, 0.03, 0.2], pocketX: [-0.09, 0, 0.09], puck: { radius: 0.032, height: 0.022 } });
export const PUCK_COLORS = Object.freeze([0xd94f3d, 0xf2b632, 0x3b7dd8]);

// One set of materials for every tray of the line (shared: never disposed with a unit).
let shared = null;
function materials() {
  shared ??= {
    tray: new THREE.MeshStandardMaterial({ color: 0x2b2f33, metalness: 0.05, roughness: 0.7 }),
    pocket: new THREE.MeshStandardMaterial({ color: 0x15181b, metalness: 0, roughness: 0.9 }),
    pucks: PUCK_COLORS.map((color) => new THREE.MeshStandardMaterial({ color, metalness: 0.1, roughness: 0.45 })),
  };
  return shared;
}

/** A puck on its own (a press holds one before it drops it). */
export function createPuck(index, name = `Puck ${index + 1}`) {
  const { radius, height } = TRAY.puck;
  return cylinder(null, radius, height, [0, 0, 0], materials().pucks[index], name, { segments: 20 });
}

/** The pocket's centre in the product frame, where a puck's centre sits when it is in. */
export function pocketPoint(index) {
  return new THREE.Vector3(TRAY.pocketX[index], TRAY.size[1] - 0.006 + TRAY.puck.height / 2, 0);
}

/** Shows the pucks a tray has at `stage`. */
export function setStage(product, stage) {
  const count = STAGES.indexOf(stage);
  product.root.children.filter((child) => child.name.startsWith('Puck ')).forEach((puck, index) => { puck.visible = index < count; });
  product.stage = stage;
}

/** A new tray at `stage`, numbered `serial`: { root, serial, stage, data, dispose() } (Ports.js). */
export function createProduct({ stage = 'empty', serial }) {
  const m = materials();
  const root = group(null, 'Tray');
  roundedBox(root, TRAY.size, [0, TRAY.size[1] / 2, 0], m.tray, 'Tray body', 0.006, 1);
  TRAY.pocketX.forEach((x, index) => {
    cylinder(root, TRAY.puck.radius + 0.004, 0.002, [x, TRAY.size[1] + 0.0005, 0], m.pocket, `Pocket ${index + 1}`, { segments: 20 });
    const puck = createPuck(index);
    puck.position.copy(pocketPoint(index));
    root.add(puck);
  });
  const product = productHandle(root, { serial, stage });
  setStage(product, stage);
  return product;
}
