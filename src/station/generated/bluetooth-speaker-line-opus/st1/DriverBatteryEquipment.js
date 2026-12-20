// src/station/generated/bluetooth-speaker-line-opus/st1/DriverBatteryEquipment.js
import * as THREE from 'three';
import { addMesh, box, cylinder, group, hose, lathe, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign, createTable } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createScaraRobot } from '../../../kit/Robots.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { createBattery, createDriver } from '../product/index.js';
import { DRIVER_BATTERY, STATE_COLORS } from './DriverBatteryDefinition.js';

/** Kit materials plus this station's own finishes. */
function createDriverBatteryMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    partTray: standard({ color: 0x8b9096, metalness: 0.05, roughness: 0.65 }),
    foam: standard({ color: 0x24272b, metalness: 0, roughness: 0.95 }),
    cylinderBody: standard({ color: 0x3a3e44, metalness: 0.35, roughness: 0.45 }),
    cameraBlack: standard({ color: 0x1b1d20, metalness: 0.2, roughness: 0.5 }),
    cup: standard({ color: 0x141414, metalness: 0, roughness: 0.8 }),
  };
}

/** Grey parts tray with a foam insert and a 4 × 5 grid of pockets. Origin: centre of its underside. */
function createPartTray(materials, name, { position, firstPocket }, pocketShape) {
  const { size: [w, h, d], floor, wall, foam, columns, rows, pitch } = DRIVER_BATTERY.partTray;
  const root = group(null, name, position);
  roundedBox(root, [w, floor, d], [0, floor / 2, 0], materials.partTray, `${name} floor`, 0.003, 1);
  [-1, 1].forEach((side) => {
    roundedBox(root, [w, h, wall], [0, h / 2, side * (d / 2 - wall / 2)], materials.partTray, `${name} wall`, 0.002, 1);
    roundedBox(root, [wall, h, d - 2 * wall], [side * (w / 2 - wall / 2), h / 2, 0], materials.partTray, `${name} wall`, 0.002, 1);
  });
  // Foam insert with the pockets cut through it (one extruded mesh).
  const [iw, id] = [w - 2 * wall, d - 2 * wall];
  const shape = new THREE.Shape();
  shape.moveTo(-iw / 2, -id / 2);
  shape.lineTo(iw / 2, -id / 2);
  shape.lineTo(iw / 2, id / 2);
  shape.lineTo(-iw / 2, id / 2);
  shape.lineTo(-iw / 2, -id / 2);
  const pockets = [];
  for (let index = 0; index < columns * rows; index += 1) {
    const x = firstPocket[0] + (index % columns) * pitch;
    const z = firstPocket[1] + Math.floor(index / columns) * pitch;
    pockets.push([x, z]);
    const lx = x - position[0];
    const lz = z - position[2];
    shape.holes.push(pocketShape(lx, -lz));
  }
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: foam, bevelEnabled: false, curveSegments: 6 });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, floor, 0);
  addMesh(root, geometry, materials.foam, `${name} foam insert`);
  return { root, pockets, copies: [] };
}

function roundPocket(diameter) {
  return (x, y) => {
    const path = new THREE.Path();
    path.absarc(x, y, diameter / 2, 0, Math.PI * 2, true);
    return path;
  };
}

function rectPocket([px, pz]) {
  return (x, y) => {
    const path = new THREE.Path();
    path.moveTo(x - px / 2, y - pz / 2);
    path.lineTo(x - px / 2, y + pz / 2);
    path.lineTo(x + px / 2, y + pz / 2);
    path.lineTo(x + px / 2, y - pz / 2);
    path.lineTo(x - px / 2, y - pz / 2);
    return path;
  };
}

/** Fills a parts tray with copies of the part, one per pocket ('Tray driver 1' …). */
function fillTray(tray, make, partY, label, materials) {
  tray.pockets.forEach(([x, z], index) => {
    const copy = make(`Tray ${label} ${index + 1}`);
    if (label === 'driver') cylinder(copy, 0.0135, 0.004, [0, 0.0168, 0], materials.chrome, 'Dust cap (silver)', { segments: 16 });
    copy.position.set(x - tray.root.position.x, partY - tray.root.position.y, z - tray.root.position.z);
    tray.root.add(copy);
    tray.copies.push(copy);
  });
}

/**
 * Pneumatic tray stop on the rear side of the belt: cylinder body on a post, chrome rod that
 * runs out along +Z over the belt in front of the tray. `set(0–1)` extends the rod.
 */
function createTrayStop(materials) {
  const def = DRIVER_BATTERY.trayStop;
  const root = group(null, 'TrayStop', def.position);
  const local = (p) => [p[0] - def.position[0], p[1] - def.position[1], p[2] - def.position[2]];
  const [bx, by, bz] = local(def.body.center);
  roundedBox(root, def.body.size, [bx, by, bz], materials.cylinderBody, 'Stop cylinder body', 0.004, 2);
  roundedBox(root, [0.044, 0.044, 0.008], [bx, by, bz + def.body.size[2] / 2 - 0.004], materials.aluminium, 'Stop front cap', 0.002, 1);
  roundedBox(root, [0.044, 0.044, 0.008], [bx, by, bz - def.body.size[2] / 2 + 0.004], materials.aluminium, 'Stop rear cap', 0.002, 1);
  // Post from the floor to the body.
  const postTop = by - def.body.size[1] / 2;
  box(root, [0.05, 0.006, 0.05], [bx, postTop - 0.003, bz], materials.frameDark, 'Stop mounting plate');
  box(root, [0.03, postTop - 0.006 + def.position[1], 0.03], [bx, (postTop - 0.006 - def.position[1]) / 2, bz], materials.aluminium, 'Stop post');
  box(root, [0.1, 0.008, 0.1], [bx, -def.position[1] + 0.004, bz], materials.frameDark, 'Stop post foot');
  // Rod: origin at the body's front face, grows along +Z.
  const frontZ = bz + def.body.size[2] / 2;
  const stroke = def.rod.extendedZ - def.position[2] - frontZ;
  const rod = group(root, 'Stop rod', [bx, by, frontZ]);
  const rodMesh = cylinder(rod, def.rod.radius, stroke, [0, 0, stroke / 2], materials.chrome, 'Stop rod shaft', { axis: 'z', segments: 12 });
  const tip = cylinder(rod, def.rod.radius + 0.002, 0.008, [0, 0, stroke - 0.004], materials.rubber, 'Stop rod tip', { axis: 'z', segments: 12 });
  // Air lines from the cylinder's ports to a fitting on the post.
  cylinder(root, 0.004, 0.008, [bx + 0.024, by, bz - 0.025], materials.brushed, 'Air fitting rear', { axis: 'x', segments: 8 });
  cylinder(root, 0.004, 0.008, [bx + 0.024, by, bz + 0.025], materials.brushed, 'Air fitting front', { axis: 'x', segments: 8 });
  hose(root, [[bx + 0.028, by, bz - 0.025], [bx + 0.05, by - 0.03, bz - 0.03], [bx + 0.03, by - 0.25, bz - 0.02], [bx + 0.015, by - 0.4, bz]], 0.003, materials.airLine, 'Stop air line rear', { segments: 16, radialSegments: 6 });
  hose(root, [[bx + 0.028, by, bz + 0.025], [bx + 0.05, by - 0.03, bz + 0.03], [bx + 0.03, by - 0.25, bz + 0.02], [bx + 0.015, by - 0.4, bz + 0.004]], 0.003, materials.airLine, 'Stop air line front', { segments: 16, radialSegments: 6 });
  cylinder(root, 0.009, 0.02, [bx + 0.015, by - 0.41, bz], materials.brushed, 'Stop valve fitting', { axis: 'y', segments: 8 });
  const set = (extend) => {
    const e = THREE.MathUtils.clamp(extend, 0, 1);
    rod.scale.z = Math.max(e, 0.02);
    rodMesh.visible = e > 0.05;
    tip.visible = e > 0.05;
  };
  set(0);
  return { root, set };
}

/** Inspection camera on a post in front of the belt, looking down into the housing. */
function createTrayCamera(materials) {
  const def = DRIVER_BATTERY.camera;
  const root = group(null, 'TrayCamera', [0, 0, 0.32]);
  const at = (p) => [p[0], p[1], p[2] - 0.32];
  const [fx, , fz] = at(def.foot);
  cylinder(root, 0.05, 0.01, [fx, 0.005, fz], materials.frameDark, 'Camera foot plate', { segments: 20 });
  roundedBox(root, [0.03, def.postHeight - 0.01, 0.03], [fx, 0.01 + (def.postHeight - 0.01) / 2, fz], materials.cameraBlack, 'Camera post', 0.003, 1);
  const armLength = def.foot[2] - def.armEndZ;
  box(root, [0.02, 0.02, armLength], [fx, def.armY, (fz + def.armEndZ - 0.32) / 2], materials.cameraBlack, 'Camera arm');
  const [hx, hy, hz] = at(def.head);
  box(root, [0.02, hy - def.armY, 0.02], [hx, def.armY + (hy - def.armY) / 2, hz], materials.aluminium, 'Camera bracket');
  const head = group(root, 'Camera head', [hx, hy, hz]);
  // Tilted down towards the housing's open end (about 1.05 m high at z = 0).
  head.rotation.x = Math.atan2(def.head[2], hy - 1.05);
  roundedBox(head, def.headSize, [0, 0, 0], materials.cameraBlack, 'Camera body', 0.006, 2);
  cylinder(head, 0.014, 0.012, [0, -0.026, -0.02], materials.lens, 'Camera lens', { segments: 16 });
  cylinder(head, 0.017, 0.004, [0, -0.021, -0.02], materials.brushed, 'Lens ring', { segments: 16 });
  const led = createLampMaterial(0x7fd6ff);
  setLamp(led, true, 0.6);
  cylinder(head, 0.02, 0.003, [0, -0.0215, -0.02], led, 'Ring light', { segments: 16, openEnded: true });
  hose(root, [[hx, hy + 0.02, hz + 0.05], [hx, hy + 0.03, fz - 0.03], [fx + 0.022, def.armY - 0.05, fz], [fx + 0.022, 0.3, fz], [fx + 0.02, 0.012, fz + 0.02]], 0.004, materials.hose, 'Camera cable', { segments: 20, radialSegments: 6 });
  return { root, led };
}

/**
 * Vacuum gripper (replaces the kit's parallel gripper): bellows cup whose face is the tool
 * point, spring stem, valve block, an air tube to a fitting at the flange, and a grip LED.
 */
function createVacuumGripper(materials, tool) {
  const root = group(tool, 'VacuumGripper');
  lathe(root, [[0, 0], [0.015, 0], [0.015, 0.003], [0.011, 0.006], [0.014, 0.009], [0.009, 0.012], [0.006, 0.015], [0, 0.015]], [0, 0, 0], materials.cup, 'Suction cup', { segments: 20 });
  cylinder(root, 0.004, 0.105, [0, 0.015 + 0.0525, 0], materials.chrome, 'Cup stem', { segments: 10 });
  // Spring: a short helix round the stem.
  const turns = 6;
  const points = [];
  for (let i = 0; i <= turns * 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    points.push(new THREE.Vector3(Math.cos(a) * 0.0075, 0.02 + (0.03 * i) / (turns * 12), Math.sin(a) * 0.0075));
  }
  addMesh(root, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 72, 0.0012, 5), materials.chrome, 'Stem spring');
  cylinder(root, 0.009, 0.004, [0, 0.052, 0], materials.brushed, 'Spring collar', { segments: 12 });
  // The valve block hangs beside the housing (clear of its 0.042 m wall), so nothing above the
  // cup but the thin stem goes into the housing's bore; the arm crosses above the rim.
  roundedBox(root, [0.04, 0.03, 0.04], [0, 0.125, 0], materials.machineGrey, 'Valve block', 0.003, 1);
  box(root, [0.04, 0.006, 0.04], [0, 0.147, 0], materials.aluminium, 'Adapter plate');
  cylinder(root, 0.008, 0.05, [0, 0.14, 0], materials.brushed, 'Adapter shaft', { segments: 12 });
  cylinder(root, 0.004, 0.008, [0.014, 0.144, 0.012], materials.brushed, 'Valve fitting', { axis: 'y', segments: 8 });
  cylinder(root, 0.004, 0.008, [0.03, 0.27, 0.012], materials.brushed, 'Wrist fitting', { axis: 'y', segments: 8 });
  hose(root, [[0.014, 0.148, 0.012], [0.014, 0.17, 0.012], [0.03, 0.19, 0.012], [0.03, 0.23, 0.012], [0.03, 0.266, 0.012]], 0.0022, materials.airLine, 'Vacuum air tube', { segments: 24, radialSegments: 6 });
  const led = createLampMaterial(0x39d353);
  cylinder(root, 0.006, 0.005, [0, 0.125, 0.0225], led, 'Grip LED', { axis: 'z', segments: 10 });
  return {
    root,
    setGap() {},
    setHolding(holding) {
      setLamp(led, holding, 1.8);
      if (!holding) led.color.setScalar(0.03);
    },
  };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['SCARA', status.robot],
      ['Vacuum cup', status.gripper],
      ['Drivers left', `${status.driversLeft} / 20`],
      ['Batteries left', `${status.batteriesLeft} / 20`],
      ['Speakers done', status.completed],
    ],
    bar: { fraction: status.placed / status.total, label: `Speaker ${status.placed}/${status.total} parts   ·   Speed ${status.speed}×` },
  };
}

/**
 * DriverBatteryStation (ST1 Driver & battery placing)
 * ├── StationBase (slab, markings, rear fence) · StationSign · ControlPanel · StackLight
 * ├── StationBelt (plain belt along z = 0, -2.25 … 2.25)
 * ├── TrayStop (cylinder body, Stop rod) · TrayCamera (post, arm, Camera head)
 * ├── DriverTable › DriverTray (foam, Tray driver 1…20)
 * ├── BatteryTable › BatteryTray (foam, Tray battery 1…20)
 * └── PlacingRobot (J1 › J2 › J3 › J4 › Tool › VacuumGripper)
 * Products (BluetoothSpeaker) are added to the root by the cycle.
 */
export function buildDriverBattery(definition = DRIVER_BATTERY) {
  const materials = createDriverBatteryMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const { start, end, height, width } = definition.belt;
  const conveyor = createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [start, 0], to: [end, 0] }]), beltHeight: height, width, name: 'StationBelt' });
  root.add(conveyor.root);

  const trayStop = createTrayStop(materials);
  root.add(trayStop.root);
  const camera = createTrayCamera(materials);
  root.add(camera.root);

  const tables = {};
  Object.entries(definition.tables).forEach(([name, t]) => {
    const table = createTable(materials, { length: t.length, width: t.width, height: t.height, name });
    table.root.position.set(...t.position);
    root.add(table.root);
    tables[name] = table;
  });
  const driverTray = createPartTray(materials, 'DriverTray', definition.driverTray, roundPocket(definition.driverTray.pocketDiameter));
  fillTray(driverTray, createDriver, definition.driverTray.partY, 'driver', materials);
  root.add(driverTray.root);
  const batteryTray = createPartTray(materials, 'BatteryTray', definition.batteryTray, rectPocket(definition.batteryTray.pocketSize));
  fillTray(batteryTray, createBattery, definition.batteryTray.partY, 'battery');
  root.add(batteryTray.root);

  const scara = createScaraRobot({ materials, ...definition.scara, name: 'PlacingRobot' });
  // The kit's finger gripper comes off; the vacuum gripper takes its place on the tool.
  scara.gripper.root.removeFromParent();
  scara.gripper = createVacuumGripper(materials, scara.tool);
  root.add(scara.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color, height: definition.sign.height });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, definition.sign.z);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: 'ST1 · DRIVER & BATTERY', describe, stateColors: STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...definition.controlPanel.position);
  controlPanel.root.rotation.y = definition.controlPanel.yaw;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...definition.stackLight.position);
  root.add(stackLight.root);

  return { root, materials, conveyor, trayStop, camera, tables, driverTray, batteryTray, scara, controlPanel, stackLight };
}
