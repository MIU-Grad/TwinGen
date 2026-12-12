import * as THREE from 'three';
import { box, canvasTexture, cylinder, group, hose, lathe, latheGeometry, addMesh, roundedBox } from '../../kit/Geometry.js';
import { createKitMaterials, textLabel } from '../../kit/Materials.js';
import { createStationBase } from '../../kit/StationBase.js';
import { createPalletConveyor, createStackLight, createStationSign } from '../../kit/Equipment.js';
import { createControlPanel } from '../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../kit/Robots.js';
import { BP } from './BearingPressDefinition.js';

/** Kit materials plus this station's own finishes. */
function createMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    pressBlue: standard({ color: 0x5b7893, metalness: 0.35, roughness: 0.45 }),
    palletGrey: standard({ color: 0x8a8f96, metalness: 0.3, roughness: 0.5 }),
    fixtureGrey: standard({ color: 0x70757c, metalness: 0.5, roughness: 0.4 }),
    shaftSteel: standard({ color: 0x5c626a, metalness: 0.9, roughness: 0.35 }),
    bearingSteel: standard({ color: 0xe6eaef, metalness: 1, roughness: 0.15 }),
    tankGrey: standard({ color: 0x8c9096, metalness: 0.3, roughness: 0.55 }),
    gaugeFace: standard({ color: 0xffffff, metalness: 0, roughness: 0.6, map: canvasTexture(128, 128, drawGauge) }),
  };
}

function drawGauge(ctx, w, h) {
  ctx.fillStyle = '#fafafa';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, w * 0.42, 0.75 * Math.PI, 2.25 * Math.PI);
  ctx.stroke();
  ctx.strokeStyle = '#c0392b';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, w * 0.42, 1.85 * Math.PI, 2.25 * Math.PI);
  ctx.stroke();
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(w / 2, h / 2);
  ctx.lineTo(w * 0.7, h * 0.3);
  ctx.stroke();
}

// Geometry shared by every bearing and shaft (flagged so the cycle never disposes it).
const shared = {};
function sharedGeometry(key, make) {
  if (!shared[key]) {
    shared[key] = make();
    shared[key].userData.shared = true;
  }
  return shared[key];
}

function mesh(parent, geometry, material, name, position) {
  return addMesh(parent, geometry, material, name, position);
}

/** Ball bearing 62 / 35 × 16 mm: outer race, inner race, ring of balls, cage. Axis = Y. */
export function createBearing(materials, name = 'Bearing') {
  const { outerRadius, boreRadius, thickness, balls } = BP.bearing;
  const h = thickness / 2;
  const ring = (inner, outer) => [[inner, -h], [outer, -h], [outer, h], [inner, h], [inner, -h]];
  const root = group(null, name);
  mesh(root, sharedGeometry('outerRace', () => latheGeometry(ring(0.0255, outerRadius), { segments: 36 })), materials.bearingSteel, 'Outer race');
  mesh(root, sharedGeometry('innerRace', () => latheGeometry(ring(boreRadius, 0.0235), { segments: 36 })), materials.bearingSteel, 'Inner race');
  const ballGeometry = sharedGeometry('ball', () => new THREE.SphereGeometry(0.0042, 8, 6));
  const instanced = new THREE.InstancedMesh(ballGeometry, materials.bearingSteel, balls);
  instanced.name = 'Bearing balls';
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < balls; i += 1) {
    const a = (i / balls) * Math.PI * 2;
    matrix.makeTranslation(Math.cos(a) * 0.0245, 0, Math.sin(a) * 0.0245);
    instanced.setMatrixAt(i, matrix);
  }
  instanced.castShadow = true;
  root.add(instanced);
  mesh(root, sharedGeometry('cage', () => new THREE.TorusGeometry(0.0245, 0.0012, 5, 24).rotateX(Math.PI / 2)), materials.brushed, 'Bearing cage');
  return root;
}

/** The steel shaft (origin: its centre) with chamfered top and the bearing-seat collar. */
function createShaft(materials) {
  const { radius, length, chamfer, collarRadius, collarFrom, collarTo } = BP.shaft;
  const half = length / 2;
  const [c0, c1] = [collarFrom - half, collarTo - half];
  const profile = [[0, -half], [radius, -half], [radius, c0], [collarRadius, c0], [collarRadius, c1], [radius, c1], [radius, half - chamfer], [radius - chamfer, half], [0, half]];
  const root = group(null, 'ShaftBody');
  mesh(root, sharedGeometry('shaft', () => latheGeometry(profile, { segments: 24 })), materials.shaftSteel, 'Shaft steel');
  return root;
}

/** One pallet with fixture, serial plate and its shaft (ShaftAssembly). Origin: underside centre. */
export function createPallet(materials, serial) {
  const { size, stripWidth, stripHeight, fixture, productY } = BP.pallet;
  const root = group(null, 'ShaftPallet');
  const plateH = size[1] - stripHeight;
  roundedBox(root, [size[0], plateH, size[2]], [0, stripHeight + plateH / 2, 0], materials.palletGrey, 'Pallet plate', 0.012, 2);
  [-1, 1].forEach((side) => box(root, [size[0], stripHeight, stripWidth], [0, stripHeight / 2, side * BP.conveyor.strandZ], materials.rubber, 'Wear strip'));
  const cupProfile = [[0, 0], [fixture.radius, 0], [fixture.radius, fixture.height], [fixture.bore, fixture.height], [fixture.bore, fixture.height - fixture.boreDepth], [0, fixture.height - fixture.boreDepth]];
  lathe(root, cupProfile, [0, size[1], 0], materials.fixtureGrey, 'Fixture cup', { segments: 28 });
  const labelMaterial = new THREE.MeshStandardMaterial({ map: textLabel({ width: 256, height: 64, lines: [{ text: serial, size: 40, y: 0.5 }] }), roughness: 0.6 });
  const plate = box(root, [0.14, 0.022, 0.004], [0, stripHeight + plateH / 2, size[2] / 2 + 0.002], labelMaterial, 'Serial plate');
  plate.userData.ownMaterial = true;
  const product = group(root, 'ShaftAssembly', [0, productY, 0]);
  const shaft = createShaft(materials);
  shaft.position.set(0, BP.shaft.length / 2, 0);
  product.add(shaft);
  return { root, product };
}

function createTray(materials) {
  const [cx, cz] = BP.tray.center;
  const root = group(null, 'BearingTray', [cx, 0, cz]);
  [[-0.14, -0.09], [0.14, -0.09], [-0.14, 0.09], [0.14, 0.09]].forEach(([x, z]) => {
    roundedBox(root, [0.04, 0.77, 0.04], [x, 0.385, z], materials.frame, 'Tray leg', 0.004, 1);
    roundedBox(root, [0.04, 0.015, 0.04], [x, 0.0075, z], materials.rubber, 'Tray foot', 0.003, 1);
  });
  [-1, 1].forEach((s) => {
    box(root, [0.24, 0.02, 0.02], [0, 0.2, s * 0.09], materials.frame, 'Tray tie');
    box(root, [0.02, 0.02, 0.16], [s * 0.14, 0.2, 0], materials.frame, 'Tray tie');
  });
  roundedBox(root, [0.4, 0.03, 0.3], [0, 0.785, 0], materials.stainless, 'Tray plate', 0.004, 1);
  [-1, 1].forEach((s) => {
    roundedBox(root, [0.4, 0.03, 0.02], [0, 0.815, s * 0.14], materials.machineGrey, 'Tray rim wall', 0.003, 1);
    roundedBox(root, [0.02, 0.03, 0.26], [s * 0.19, 0.815, 0], materials.machineGrey, 'Tray rim wall', 0.003, 1);
  });
  let n = 0;
  [-0.055, 0.055].forEach((z) => [-0.11, 0, 0.11].forEach((x) => {
    if (x === 0.11 && z === -0.055) return; // the pick slot: the cycle fills it
    n += 1;
    const b = createBearing(materials, `Tray bearing ${n}`);
    b.position.set(x, BP.tray.pick[1], z);
    root.add(b);
  }));
  return root;
}

/** The bearing waiting in the tray's pick slot (the tray is treated as always full). */
export function createPickSlotBearing(materials, name) {
  const b = createBearing(materials, name);
  b.position.set(BP.tray.pick[0] - BP.tray.center[0], BP.tray.pick[1], BP.tray.pick[2] - BP.tray.center[1]);
  return b;
}

/** Hydraulic press: frame, head, cylinder, ram with pressing sleeve, power unit, hoses, gauge. */
function createPress(materials) {
  const root = group(null, 'HydraulicPress');
  roundedBox(root, [0.5, 0.04, 0.5], [0.7, 0.02, -0.65], materials.frameDark, 'Press base plate', 0.006, 1);
  roundedBox(root, [0.25, 2.96, 0.25], [0.7, 1.52, -0.65], materials.pressBlue, 'Press column', 0.012, 1);
  roundedBox(root, [0.7, 0.25, 0.25], [0.475, 2.875, -0.65], materials.pressBlue, 'Press top beam', 0.012, 1);
  roundedBox(root, [0.3, 0.25, 0.9], [0, 2.875, -0.3], materials.pressBlue, 'Press head block', 0.012, 1);
  cylinder(root, 0.08, 0.8, [0, 2.35, 0], materials.machineBlue, 'Cylinder housing', { segments: 28 });
  cylinder(root, 0.1, 0.03, [0, 1.965, 0], materials.pressBlue, 'Cylinder lower cap', { segments: 28 });
  cylinder(root, 0.1, 0.03, [0, 2.735, 0], materials.pressBlue, 'Cylinder upper cap', { segments: 28 });
  // Ram: rod 1.85–2.7 and the sleeve 1.75–1.85 at the retracted position.
  const ram = group(root, 'Ram');
  cylinder(ram, 0.03, 0.85, [0, 2.275, 0], materials.chrome, 'Ram rod', { segments: 20 });
  const sleeve = group(ram, 'PressSleeve', [0, BP.press.sleeveRetractedY, 0]);
  lathe(sleeve, [[0.021, 0], [0.035, 0], [0.035, 0.1], [0.021, 0.1], [0.021, 0]], [0, 0, 0], materials.stainless, 'Sleeve tube', { segments: 28 });
  // Gauge on the housing's +X side.
  cylinder(root, 0.04, 0.015, [0.0875, 2.35, 0], materials.stainless, 'Gauge bezel', { axis: 'x', segments: 20 });
  cylinder(root, 0.034, 0.003, [0.099, 2.35, 0], materials.gaugeFace, 'Gauge face', { axis: 'x', segments: 20 });
  // Power unit.
  const tankMaterial = materials.tankGrey;
  roundedBox(root, [0.4, 0.5, 0.4], [1.3, 0.25, -0.65], tankMaterial, 'Tank', 0.01, 1);
  roundedBox(root, [0.42, 0.03, 0.42], [1.3, 0.515, -0.65], materials.machineGrey, 'Tank lid', 0.006, 1);
  roundedBox(root, [0.16, 0.04, 0.12], [1.38, 0.55, -0.65], materials.frameDark, 'Motor saddle', 0.004, 1);
  cylinder(root, 0.07, 0.2, [1.38, 0.62, -0.65], materials.motor, 'Pump motor', { axis: 'x', segments: 20 });
  cylinder(root, 0.05, 0.03, [1.5, 0.62, -0.65], materials.plasticBlack, 'Motor fan cover', { axis: 'x', segments: 16 });
  roundedBox(root, [0.1, 0.1, 0.01], [1.3, 0.3, -0.445], materials.sightGlass, 'Sight glass', 0.004, 1);
  roundedBox(root, [0.12, 0.12, 0.006], [1.3, 0.3, -0.452], materials.frameDark, 'Sight glass frame', 0.004, 1);
  // Hoses, each ending in a fitting at both ends.
  const fitting = (position, axis) => cylinder(root, 0.018, 0.03, position, materials.brushed, 'Hose fitting', { axis, segments: 8 });
  fitting([1.15, 0.545, -0.65], 'y');
  fitting([1.25, 0.545, -0.65], 'y');
  fitting([0.1, 2.05, 0], 'x');
  fitting([0.1, 2.65, 0], 'x');
  hose(root, [[1.15, 0.555, -0.65], [1.15, 0.85, -0.65], [1.0, 1.15, -0.65], [0.9, 1.5, -0.65], [0.9, 1.85, -0.5], [0.8, 2.05, -0.2], [0.5, 2.05, -0.02], [0.115, 2.05, 0]], 0.012, materials.hose, 'Hydraulic hose 1', { segments: 40 });
  hose(root, [[1.25, 0.555, -0.65], [1.25, 0.9, -0.65], [1.05, 1.2, -0.65], [0.97, 1.6, -0.65], [0.97, 2.3, -0.5], [0.9, 2.65, -0.2], [0.5, 2.65, -0.02], [0.115, 2.65, 0]], 0.012, materials.hose, 'Hydraulic hose 2', { segments: 40 });
  return { root, ram, sleeve };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Arm', status.robot],
      ['Press', status.press],
      ['Press depth', `${status.depth} / 40 mm`],
      ['Units pressed', status.completed],
    ],
    bar: { fraction: Math.min(1, status.depth / 40), label: `Press depth ${status.depth} / 40 mm   ·   Speed ${status.speed}×` },
  };
}

/**
 * BearingPressStation
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── MainConveyor (pallet conveyor with stop pin and locate plate)
 * ├── BearingArm (six-axis arm › BearingGripper)
 * ├── BearingTray (stand, plate, rim, six bearings)
 * ├── HydraulicPress › Ram › PressSleeve, cylinder, frame, power unit, hoses
 * └── ShaftPallet › ShaftAssembly › ShaftBody, Bearing   (one per unit, made by the cycle)
 */
export function buildBearingPress(definition = BP) {
  const materials = createMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const c = definition.conveyor;
  const conveyor = createPalletConveyor({ materials, name: 'MainConveyor', start: c.start, end: c.end, beltHeight: c.beltHeight, strandZ: c.strandZ, strandWidth: c.strandWidth, carrierLength: c.carrierLength, stopX: c.stopX, returnLine: false });
  root.add(conveyor.root);

  const arm = createSixAxisArm({ materials, name: 'BearingArm', position: definition.arm.position, heading: definition.arm.heading, maxGap: definition.arm.maxGap });
  arm.gripper.root.name = 'BearingGripper';
  root.add(arm.root);

  const tray = createTray(materials);
  root.add(tray);
  const press = createPress(materials);
  root.add(press.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, definition.sign.z);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: 'BP · BEARING PRESS', describe, stateColors: { IDLE: '#f2a516', INFEED: '#4fb3e8', PLACING: '#e3a52b', PRESSING: '#5d8de0', OUTPUT: '#39c46a' } });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...definition.panel.position);
  controlPanel.root.rotation.y = (definition.panel.yaw * Math.PI) / 180;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...definition.stackLight.position);
  root.add(stackLight.root);

  return { root, materials, conveyor, arm, tray, press, controlPanel, stackLight };
}
