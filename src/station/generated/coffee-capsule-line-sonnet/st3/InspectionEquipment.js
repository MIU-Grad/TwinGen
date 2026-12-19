// src/station/generated/coffee-capsule-line-sonnet/st3/InspectionEquipment.js
import * as THREE from 'three';
import { box, cylinder, group, hose, lathe, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { createStackLight, createStationSign, createStatusMonitor, createTable } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createCartesianGantry } from '../../../kit/Robots.js';
import { createCartonBox } from '../product/index.js';
import { INSPECTION as D } from './InspectionDefinition.js';

/*
 * Tree: StationRoot
 *   StationBase, InspectionBelt, StationSign, ControlPanel, StatusMonitor, StackLight,
 *   InspectionGantry (Gripper), InspectionCamera (ring light), BoxTable (carriage),
 *   BoxMagazine (stack, guides, erecting arm, guide plate), BoxOutfeed, RejectChute,
 *   RejectPusher (rod, head), RejectBin.   Per unit (made by the cycle): PocketCarrier, CoffeeCapsule.
 */

export function createMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    carrier: standard({ color: 0x4a5057, metalness: 0.6, roughness: 0.4 }),
    pocket: standard({ color: 0x15181b, metalness: 0.1, roughness: 0.8 }),
    cardboard: standard({ color: 0xf2efe8, metalness: 0, roughness: 0.85, side: THREE.DoubleSide }),
    bin: standard({ color: 0x3a3f45, metalness: 0.4, roughness: 0.6 }),
    redStripe: standard({ color: 0xc8302a, metalness: 0, roughness: 0.6 }),
    cameraDark: standard({ color: 0x3a3e44, metalness: 0.5, roughness: 0.5 }),
    cameraBlack: standard({ color: 0x111214, metalness: 0.3, roughness: 0.4 }),
    cableGrey: standard({ color: 0x8a9096, metalness: 0.3, roughness: 0.6 }),
  };
}

/** The pocket carrier of the line's product: a plate 0.12 × 0.03 × 0.12 with a round pocket; origin at the middle of its underside. */
export function createCarrier(materials) {
  const root = group(null, 'PocketCarrier');
  roundedBox(root, D.belt.carrierSize, [0, D.belt.carrierSize[1] / 2, 0], materials.carrier, 'Carrier plate', 0.004, 1);
  lathe(root, [[0.021, 0], [0.027, 0], [0.027, 0.002], [0.021, 0.002], [0.021, 0]], [0, D.belt.carrierSize[1], 0], materials.pocket, 'Carrier pocket ring', { segments: 20 });
  return root;
}

/** A carton of the line's product with four flaps; `flaps.set(0 open … 1 closed)`. */
export function createBox(materials) {
  const root = createCartonBox('CartonBox');
  const t = 0.002;
  const open = Math.PI - 0.35;
  const flaps = [];
  const add = (name, x, z, size, axis, sign, y) => {
    const pivot = group(root, name, [x, y, z]);
    const mesh = box(pivot, size, [axis === 'x' ? 0 : -sign * Math.sign(x) * size[0] / 2, t / 2, axis === 'x' ? -sign * Math.sign(z) * size[2] / 2 : 0], materials.cardboard, `${name} panel`);
    mesh.castShadow = true;
    flaps.push({ pivot, axis, sign: axis === 'x' ? Math.sign(z) : Math.sign(x) });
  };
  add('Flap back', 0, -0.075, [0.26, t, 0.075], 'x', 1, 0.0625);
  add('Flap front', 0, 0.075, [0.26, t, 0.075], 'x', 1, 0.0625);
  add('Flap left', -0.13, 0, [0.075, t, 0.15], 'z', 1, 0.06);
  add('Flap right', 0.13, 0, [0.075, t, 0.15], 'z', 1, 0.06);
  const set = (closed) => {
    const a = open * (1 - closed);
    flaps.forEach((flap) => {
      if (flap.axis === 'x') flap.pivot.rotation.x = flap.sign > 0 ? -a : a;
      else flap.pivot.rotation.z = flap.sign > 0 ? a : -a;
    });
  };
  set(0);
  return { root, set };
}

function buildCamera(root, m) {
  const cam = group(root, 'InspectionCamera', [-0.25, 0, 0.28]);
  roundedBox(cam, [0.14, 0.02, 0.14], [0, 0.01, 0], m.frameDark, 'Camera base plate', 0.004, 1);
  box(cam, [0.04, 0.98, 0.04], [0, 0.51, 0], m.cameraDark, 'Camera post');
  roundedBox(cam, [0.06, 0.04, 0.04], [0, 1.02, 0], m.cameraDark, 'Pan bracket', 0.004, 1);
  cylinder(cam, 0.008, 0.05, [0, 1.065, 0], m.chrome, 'Pan pin', { segments: 8 });
  const body = group(cam, 'Camera head', [0, 1.1, 0]);
  body.rotation.order = 'YXZ';
  body.rotation.y = Math.atan2(0.25, -0.28);
  body.rotation.x = Math.atan2(0.145, Math.hypot(0.25, 0.28));
  roundedBox(body, [0.05, 0.05, 0.09], [0, 0, 0], m.cameraBlack, 'Camera body', 0.005, 1);
  cylinder(body, 0.016, 0.03, [0, 0, 0.06], m.lens, 'Camera lens', { axis: 'z', segments: 16 });
  const ringMaterial = createLampMaterial(0xffffff);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.006, 8, 24), ringMaterial);
  ring.name = 'Ring light';
  ring.position.set(0, 0, 0.074);
  body.add(ring);
  hose(cam, [[-0.028, 1.116, 0.031], [-0.035, 1.07, 0.03], [-0.03, 0.9, -0.03], [-0.03, 0.3, -0.03], [-0.04, 0.08, -0.04], [-0.04, 0.062, -0.04]], 0.004, m.hose, 'Camera cable', { segments: 16, radialSegments: 5 });
  roundedBox(cam, [0.06, 0.04, 0.04], [-0.04, 0.04, -0.04], m.cableGrey, 'Junction box', 0.004, 1);
  return { root: cam, setLight: (on) => setLamp(ringMaterial, on, 2.2) };
}

function buildBoxLine(root, m) {
  const [tx, tz] = D.boxTable.center;
  const table = createTable(m, { length: 0.6, width: 0.4, height: 0.8 });
  table.root.name = 'BoxTable';
  table.root.position.set(tx, 0, tz);
  root.add(table.root);
  box(table.root, [0.5, 0.012, 0.012], [0, 0.806, -0.05], m.chrome, 'Carriage rail 1');
  box(table.root, [0.5, 0.012, 0.012], [0, 0.806, 0.05], m.chrome, 'Carriage rail 2');
  const carriage = roundedBox(null, [0.34, 0.03, 0.19], [0, 0, 0], m.stainless, 'Indexing carriage', 0.004, 1);
  carriage.position.set(tx, 0.815, tz);
  root.add(carriage);

  // Magazine
  const [mx, mz] = D.magazine.center;
  const mag = group(root, 'BoxMagazine');
  roundedBox(mag, [0.3, 0.02, 0.2], [mx, 0.3, mz], m.stainless, 'Feed plate', 0.003, 1);
  [[-0.12, -0.07], [0.12, -0.07], [-0.12, 0.07], [0.12, 0.07]].forEach(([dx, dz], i) => box(mag, [0.03, 0.29, 0.03], [mx + dx, 0.145, mz + dz], m.frame, `Magazine leg ${i + 1}`));
  [[-0.16, -0.12], [0.16, -0.12], [-0.16, 0.12], [0.16, 0.12]].forEach(([dx, dz], i) => box(mag, [0.02, 0.3, 0.02], [mx + dx, 0.45, mz + dz], m.safetyYellow, `Magazine guide ${i + 1}`));
  const stack = group(mag, 'Box blank stack', [mx, D.magazine.plateTop, mz]);
  const blanks = D.magazine.blanks * D.magazine.blankThickness;
  box(stack, [0.3, blanks, 0.22], [0, blanks / 2, 0], m.cardboard, 'Box blanks');
  box(mag, [0.04, 0.7, 0.04], [mx, 0.35, mz - 0.2], m.frame, 'Erecting arm post');
  roundedBox(mag, [0.05, 0.04, 0.2], [mx, 0.7, mz - 0.1], m.machineGrey, 'Erecting arm', 0.004, 1);
  cylinder(mag, 0.018, 0.02, [mx, 0.67, mz + 0.0], m.rubber, 'Suction cup', { segments: 12 });
  box(mag, [0.45, 0.01, 0.17], [1.125, 0.82, mz], m.stainless, 'Guide plate');

  // Outfeed lane
  const [ox, oz] = D.outfeed.center;
  const out = group(root, 'BoxOutfeed', [ox, 0, oz]);
  [-0.09, 0.09].forEach((dz, i) => box(out, [0.45, 0.03, 0.03], [0, 0.745, dz], m.aluminium, `Outfeed rail ${i + 1}`));
  [[-0.2, -0.09], [0.2, -0.09], [-0.2, 0.09], [0.2, 0.09]].forEach(([dx, dz], i) => box(out, [0.04, 0.73, 0.04], [dx, 0.365, dz], m.frame, `Outfeed leg ${i + 1}`));
  for (let i = 0; i < 9; i += 1) cylinder(out, 0.015, 0.15, [-0.2 + i * 0.05, 0.765, 0], m.chrome, `Outfeed roller ${i + 1}`, { axis: 'z', segments: 10 });
  return { carriage };
}

function buildRejectLine(root, m) {
  const r = D.reject;
  const x = 0.6;
  const chute = group(root, 'RejectChute');
  box(chute, [0.1, 0.01, 0.12], [x, 0.845, -0.45], m.stainless, 'Inlet pad');
  const dz = r.slideEnd[0] - r.padEnd;
  const dy = r.slideEnd[1] - 0.85;
  const length = Math.hypot(dz, dy);
  const slide = group(chute, 'Slide', [x, (0.85 + r.slideEnd[1]) / 2 - 0.005, (r.padEnd + r.slideEnd[0]) / 2]);
  slide.rotation.x = Math.atan2(-dy, dz);
  box(slide, [0.1, 0.01, length], [0, 0, 0], m.stainless, 'Slide plate');
  [-1, 1].forEach((s, i) => {
    box(slide, [0.005, 0.015, length], [s * 0.0475, 0.0125, 0], m.stainless, `Slide rail ${i + 1}`);
    box(chute, [0.005, 0.015, 0.12], [x + s * 0.0475, 0.8575, -0.45], m.stainless, `Pad rail ${i + 1}`);
  });
  [-0.04, 0.04].forEach((s, i) => box(chute, [0.04, 0.84, 0.04], [x + s, 0.42, -0.45], m.frame, `Chute leg ${i + 1}`));
  [-0.04, 0.04].forEach((s, i) => box(chute, [0.04, 0.54, 0.04], [x + s, 0.27, -0.75], m.frame, `Chute low leg ${i + 1}`));

  const pusher = group(root, 'RejectPusher');
  box(pusher, [0.04, 0.85, 0.04], [x, 0.425, -0.25], m.frame, 'Pusher post');
  box(pusher, [0.08, 0.01, 0.1], [x, 0.855, -0.25], m.frameDark, 'Pusher plate');
  cylinder(pusher, 0.02, 0.1, [x, 0.885, -0.25], m.machineBlue, 'Cylinder body', { axis: 'z', segments: 16 });
  const rod = cylinder(pusher, 0.006, 1, [x, 0.875, -0.3], m.chrome, 'Pusher rod', { axis: 'z', segments: 10 });
  const head = box(pusher, [0.03, 0.03, 0.01], [x, 0.875, r.headRetracted + 0.005], m.plasticBlack, 'Pusher head');
  box(pusher, [0.06, 0.05, 0.05], [x + 0.1, 0.025, -0.2], m.cableGrey, 'Valve box');
  hose(pusher, [[x - 0.01, 0.9, -0.2], [x - 0.04, 0.85, -0.2], [x - 0.04, 0.4, -0.2], [x + 0.07, 0.05, -0.2], [x + 0.07, 0.03, -0.2]], 0.004, m.airLine, 'Air hose 1', { segments: 16, radialSegments: 5 });
  hose(pusher, [[x + 0.01, 0.9, -0.2], [x + 0.04, 0.85, -0.2], [x + 0.04, 0.4, -0.2], [x + 0.09, 0.05, -0.2], [x + 0.09, 0.03, -0.2]], 0.004, m.airLine, 'Air hose 2', { segments: 16, radialSegments: 5 });
  const setPusher = (e) => {
    const face = r.headRetracted - r.stroke * e;
    head.position.z = face - 0.005;
    const len = Math.max(0.01, -0.3 - (face - 0.01));
    rod.scale.z = len;
    rod.position.z = -0.3 - len / 2;
  };
  setPusher(0);

  const bin = group(root, 'RejectBin', [x, 0, -0.97]);
  box(bin, [0.3, 0.005, 0.34], [0, 0.0025, 0], m.bin, 'Bin floor');
  [[-0.1475, 0, 0.005, 0.34], [0.1475, 0, 0.005, 0.34]].forEach(([px, , w, d], i) => box(bin, [w, 0.4, d], [px, 0.2, 0], m.bin, `Bin wall side ${i + 1}`));
  [-0.1675, 0.1675].forEach((pz, i) => box(bin, [0.3, 0.4, 0.005], [0, 0.2, pz], m.bin, `Bin wall end ${i + 1}`));
  box(bin, [0.302, 0.03, 0.342], [0, 0.385, 0], m.redStripe, 'Bin stripe');
  return { setPusher };
}

function drawMonitor(context, width, height, data) {
  context.fillStyle = '#0d1114';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#9fb3bf';
  context.font = 'bold 34px sans-serif';
  context.textAlign = 'left';
  context.fillText(`UNIT ${data.unit}`, 30, 52);
  context.textAlign = 'center';
  context.font = 'bold 150px sans-serif';
  context.fillStyle = data.camera === 'PASS' ? '#39d46a' : data.camera === 'REJECT' ? '#f0463a' : '#6b7a84';
  context.fillText(data.camera === '—' ? '—' : data.camera, width / 2, height * 0.62);
  context.font = 'bold 36px sans-serif';
  context.fillStyle = '#d6e4ec';
  context.fillText(`Seal ${data.seal}    Label ${data.label}`, width / 2, height - 36);
}

export function buildInspection() {
  const materials = createMaterials();
  const root = group(null, 'InspectionStation');

  const base = createStationBase({ materials, bounds: D.bounds, walkwayZ: 1.05 });
  base.root.name = 'StationBase';
  root.add(base.root);

  const conveyor = createLineConveyor({
    materials,
    path: new LinePath([{ kind: 'line', from: [-2.35, 0], to: [2.35, 0] }]),
    beltHeight: D.belt.height,
    width: D.belt.width,
    name: 'InspectionBelt',
  });
  root.add(conveyor.root);

  const sign = createStationSign(materials, { code: D.code, title: D.title, color: '#6b4a2f', height: 3.1 });
  sign.root.name = 'StationSign';
  sign.root.position.set(-0.8, 0, -1.05);
  root.add(sign.root);

  const controlPanel = createControlPanel({
    materials,
    title: 'ST3 · INSPECTION AND BOXING',
    stateColors: { IDLE: '#f2a516', INFEED: '#4fb3e8', INSPECTING: '#d6e4ec', PACKING: '#e3a52b', REJECTING: '#e05a4a', BOX_CHANGE: '#a98467', OUTPUT: '#39c46a', FAULT: '#e03a3a', WAITING: '#f2a516' },
    describe: (s) => ({
      rows: [['Unit', `${s.unit}`], ['Camera', s.camera], ['Gantry', s.robot], ['Accepted / rejected', `${s.accepted} / ${s.rejects}`], ['Current box', `${s.boxFill} / ${s.boxSize}`], ['Boxes packed', `${s.boxes}`]],
      bar: { fraction: s.boxFill / s.boxSize, label: `Box ${s.boxFill}/${s.boxSize}   ·   Speed ${s.speed}×` },
    }),
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-1.7, 0, 0.95);
  controlPanel.root.rotation.y = THREE.MathUtils.degToRad(17.2);
  root.add(controlPanel.root);

  const monitor = createStatusMonitor(materials, { name: 'StatusMonitor', size: [0.7, 0.42], height: 1.45, draw: drawMonitor });
  monitor.root.position.set(-0.95, 0, 0.9);
  monitor.root.rotation.y = THREE.MathUtils.degToRad(15);
  root.add(monitor.root);

  const stackLight = createStackLight(materials, 2.1);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(1.9, 0, -0.6);
  root.add(stackLight.root);

  const gantry = createCartesianGantry({ materials, x: D.gantry.x, z: D.gantry.z, beamY: D.gantry.beamY, maxGap: D.gantry.maxGap, name: 'InspectionGantry' });
  gantry.tool.getObjectByName('Gripper').name = 'Gripper';
  root.add(gantry.root);

  const camera = buildCamera(root, materials);
  const { carriage } = buildBoxLine(root, materials);
  const { setPusher } = buildRejectLine(root, materials);
  const stack = root.getObjectByName('Box blank stack');

  return { root, materials, controlPanel, stackLight, monitor, conveyor, gantry, camera, carriage, setPusher, stack };
}
