import * as THREE from 'three';
import { box, group, roundedBox, addMesh } from '../../../kit/Geometry.js';
import { productHandle } from '../../../kit/Ports.js';

/**
 * The line's product: a sedan body shell on a steel skid. Product only: no motion.
 * Product frame: origin at the bottom centre of the body, on the skid's top; +X flow, +Y up.
 * The skid hangs below (its top is y = 0, its underside y = -0.15).
 */
export const STAGES = Object.freeze(['bare', 'treated', 'painted', 'inspected']);
export const BODY = Object.freeze({ size: [4.5, 1.4, 1.8], lowerHeight: 0.75, cabinSize: [2.4, 0.65, 1.5], cabinX: -0.1 });
export const SKID = Object.freeze({ size: [4.7, 0.15, 1.9], eyeX: 2.3, eyeZ: 0.8, eyeY: 0.05 });
export const COATS = Object.freeze({
  bare: { color: 0x8a8f94, metalness: 0.7, roughness: 0.5, clearcoat: 0 },
  treated: { color: 0x9a8fb0, metalness: 0.5, roughness: 0.35, clearcoat: 0 },
  primer: { color: 0x1f5a3a, metalness: 0.1, roughness: 0.8, clearcoat: 0 },
  base: { color: 0xb3151b, metalness: 0.3, roughness: 0.3, clearcoat: 0 },
  clear: { color: 0xb3151b, metalness: 0.3, roughness: 0.15, clearcoat: 1 },
});
/** Where the body shell's centre sits in the product frame (CarShell). */
export const SHELL_CENTER = Object.freeze([0, 0.7, 0]);
export const RESULT_COLORS = Object.freeze({ pass: 0x2fd05a, fail: 0xe0302a, none: 0x333333 });

let shared = null;
function sharedMaterials() {
  shared ??= {
    skid: new THREE.MeshStandardMaterial({ color: 0x3a3e43, metalness: 0.6, roughness: 0.55 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x10161c, metalness: 0.3, roughness: 0.1 }),
    line: new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.8 }),
  };
  return shared;
}

function applyCoat(material, coat) {
  const c = COATS[coat];
  material.color.setHex(c.color);
  material.metalness = c.metalness;
  material.roughness = c.roughness;
  material.clearcoat = c.clearcoat;
  material.clearcoatRoughness = 0.05;
  material.needsUpdate = true;
}

/** Sets the body's paint: 'bare', 'treated', 'primer', 'base' or 'clear'. */
export function setCoat(product, coat) {
  applyCoat(product.data.bodyMaterial, coat);
  product.data.coat = coat;
}

/** Wetness 0..1: a wet body is glossier (the dip's glisten, fading while it drips). */
export function setWetness(product, wet) {
  const m = product.data.bodyMaterial;
  const c = COATS[product.data.coat ?? 'bare'];
  m.roughness = c.roughness * (1 - 0.7 * wet);
  m.clearcoat = Math.max(c.clearcoat, wet);
  product.data.wetness = wet;
}

/** Sets the result light on the roof: 'pass', 'fail' or 'none'. */
export function setResult(product, result) {
  const light = product.root.getObjectByName('Result light');
  light.visible = result !== 'none';
  light.material.color.setHex(RESULT_COLORS[result]);
  light.material.emissive.setHex(RESULT_COLORS[result]);
  product.data.result = result;
}

/** Shows the product as it looks at `stage` and sets `product.stage`. */
export function setStage(product, stage) {
  if (!STAGES.includes(stage)) throw new Error(`Unknown stage ${stage}`);
  const coat = { bare: 'bare', treated: 'treated', painted: 'clear', inspected: 'clear' }[stage];
  setCoat(product, coat);
  setWetness(product, 0);
  if (stage === 'inspected') setResult(product, product.data.result && product.data.result !== 'none' ? product.data.result : 'pass');
  else setResult(product, 'none');
  product.root.getObjectByName('Cure stamp').visible = stage === 'inspected';
  product.stage = stage;
}

function buildSkid(root, m) {
  const skid = group(root, 'Skid');
  const [w, h, d] = SKID.size;
  roundedBox(skid, [w, 0.05, d], [0, -h + 0.025, 0], m.skid, 'Skid plate', 0.01, 1);
  // two side rails and five cross beams on top of the plate, two runners underneath
  [-1, 1].forEach((s, i) => box(skid, [w - 0.2, 0.06, 0.1], [0, -0.08, s * 0.8], m.skid, `Skid rail ${i + 1}`));
  for (let i = 0; i < 5; i += 1) box(skid, [0.12, 0.08, d - 0.1], [-1.8 + i * 0.9, -0.07, 0], m.skid, `Skid cross rib ${i + 1}`);
  [-1, 1].forEach((s, i) => box(skid, [w - 0.1, 0.05, 0.12], [0, -h + 0.025 - 0.0, s * 0.7], m.skid, `Skid runner ${i + 1}`));
  let n = 0;
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    n += 1;
    const eye = group(skid, `Lifting eye ${n}`, [sx * SKID.eyeX, 0, sz * SKID.eyeZ]);
    box(eye, [0.06, 0.02, 0.06], [0, 0.01, 0], m.skid, `Eye pad ${n}`);
    const ring = addMesh(eye, new THREE.TorusGeometry(0.024, 0.006, 5, 10), m.skid, `Eye ring ${n}`, [0, SKID.eyeY, 0]);
    ring.rotation.y = Math.PI / 2;
  }));
  return skid;
}

function buildBody(root, bodyMat, m) {
  const shell = group(root, 'BodyShell');
  const car = group(shell, 'CarShell', SHELL_CENTER);
  const [L, , W] = BODY.size;
  const lh = BODY.lowerHeight;
  const [cl, ch, cw] = BODY.cabinSize;
  const y0 = -SHELL_CENTER[1];
  roundedBox(car, [L, lh, W], [0, y0 + lh / 2, 0], bodyMat, 'Lower body', 0.06, 1);
  roundedBox(car, [cl, ch, cw], [BODY.cabinX, y0 + lh + ch / 2 - 0.02, 0], bodyMat, 'Cabin', 0.08, 1);
  // hood and boot lines, wing bulges
  roundedBox(car, [1.1, 0.06, W - 0.1], [1.6, y0 + lh + 0.02, 0], bodyMat, 'Hood', 0.02, 1);
  roundedBox(car, [0.8, 0.08, W - 0.1], [-1.85, y0 + lh + 0.03, 0], bodyMat, 'Boot', 0.02, 1);
  // glass: side windows, windscreen, rear window
  [-1, 1].forEach((s, i) => {
    box(car, [cl - 0.5, ch - 0.2, 0.02], [BODY.cabinX, y0 + lh + ch / 2, s * (cw / 2 + 0.004)], m.glass, `Side window ${i + 1}`);
    box(car, [0.012, 0.05, 0.02], [0.9, y0 + 0.55, s * (W / 2 + 0.002)], m.line, `Door line front ${i + 1}`);
    box(car, [0.012, 0.6, 0.02], [0.35, y0 + 0.4, s * (W / 2 + 0.004)], m.line, `Door line ${i + 1}`);
    box(car, [0.012, 0.6, 0.02], [-0.85, y0 + 0.4, s * (W / 2 + 0.004)], m.line, `Door line rear ${i + 1}`);
  });
  const ws = box(car, [0.03, ch - 0.2, cw - 0.2], [BODY.cabinX + cl / 2 + 0.005, y0 + lh + ch / 2, 0], m.glass, 'Windscreen');
  ws.rotation.z = 0.0;
  box(car, [0.03, ch - 0.2, cw - 0.2], [BODY.cabinX - cl / 2 - 0.005, y0 + lh + ch / 2, 0], m.glass, 'Rear window');
  return shell;
}

/** A new body on its skid at `stage`, numbered `serial`: { root, serial, stage, data, dispose() }. */
export function createProduct({ stage = 'bare', serial } = {}) {
  const m = sharedMaterials();
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: COATS.bare.color });
  const lightMat = new THREE.MeshStandardMaterial({ color: RESULT_COLORS.pass, emissive: RESULT_COLORS.pass, emissiveIntensity: 1.5 });
  const stampMat = new THREE.MeshStandardMaterial({ color: 0xf0e8c0, roughness: 0.6 });
  const root = group(null, 'CarBody');
  buildSkid(root, m);
  buildBody(root, bodyMat, m);
  const roofY = BODY.size[1] + 0.06;
  const light = addMesh(root, new THREE.SphereGeometry(0.1, 8, 6), lightMat, 'Result light', [BODY.cabinX, roofY, 0]);
  light.visible = false;
  const stamp = box(root, [0.3, 0.004, 0.2], [BODY.cabinX + 0.8, BODY.size[1] + 0.002, 0.3], stampMat, 'Cure stamp');
  stamp.visible = false;
  const product = productHandle(root, { serial, stage, data: { bodyMaterial: bodyMat, coat: 'bare', result: 'none' }, materials: [bodyMat, lightMat, stampMat] });
  setStage(product, stage);
  return product;
}
