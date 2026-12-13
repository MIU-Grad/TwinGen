// src/station/generated/bearing-press-sonnet/BearingPressEquipment.js
import * as THREE from 'three';
import { addMesh, box, canvasTexture, cylinder, cylinderBetween, group, hose, roundedBox } from '../../kit/Geometry.js';
import { createKitMaterials, textLabel } from '../../kit/Materials.js';
import { createStationBase } from '../../kit/StationBase.js';
import { createPalletConveyor, createStackLight, createStationSign, createTable } from '../../kit/Equipment.js';
import { createControlPanel } from '../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../kit/Robots.js';
import { BP } from './BearingPressDefinition.js';

/** Kit materials plus this station's own finishes. */
function createBearingPressMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  const sleeve = standard({ color: 0xd5d9de, metalness: 1, roughness: 0.18, side: THREE.DoubleSide });
  return {
    ...createKitMaterials(),
    pressBlue: standard({ color: 0x55738f, metalness: 0.35, roughness: 0.5 }),
    pressDark: standard({ color: 0x3c5167, metalness: 0.4, roughness: 0.5 }),
    palletGrey: standard({ color: 0x8b9298, metalness: 0.3, roughness: 0.55 }),
    fixtureGrey: standard({ color: 0x6e757b, metalness: 0.45, roughness: 0.5 }),
    shaftSteel: standard({ color: 0x5f656c, metalness: 0.95, roughness: 0.35 }),
    bearingSteel: standard({ color: 0xe4e8ec, metalness: 1, roughness: 0.12 }),
    trayGrey: standard({ color: 0x7c8389, metalness: 0.05, roughness: 0.7 }),
    trayRing: standard({ color: 0x4d5358, metalness: 0.05, roughness: 0.8 }),
    sleeve,
    hazardYellow: standard({ color: 0xf2c200, metalness: 0.05, roughness: 0.7 }),
    hazardBlack: standard({ color: 0x1a1a1a, metalness: 0.05, roughness: 0.8 }),
  };
}

function lathe(parent, points, segments, material, name, position = [0, 0, 0]) {
  const geometry = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  return addMesh(parent, geometry, material, name, position);
}

/** One ball bearing (outer ring, inner ring, a ring of balls), axis vertical, origin at its centre. */
export function createBearing(materials, name) {
  const { outer, bore, height } = BP.bearing;
  const h = height / 2;
  const root = group(null, name);
  const innerOuter = 0.0245;
  const outerInner = 0.0268;
  lathe(root, [[outerInner, -h], [outer, -h], [outer, h], [outerInner, h], [outerInner, -h]], 24, materials.bearingSteel, 'Outer ring');
  lathe(root, [[bore, -h], [innerOuter, -h], [innerOuter, h], [bore, h], [bore, -h]], 24, materials.bearingSteel, 'Inner ring');
  const count = 8;
  const balls = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0055, 8, 6), materials.chrome, count);
  balls.name = 'Balls';
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    matrix.makeTranslation(Math.cos(angle) * 0.0256, 0, Math.sin(angle) * 0.0256);
    balls.setMatrixAt(i, matrix);
  }
  root.add(balls);
  return root;
}

/** The product frame group 'ShaftAssy': origin at the shaft's bottom centre. Holds ShaftBody. */
function createShaftAssy(materials) {
  const { radius, length, seatY } = BP.shaft;
  const assy = group(null, 'ShaftAssy');
  const body = group(assy, 'ShaftBody', [0, length / 2, 0]);
  const c = 0.0025;
  const profile = [[0, 0], [radius, 0], [radius, seatY - 0.002], [0.0225, seatY - 0.002], [0.0225, seatY], [radius, seatY],
    [radius, length - c], [radius - c, length], [0, length]];
  lathe(body, profile, 24, materials.shaftSteel, 'Shaft bar', [0, -length / 2, 0]);
  return assy;
}

/**
 * ShaftPallet: origin at the centre of the underside (the belt top). Returns the group; the unit's
 * serial plate material is its own (userData.ownMaterial) and is freed with the pallet.
 */
export function createShaftPallet(materials, serial) {
  const [length, , width] = BP.pallet.size;
  const pallet = group(null, 'ShaftPallet');
  [-1, 1].forEach((side) => box(pallet, [length - 0.04, 0.006, 0.05], [0, 0.003, side * 0.24], materials.rubber, 'Wear strip'));
  roundedBox(pallet, [length, 0.024, width], [0, 0.018, 0], materials.palletGrey, 'Pallet plate', 0.008, 2);
  cylinder(pallet, 0.045, 0.042, [0, 0.051, 0], materials.fixtureGrey, 'Fixture block', { segments: 28 });
  cylinder(pallet, 0.048, 0.008, [0, 0.076, 0], materials.frameDark, 'Clamp collar', { segments: 28 });
  [-1, 1].forEach((side) => cylinder(pallet, 0.006, 0.01, [side * 0.036, 0.083, 0], materials.chrome, 'Clamp screw', { segments: 8 }));
  const label = new THREE.MeshStandardMaterial({ map: textLabel({ width: 256, height: 64, lines: [{ text: serial, size: 34, y: 0.5 }] }), roughness: 0.6 });
  const plate = box(pallet, [0.14, 0.018, 0.004], [0, 0.018, width / 2 + 0.002], label, 'Serial plate');
  plate.userData.ownMaterial = label;
  const assy = createShaftAssy(materials);
  assy.position.set(0, BP.shaft.fixtureTop, 0);
  pallet.add(assy);
  return { root: pallet, shaftAssy: assy };
}

function createTray(materials) {
  const [width, height, depth] = BP.tray.size;
  const { floor, columns, rows, pitch } = BP.tray;
  const tray = group(null, 'BearingTray');
  roundedBox(tray, [width, floor, depth], [0, floor / 2, 0], materials.trayGrey, 'Tray floor', 0.003, 2);
  [-1, 1].forEach((side) => {
    roundedBox(tray, [width, height, 0.006], [0, height / 2, side * (depth / 2 - 0.003)], materials.trayGrey, 'Tray wall', 0.002, 2);
    roundedBox(tray, [0.006, height, depth - 0.012], [side * (width / 2 - 0.003), height / 2, 0], materials.trayGrey, 'Tray wall', 0.002, 2);
  });
  const slots = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < columns; col += 1) {
      const x = (col - (columns - 1) / 2) * pitch;
      const z = (row - (rows - 1) / 2) * pitch;
      lathe(tray, [[0.0325, 0], [0.0375, 0], [0.0375, 0.003], [0.0325, 0.003], [0.0325, 0]], 24, materials.trayRing, `Slot recess ${slots.length + 1}`, [x, floor, z]);
      slots.push({ x, y: floor + BP.bearing.height / 2, z });
    }
  }
  return { root: tray, slots };
}

function createGauge(parent, materials) {
  const dial = canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#f2f2ee';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 10; i += 1) {
      const a = Math.PI * (0.75 + (i / 10) * 1.5);
      ctx.beginPath();
      ctx.moveTo(w / 2 + Math.cos(a) * 44, h / 2 + Math.sin(a) * 44);
      ctx.lineTo(w / 2 + Math.cos(a) * 56, h / 2 + Math.sin(a) * 56);
      ctx.stroke();
    }
    ctx.strokeStyle = '#c0392b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(w / 2, h / 2);
    ctx.lineTo(w / 2 + 34, h / 2 - 26);
    ctx.stroke();
  });
  const face = new THREE.MeshStandardMaterial({ map: dial, roughness: 0.4 });
  cylinder(parent, 0.04, 0.02, [0.76, 0.46, -0.5 + 0.01], materials.chrome, 'Gauge ring', { axis: 'z', segments: 20 });
  // the dial is the front cap of a thin disc, 2 mm proud of the ring
  cylinder(parent, 0.034, 0.004, [0.76, 0.46, -0.5 + 0.022], face, 'Gauge face', { axis: 'z', segments: 20 });
}

/** The hydraulic press: frame, head, cylinder, ram with hollow sleeve, power unit and hoses. */
function createHydraulicPress(materials) {
  const root = group(null, 'HydraulicPress');
  const { x: colX, columnZ, ramUp } = BP.press;

  // frame
  [-1, 1].forEach((side) => {
    const z = side * columnZ;
    roundedBox(root, [0.3, 0.02, 0.3], [colX, 0.01, z], materials.pressDark, 'Column base plate', 0.004, 1);
    roundedBox(root, [0.12, 2.03, 0.12], [colX, 1.035, z], materials.pressBlue, 'Press column', 0.01, 1);
    [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([sx, sz]) => cylinder(root, 0.012, 0.012, [colX + sx * 0.12, 0.026, z + sz * 0.12], materials.chrome, 'Base bolt', { segments: 8 }));
  });
  roundedBox(root, [0.12, 0.15, 1.12], [colX, 2.075, 0], materials.pressBlue, 'Crossbeam', 0.01, 1);
  roundedBox(root, [0.22, 0.15, 0.14], [0.23, 2.075, 0], materials.pressBlue, 'Head arm', 0.01, 1);
  roundedBox(root, [0.24, 0.3, 0.24], [0, 2.0, 0], materials.pressBlue, 'Head block', 0.012, 2);
  cylinder(root, 0.04, 0.01, [0, 1.845, 0], materials.pressDark, 'Ram seal', { segments: 20 });

  // hydraulic cylinder with domed cap and two port fittings on the +x side
  cylinder(root, 0.075, 0.025, [0, 2.1625, 0], materials.pressDark, 'Cylinder flange', { segments: 24 });
  cylinder(root, 0.06, 0.3, [0, 2.3, 0], materials.pressDark, 'Hydraulic cylinder', { segments: 28 });
  addMesh(root, new THREE.SphereGeometry(0.06, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), materials.pressDark, 'Cylinder dome', [0, 2.45, 0]);
  [2.2, 2.38].forEach((y, i) => cylinder(root, 0.014, 0.055, [0.0875, y, 0], materials.chrome, `Port fitting ${i + 1}`, { axis: 'x', segments: 12 }));

  // the ram: rod and hollow pressing sleeve; origin at the sleeve's lower edge
  const ram = group(root, 'PressRam', [0, ramUp, 0]);
  cylinder(ram, 0.03, 0.6, [0, 0.42, 0], materials.chrome, 'Ram rod', { segments: 20 });
  lathe(ram, [[0.019, 0], [0.026, 0], [0.026, 0.12], [0.0, 0.12], [0.0, 0.1], [0.019, 0.1], [0.019, 0]], 24, materials.sleeve, 'Pressing sleeve');

  // power unit
  const ux = 0.76;
  const uz = -0.7;
  [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([sx, sz]) => cylinder(root, 0.025, 0.04, [ux + sx * 0.16, 0.02, uz + sz * 0.16], materials.rubber, 'Tank foot', { segments: 10 }));
  roundedBox(root, [0.4, 0.6, 0.4], [ux, 0.34, uz], materials.pressBlue, 'Hydraulic tank', 0.012, 2);
  roundedBox(root, [0.3, 0.05, 0.3], [ux, 0.665, uz], materials.pressDark, 'Motor mount', 0.006, 1);
  cylinder(root, 0.08, 0.2, [ux, 0.77, uz], materials.motor, 'Pump motor', { axis: 'z', segments: 24 });
  cylinder(root, 0.07, 0.04, [ux, 0.77, uz - 0.12], materials.plasticBlack, 'Motor fan cover', { axis: 'z', segments: 20 });
  roundedBox(root, [0.07, 0.05, 0.07], [ux, 0.86, uz], materials.pressDark, 'Motor terminal box', 0.005, 1);
  createGauge(root, materials);
  const tankFittings = [[ux - 0.14, uz - 0.08], [ux - 0.1, uz - 0.08]];
  tankFittings.forEach(([x, z], i) => cylinder(root, 0.013, 0.03, [x, 0.655 + 0.015 + 0.0, z], materials.chrome, `Tank fitting ${i + 1}`, { segments: 12 }));
  cylinder(root, 0.02, 0.03, [ux + 0.1, 0.665, uz + 0.1], materials.chrome, 'Filler cap', { segments: 12 });

  // hoses: tank top, up the back of the right rear column, over the crossbeam to the ports
  const colBack = -columnZ - 0.1;
  hose(root, [[0.62, 0.69, -0.78], [0.62, 0.95, -0.78], [0.5, 1.15, -0.7], [0.37, 1.3, colBack], [0.37, 2.2, colBack], [0.37, 2.2, -0.2], [0.3, 2.2, 0], [0.12, 2.2, 0]], 0.01, materials.hose, 'Hydraulic hose 1');
  hose(root, [[0.66, 0.69, -0.78], [0.66, 0.95, -0.78], [0.58, 1.15, -0.7], [0.43, 1.3, colBack], [0.43, 2.38, colBack], [0.43, 2.38, -0.2], [0.3, 2.38, 0], [0.12, 2.38, 0]], 0.01, materials.hose, 'Hydraulic hose 2');
  cylinderBetween(root, [0.43, 1.0, colBack + 0.04], [0.43, 1.0, colBack - 0.02], 0.016, materials.frameDark, 'Hose clamp 2');
  cylinderBetween(root, [0.37, 1.6, colBack + 0.04], [0.37, 1.6, colBack - 0.02], 0.016, materials.frameDark, 'Hose clamp 1');

  // hazard stripes round the ram axis (press zone, radius 0.3 m)
  const ringGeometry = new THREE.RingGeometry(0.26, 0.3, 24, 1);
  ringGeometry.clearGroups();
  for (let i = 0; i < 24; i += 1) ringGeometry.addGroup(i * 6, 6, i % 2);
  const stripes = new THREE.Mesh(ringGeometry, [materials.hazardYellow, materials.hazardBlack]);
  stripes.name = 'PressZone';
  stripes.rotation.x = -Math.PI / 2;
  stripes.position.y = 0.004;
  stripes.receiveShadow = true;
  root.add(stripes);

  return { root, ram, setRam: (y) => { ram.position.y = y; } };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Arm', status.robot],
      ['Press', status.press],
      ['Pressed depth', `${status.depth} / 40 mm`],
      ['Units pressed', status.completed],
    ],
    bar: { fraction: status.depth / 40, label: `Pressed ${status.depth}/40 mm   ·   Speed ${status.speed}×` },
  };
}

/**
 * BearingPress
 * ├── StationBase (slab, markings, rear fence) · StationSign · ControlPanel · StackLight
 * ├── MainConveyor (pallet conveyor with stop pin and locator)
 * ├── PickArm (six-axis arm › BearingGripper)
 * ├── TrayTable · BearingTray (slot recesses; bearings are added by the cycle)
 * ├── HydraulicPress (frame, head, cylinder, PressRam › sleeve, power unit, hoses, PressZone)
 * └── ShaftPallet › ShaftAssy › ShaftBody, Bearing (made by the cycle for each unit)
 */
export function buildBearingPress(definition = BP) {
  const materials = createBearingPressMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const c = definition.conveyor;
  const conveyor = createPalletConveyor({
    materials, name: 'MainConveyor', start: c.start, end: c.end, beltHeight: c.beltHeight, strandZ: c.strandZ,
    strandWidth: c.strandWidth, carrierLength: c.carrierLength, stopX: c.stopX, returnLine: false,
  });
  root.add(conveyor.root);

  const a = definition.arm;
  const arm = createSixAxisArm({ materials, position: a.position, heading: a.heading, maxGap: a.maxGap, fingerLength: a.fingerLength, name: 'PickArm' });
  arm.gripper.root.name = 'BearingGripper';
  root.add(arm.root);

  const table = createTable(materials, { length: 0.4, width: 0.3, height: 0.8, name: 'TrayTable' });
  table.root.position.set(definition.tray.position[0], 0, definition.tray.position[2]);
  root.add(table.root);
  const tray = createTray(materials);
  tray.root.position.set(...definition.tray.position);
  root.add(tray.root);

  const press = createHydraulicPress(materials);
  root.add(press.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: '#4a7a9a' });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, definition.bounds.minZ + 0.45);
  root.add(sign.root);

  const controlPanel = createControlPanel({
    materials,
    title: 'BP · BEARING PRESS',
    describe,
    stateColors: { IDLE: '#f2a516', INFEED: '#4fb3e8', BEARING_LOAD: '#e3a52b', PRESSING: '#5d8de0', OUTPUT: '#39c46a' },
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-1.6, 0, 0.95);
  controlPanel.root.rotation.y = 0.3;
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(1.95, 0, -0.55);
  root.add(stackLight.root);

  return { root, materials, conveyor, arm, tray, press, controlPanel, stackLight };
}
