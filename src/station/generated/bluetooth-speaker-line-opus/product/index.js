import * as THREE from 'three';
import { addMesh, box, cylinder, disposeTree, group, lathe, roundedBox } from '../../../kit/Geometry.js';
import { productHandle } from '../../../kit/Ports.js';

/**
 * The line's product: a cylindrical Bluetooth speaker standing upright, open end up, in a grey
 * carrier tray (SpeakerTray). ST1 puts a driver and a battery pack in (stage 'loaded'), ST2 fits
 * the end cap and drives 4 screws ('capped'), ST3 tests it ('tested': a green or red test label).
 * Product only: no machines, no motion. Every station of the line imports this file.
 *
 * Product frame (as the station specs' "speaker space"): the origin is the bottom centre of the
 * housing, which stands on the belt through the round bore of its carrier, so the origin is also
 * the middle of the product's underside, on the belt. +X is the flow direction, +Y up.
 *
 * Tree:
 *   BluetoothSpeaker (root)
 *   ├─ SpeakerTray            carrier, a grey block with a bore (Tray body, Locating ring)
 *   └─ SpeakerHousing         group at the housing centre [0, 0.09, 0]; carries everything below
 *      ├─ Housing             Housing shell, Grille band
 *      ├─ Driver              from 'loaded'
 *      ├─ Battery             from 'loaded'
 *      ├─ EndCap              from 'capped' (Cap disc, Power button, End cap screw 1…4)
 *      └─ TestLabel           from 'tested' (Test sticker, Test dot)
 */
export const STAGES = Object.freeze(['open-housing', 'loaded', 'capped', 'tested']);

/** The speaker's bounding size without its tray [x, y, z] (line spec). */
export const PRODUCT_SIZE = Object.freeze([0.08, 0.18, 0.08]);

/** The carrier: size [x, y, z], origin the middle of its underside (= the product origin). */
export const TRAY = Object.freeze({ id: 'SpeakerTray', size: [0.14, 0.04, 0.14], boreDiameter: 0.085, cornerRadius: 0.012 });

/** The housing, in the product frame: a cup from y 0 to height, open at the top. */
export const HOUSING = Object.freeze({
  radius: 0.04,
  innerRadius: 0.036,
  height: 0.18,
  floor: 0.005,
  center: [0, 0.09, 0],
  grille: { from: 0.03, to: 0.14, proud: 0.002 },
});

/**
 * Every part: the stage it first shows at and where its origin sits in the product frame
 * (the station specs' end.at). `size` is its bounding box [x, y, z].
 */
export const PARTS = Object.freeze({
  SpeakerHousing: { stage: 'open-housing', at: [0, 0.09, 0], size: [0.08, 0.18, 0.08] },
  Housing: { stage: 'open-housing', at: [0, 0.09, 0], size: [0.084, 0.18, 0.084] },
  Driver: { stage: 'loaded', at: [0, 0.02, 0], size: [0.065, 0.03, 0.065], grasp: [0, 0.015, 0] },
  Battery: { stage: 'loaded', at: [0, 0.045, 0], size: [0.06, 0.02, 0.04], grasp: [0, 0.01, 0] },
  EndCap: { stage: 'capped', at: [0, 0.1875, 0], size: [0.08, 0.015, 0.08], grasp: [0, 0, 0] },
  TestLabel: { stage: 'tested', at: [0, 0.09, 0], size: [0.024, 0.014, 0.002] },
});

/** The end cap's 4 screw seats (head seat, cap-local), in driving order +X, +Z, −X, −Z. */
export const END_CAP_SCREWS = Object.freeze([[0.037, 0.0075, 0], [0, 0.0075, 0.037], [-0.037, 0.0075, 0], [0, 0.0075, -0.037]]);
const SCREW_HEAD = { radius: 0.00225, height: 0.002 };

// The parts each stage adds, made here when a station hasn't fitted its own.
const ADDED = ['Driver', 'Battery', 'EndCap', 'TestLabel'];

// One set of materials for every speaker of the line (shared: never disposed with a unit).
let shared = null;
function materials() {
  shared ??= {
    tray: new THREE.MeshStandardMaterial({ color: 0x8c9196, metalness: 0.02, roughness: 0.75 }),
    trayRing: new THREE.MeshStandardMaterial({ color: 0x6b7075, metalness: 0.02, roughness: 0.8 }),
    housing: new THREE.MeshStandardMaterial({ color: 0x1d2f5e, metalness: 0.05, roughness: 0.85, side: THREE.DoubleSide }),
    grille: new THREE.MeshStandardMaterial({ color: 0x111214, metalness: 0.3, roughness: 0.6 }),
    driverBlack: new THREE.MeshStandardMaterial({ color: 0x151515, metalness: 0.1, roughness: 0.7 }),
    driverCone: new THREE.MeshStandardMaterial({ color: 0x262626, metalness: 0.05, roughness: 0.9 }),
    silver: new THREE.MeshStandardMaterial({ color: 0xc8ccd0, metalness: 0.85, roughness: 0.3 }),
    battery: new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.1, roughness: 0.6 }),
    label: new THREE.MeshStandardMaterial({ color: 0xf4f4f0, metalness: 0, roughness: 0.8 }),
    lead: new THREE.MeshStandardMaterial({ color: 0xb02020, metalness: 0.1, roughness: 0.6 }),
    cap: new THREE.MeshStandardMaterial({ color: 0xc9ccd0, metalness: 0.05, roughness: 0.6 }),
    button: new THREE.MeshStandardMaterial({ color: 0xf07a1a, metalness: 0.05, roughness: 0.45 }),
    pass: new THREE.MeshStandardMaterial({ color: 0x2fbf4a, metalness: 0, roughness: 0.5, emissive: 0x0c3a14 }),
    fail: new THREE.MeshStandardMaterial({ color: 0xd8312b, metalness: 0, roughness: 0.5, emissive: 0x3a0c0c }),
  };
  return shared;
}

/** Where a part's origin sits when fitted, in the product frame (a new Vector3). */
export function partPoint(id) {
  const part = PARTS[id];
  if (!part) throw new Error(`BluetoothSpeaker has no part '${id}'`);
  return new THREE.Vector3(...part.at);
}

/** A screw seat of the end cap in the product frame (index 0…3, driving order). */
export function screwPoint(index) {
  const [x, y, z] = END_CAP_SCREWS[index];
  return new THREE.Vector3(x, y, z).add(partPoint('EndCap'));
}

/** One loose driver, origin at the centre of the disc, silver dust cap up. */
export function createDriver(name = 'Driver') {
  const m = materials();
  const driver = group(null, name);
  cylinder(driver, 0.0325, 0.02, [0, -0.005, 0], m.driverBlack, 'Driver basket', { radiusBottom: 0.022, segments: 16 });
  cylinder(driver, 0.0325, 0.01, [0, 0.01, 0], m.driverBlack, 'Driver rim', { segments: 16 });
  cylinder(driver, 0.027, 0.001, [0, 0.0148, 0], m.driverCone, 'Driver cone', { segments: 16 });
  cylinder(driver, 0.011, 0.003, [0, 0.0135, 0], m.silver, 'Dust cap', { segments: 12 });
  return driver;
}

/** One loose battery pack, origin at the centre of the box, label up. */
export function createBattery(name = 'Battery') {
  const m = materials();
  const battery = group(null, name);
  roundedBox(battery, [0.06, 0.02, 0.04], [0, 0, 0], m.battery, 'Battery body', 0.002, 1);
  box(battery, [0.04, 0.001, 0.026], [-0.004, 0.0103, 0], m.label, 'Battery label');
  box(battery, [0.01, 0.003, 0.003], [0.024, 0.0115, 0.012], m.lead, 'Battery lead');
  return battery;
}

/**
 * One loose end cap, origin at the centre of the disc. Its screws (`End cap screw 1`…`4`, at
 * END_CAP_SCREWS) start hidden unless `screws` says how many to show.
 */
export function createEndCap({ name = 'EndCap', screws = 0 } = {}) {
  const m = materials();
  const cap = group(null, name);
  cylinder(cap, HOUSING.radius, 0.015, [0, 0, 0], m.cap, 'Cap disc', { segments: 24 });
  cylinder(cap, 0.008, 0.004, [0, 0.0095, 0], m.button, 'Power button', { segments: 12 });
  END_CAP_SCREWS.forEach(([x, y, z], index) => {
    cylinder(cap, SCREW_HEAD.radius, SCREW_HEAD.height, [x, y + SCREW_HEAD.height / 2, z], m.silver, `End cap screw ${index + 1}`, { segments: 8 });
  });
  showScrews(cap, screws);
  return cap;
}

/** Shows the first `count` screws of an end cap (or of the cap in a product), hides the rest. */
export function showScrews(capOrProduct, count) {
  const root = capOrProduct.root ?? capOrProduct;
  const cap = root.name === 'EndCap' ? root : root.getObjectByName('EndCap');
  if (!cap) return;
  END_CAP_SCREWS.forEach((_, index) => {
    const screw = cap.getObjectByName(`End cap screw ${index + 1}`);
    if (screw) screw.visible = index < count;
  });
}

/** The test label (sticker on the front wall, dot on the cap), green for a pass, red for a fail. */
function createTestLabel(pass = true) {
  const material = pass ? materials().pass : materials().fail;
  const label = group(null, 'TestLabel');
  // Positions are in the SpeakerHousing group (origin at the housing centre).
  box(label, [0.024, 0.014, 0.002], [0, 0.072, HOUSING.radius + 0.001], material, 'Test sticker');
  cylinder(label, 0.006, 0.001, [-0.022, 0.1055, 0.022], material, 'Test dot', { segments: 10 });
  return label;
}

/** Sets the test result (product.data.testPassed) and colours the test label to match. */
export function setTestResult(product, pass) {
  product.data.testPassed = Boolean(pass);
  const label = product.root.getObjectByName('TestLabel');
  const material = pass ? materials().pass : materials().fail;
  label?.traverse((child) => { if (child.isMesh) child.material = material; });
}

function makePart(id, product) {
  if (id === 'Driver') return createDriver();
  if (id === 'Battery') return createBattery();
  if (id === 'EndCap') return createEndCap({ screws: END_CAP_SCREWS.length });
  return createTestLabel(product.data.testPassed ?? product.data.reject !== true);
}

/** Puts a part at its fitted spot in the SpeakerHousing group (which may have been lifted). */
function seat(housing, part) {
  part.position.copy(partPoint(part.name)).sub(partPoint('SpeakerHousing'));
  part.rotation.set(0, 0, 0);
  housing.add(part);
}

/**
 * Fits a part a station made and carried (createDriver, createBattery, createEndCap) into the
 * product: it goes into the SpeakerHousing group, so it moves with the housing from then on.
 * `snap` (default) puts it exactly at its fitted spot; `snap: false` keeps where it is (attach).
 * A part of the same name the product already had is removed. Returns the part.
 */
export function fitPart(product, part, { snap = true } = {}) {
  const housing = product.root.getObjectByName('SpeakerHousing');
  const old = housing.getObjectByName(part.name);
  if (old && old !== part) disposeTree(old);
  if (snap) {
    part.removeFromParent();
    seat(housing, part);
  } else {
    housing.attach(part);
  }
  part.visible = true;
  return part;
}

/**
 * Makes the product look as it does at `stage` and sets `product.stage`: the parts of that stage
 * and before are there (made here unless a station already fitted its own), later ones removed.
 */
export function setStage(product, stage) {
  const index = STAGES.indexOf(stage);
  if (index < 0) throw new Error(`BluetoothSpeaker has no stage '${stage}' (stages: ${STAGES.join(', ')})`);
  const housing = product.root.getObjectByName('SpeakerHousing');
  if (!housing) throw new Error('setStage: SpeakerHousing is not in the product (put it back in product.root first)');
  ADDED.forEach((id) => {
    const existing = product.root.getObjectByName(id);
    if (STAGES.indexOf(PARTS[id].stage) <= index) {
      if (!existing) seat(housing, makePart(id, product));
      else if (existing.parent !== housing) housing.attach(existing);
      product.root.getObjectByName(id).visible = true;
    } else if (existing) {
      disposeTree(existing);
    }
  });
  if (index >= STAGES.indexOf('capped')) showScrews(product, END_CAP_SCREWS.length);
  product.stage = stage;
}

function createTray(parent) {
  const m = materials();
  const tray = group(parent, TRAY.id);
  const [w, h, d] = TRAY.size;
  const r = TRAY.cornerRadius;
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 + r, -d / 2);
  shape.lineTo(w / 2 - r, -d / 2);
  shape.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
  shape.lineTo(w / 2, d / 2 - r);
  shape.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
  shape.lineTo(-w / 2 + r, d / 2);
  shape.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
  shape.lineTo(-w / 2, -d / 2 + r);
  shape.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
  const bore = new THREE.Path();
  bore.absarc(0, 0, TRAY.boreDiameter / 2, 0, Math.PI * 2, true);
  shape.holes.push(bore);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 4 });
  geometry.rotateX(-Math.PI / 2);
  addMesh(tray, geometry, m.tray, 'Tray body');
  lathe(tray, [[TRAY.boreDiameter / 2, h], [TRAY.boreDiameter / 2 + 0.004, h], [TRAY.boreDiameter / 2 + 0.004, h + 0.002], [TRAY.boreDiameter / 2, h + 0.002]], [0, 0, 0], m.trayRing, 'Locating ring', { segments: 24 });
  return tray;
}

function createHousing(parent) {
  const m = materials();
  const speaker = group(parent, 'SpeakerHousing', HOUSING.center);
  const housing = group(speaker, 'Housing');
  const { radius, innerRadius, height, floor, grille } = HOUSING;
  const y0 = -height / 2;
  lathe(housing, [[0, y0], [radius, y0], [radius, y0 + height], [innerRadius, y0 + height], [innerRadius, y0 + floor], [0, y0 + floor]], [0, 0, 0], m.housing, 'Housing shell', { segments: 24 });
  const grilleHeight = grille.to - grille.from;
  cylinder(housing, radius + grille.proud, grilleHeight, [0, y0 + grille.from + grilleHeight / 2, 0], m.grille, 'Grille band', { segments: 24, openEnded: true });
  return speaker;
}

/**
 * A new speaker in its tray at `stage`, numbered `serial`: { root, serial, stage, data,
 * dispose() } (Ports.js). `data.testPassed` (set at 'tested') says the test result.
 */
export function createProduct({ stage = 'open-housing', serial }) {
  const root = group(null, 'BluetoothSpeaker');
  createTray(root);
  createHousing(root);
  const product = productHandle(root, { serial, stage, data: {} });
  setStage(product, stage);
  return product;
}
