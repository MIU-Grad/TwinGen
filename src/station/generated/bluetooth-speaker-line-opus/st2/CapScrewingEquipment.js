// src/station/generated/bluetooth-speaker-line-opus/st2/CapScrewingEquipment.js
import * as THREE from 'three';
import { box, cylinder, group, hose, lathe, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign, createTable } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createCartesianGantry } from '../../../kit/Robots.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { createEndCap } from '../product/index.js';
import { CAP_SCREWING, STATE_COLORS } from './CapScrewingDefinition.js';

/** Kit materials plus this station's own finishes. */
function createCapScrewingMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    capTray: standard({ color: 0xc4c8cc, metalness: 0.02, roughness: 0.7 }),
    capRing: standard({ color: 0x9aa0a6, metalness: 0.02, roughness: 0.6 }),
    feederDrive: standard({ color: 0x6d7378, metalness: 0.3, roughness: 0.5 }),
    sensorBody: standard({ color: 0x2a3036, metalness: 0.2, roughness: 0.5 }),
    feedLamp: createLampMaterial(0x39d353),
    checkLamp: createLampMaterial(0xff4030),
  };
}

/**
 * TrayLocator: stop pin between two side clamp jaws, origin on the belt top at the work position.
 * `setPin(0–1)` raises the pin, `setClamp(0–1)` closes the jaws.
 */
function createTrayLocator(materials, definition) {
  const { pin, pad, cylinder: cyl } = definition.locator;
  const root = group(null, 'TrayLocator', [definition.workX, definition.belt.height, 0]);
  // Stop pin and the air cylinder that lifts it, under the belt.
  cylinder(root, 0.014, 0.07, [pin.x, -0.05 - 0.035, 0], materials.machineBlue, 'Stop pin cylinder', { segments: 14 });
  box(root, [0.04, 0.006, 0.26], [pin.x, -0.124, 0], materials.frameDark, 'Stop pin bracket');
  const pinGroup = group(root, 'Stop pin');
  cylinder(pinGroup, pin.radius, pin.height, [pin.x, -pin.height / 2, 0], materials.safetyYellow, 'Stop pin body', { segments: 14 });
  cylinder(pinGroup, pin.radius * 0.7, 0.003, [pin.x, 0.0015, 0], materials.chrome, 'Stop pin tip', { segments: 12 });

  const jaws = [-1, 1].map((side) => {
    const label = side > 0 ? 'front' : 'rear';
    // Fixed: the blue air cylinder on a bracket outside the side rail.
    roundedBox(root, [cyl.size[0], cyl.size[1], cyl.size[2] - 0.03], [0, cyl.y, side * cyl.z], materials.machineBlue, `Clamp cylinder ${label}`, 0.004, 1);
    box(root, [0.05, 0.004, 0.04], [0, -0.002, side * cyl.z], materials.frameDark, `Clamp bracket ${label}`);
    box(root, [0.05, 0.06, 0.004], [0, -0.03, side * 0.142], materials.frameDark, `Clamp bracket plate ${label}`);
    // Moving: rubber pad on a chrome rod.
    const jaw = group(root, `Clamp jaw ${label}`);
    box(jaw, pad.size, [0, pad.y, 0], materials.rubber, `Clamp pad ${label}`);
    box(jaw, [0.035, 0.012, 0.006], [0, pad.y, side * 0.012], materials.aluminium, `Pad holder ${label}`);
    cylinder(jaw, 0.004, 0.06, [0, 0.018, side * 0.04], materials.chrome, `Clamp rod ${label}`, { axis: 'z', segments: 8 });
    return { jaw, side };
  });

  const setPin = (amount) => { pinGroup.position.y = pin.down + (pin.up - pin.down) * amount; };
  const setClamp = (amount) => {
    const z = pad.openZ + (pad.closedZ - pad.openZ) * amount;
    jaws.forEach(({ jaw, side }) => { jaw.position.z = side * z; });
  };
  setPin(0);
  setClamp(0);
  return { root, setPin, setClamp };
}

/** CapTray: grey plate with three ring-marked slots and the waiting caps (station frame equipment). */
function createCapTray(materials, definition) {
  const { position, size, ringX, ring, pickSlot } = definition.capTray;
  const root = group(null, 'CapTray', position);
  roundedBox(root, size, [0, size[1] / 2, 0], materials.capTray, 'Cap tray plate', 0.006, 2);
  const caps = ringX.map((x, index) => {
    const localX = x - position[0];
    lathe(root, [[ring.inner, size[1]], [ring.outer, size[1]], [ring.outer, size[1] + ring.height], [ring.inner, size[1] + ring.height], [ring.inner, size[1]]], [localX, 0, 0], materials.capRing, `Cap tray ring ${index + 1}`, { segments: 24 });
    // The product's cap factory hides the screws only on a group named 'EndCap': make it so, then rename.
    const cap = createEndCap();
    cap.name = `Tray cap ${index + 1}`;
    cap.position.set(localX, size[1] + 0.0075, 0);
    root.add(cap);
    return cap;
  });
  return { root, pickCopy: caps[pickSlot] };
}

/** ScrewFeeder: table, feeder drive, vibratory bowl, escapement chute and the feed hose to the gantry post. */
function createScrewFeeder(materials, definition) {
  const { table: t, drive, bowl, junction } = definition.feeder;
  const root = group(null, 'ScrewFeeder');
  const cx = (t.x[0] + t.x[1]) / 2;
  const cz = (t.z[0] + t.z[1]) / 2;
  const table = createTable(materials, { length: t.x[1] - t.x[0], width: t.z[1] - t.z[0], height: t.height, name: 'Feeder table' });
  table.root.position.set(cx, 0, cz);
  root.add(table.root);
  roundedBox(root, drive.size, [bowl.x, drive.y + drive.size[1] / 2, bowl.z], materials.feederDrive, 'Feeder drive', 0.006, 2);
  roundedBox(root, [0.05, 0.03, 0.006], [bowl.x + 0.03, drive.y + 0.025, bowl.z + drive.size[2] / 2 + 0.003], materials.darkPanel, 'Feeder drive label', 0.002, 1);
  cylinder(root, 0.008, 0.008, [bowl.x - 0.04, drive.y + 0.025, bowl.z + drive.size[2] / 2 + 0.004], definition.lamp, 'Feeder ready lamp', { axis: 'z', segments: 10 });

  // The bowl vibrates (turns a little) while presenting a screw.
  const bowlGroup = group(root, 'Feeder bowl', [bowl.x, bowl.y, bowl.z]);
  const h = bowl.height;
  lathe(bowlGroup, [[0, 0], [bowl.bottom, 0], [bowl.top, h], [bowl.top - 0.006, h], [bowl.bottom - 0.005, 0.008], [0, 0.008], [0, 0]], [0, 0, 0], materials.stainless, 'Bowl shell', { segments: 28 });
  lathe(bowlGroup, [[0, 0.008], [0.05, 0.008], [0.012, 0.06], [0, 0.06]], [0, 0, 0], materials.brushed, 'Bowl centre cone', { segments: 20 });
  // Spiral track up the bowl's inside wall.
  const spiral = [];
  for (let i = 0; i <= 24; i += 1) {
    const a = (i / 24) * Math.PI * 3.2;
    const y = 0.015 + (i / 24) * (h - 0.025);
    const r = bowl.bottom + (bowl.top - bowl.bottom) * (y / h) - 0.012;
    spiral.push([Math.cos(a) * r, y, -Math.sin(a) * r]);
  }
  hose(bowlGroup, spiral, 0.004, materials.chrome, 'Bowl spiral track', { segments: 48, radialSegments: 5 });
  // Screws waiting on the bowl floor: one instanced mesh.
  const screwGeometry = new THREE.CylinderGeometry(0.0022, 0.0022, 0.004, 6);
  const screws = new THREE.InstancedMesh(screwGeometry, materials.chrome, 14);
  screws.name = 'Bowl screws';
  const m = new THREE.Matrix4();
  for (let i = 0; i < 14; i += 1) {
    const a = i * 2.39;
    const r = 0.05 + (i % 4) * 0.008;
    m.makeTranslation(Math.cos(a) * r, 0.012 + (i % 3) * 0.002, Math.sin(a) * r);
    screws.setMatrixAt(i, m);
  }
  bowlGroup.add(screws);

  // Escapement chute on the bowl's −X side, at the rim.
  const chuteX = bowl.x - bowl.top - 0.03;
  const chuteY = bowl.y + h - 0.01;
  box(root, [0.07, 0.008, 0.02], [chuteX + 0.01, chuteY, bowl.z], materials.aluminium, 'Escapement chute');
  roundedBox(root, [0.03, 0.04, 0.035], [chuteX - 0.03, chuteY + 0.01, bowl.z], materials.machineGrey, 'Escapement block', 0.004, 1);
  cylinderBetweenPost(root, materials, [chuteX - 0.03, drive.y, bowl.z], [chuteX - 0.03, chuteY - 0.01, bowl.z]);

  // Feed hose: from the escapement up to the hose junction on the gantry's right rear post.
  const startPoint = [chuteX - 0.03, chuteY + 0.03, bowl.z];
  hose(root, [
    startPoint,
    [startPoint[0] - 0.01, startPoint[1] + 0.12, bowl.z + 0.01],
    [junction[0] + 0.06, 1.25, -0.9],
    [junction[0] + 0.02, 1.65, -0.88],
    [junction[0], junction[1] - 0.02, junction[2]],
  ], 0.005, materials.hose, 'Screw feed hose', { segments: 32, radialSegments: 6 });
  roundedBox(root, [0.05, 0.06, 0.06], junction, materials.machineGrey, 'Hose junction', 0.004, 1);
  // The thicker bundle runs up the post into the end of the rear rail beam.
  hose(root, [
    [junction[0], junction[1] + 0.02, junction[2]],
    [junction[0], 2.24, junction[2]],
    [junction[0] - 0.01, 2.34, junction[2]],
    [junction[0] - 0.05, 2.37, junction[2]],
  ], 0.011, materials.hose, 'Feed bundle', { segments: 16, radialSegments: 8 });
  [1.98, 2.12].forEach((y, index) => box(root, [0.03, 0.012, 0.036], [junction[0], y, junction[2]], materials.frameDark, `Bundle clamp ${index + 1}`));

  return {
    root,
    vibrate(progress) {
      bowlGroup.rotation.y = progress > 0 && progress < 1 ? Math.sin(progress * Math.PI * 60) * 0.03 : 0;
    },
  };
}

/** A small stand under the escapement block. */
function cylinderBetweenPost(parent, materials, from, to) {
  const height = to[1] - from[1];
  cylinder(parent, 0.008, height, [from[0], from[1] + height / 2, from[2]], materials.aluminium, 'Escapement stand', { segments: 10 });
}

/** Laser sensor behind the belt that checks the tray, the housing and the cap's seat. */
function createFlushSensor(materials, definition) {
  const root = group(null, 'FlushSensor', [-0.16, 0, -0.24]);
  const y = definition.belt.height;
  box(root, [0.04, 0.004, 0.12], [0, y - 0.07, 0.05], materials.frameDark, 'Sensor bracket');
  cylinder(root, 0.012, 0.25, [0, y + 0.055, 0], materials.aluminium, 'Sensor post', { segments: 12 });
  roundedBox(root, [0.05, 0.035, 0.04], [0.02, y + 0.17, 0.02], materials.sensorBody, 'Sensor head', 0.004, 1);
  cylinder(root, 0.008, 0.006, [0.034, y + 0.17, 0.041], materials.lens, 'Sensor lens', { axis: 'z', segments: 12 });
  cylinder(root, 0.005, 0.005, [0.0, y + 0.19, 0.02], materials.checkLamp, 'Sensor lamp', { segments: 10 });
  return root;
}

function describe(status) {
  const total = status.screwTotal || 4;
  return {
    rows: [
      ['Unit', status.unit],
      ['Gantry', status.robot],
      ['Screws driven', `${status.screws} / ${status.screwTotal}`],
      ['Units done', status.completed],
      ['Jams', status.jams],
    ],
    bar: { fraction: Math.min(1, status.screws / total), label: `Screws ${status.screws}/${status.screwTotal}   ·   Speed ${status.speed}×` },
  };
}

/**
 * ST2 Cap screwing
 * ├── StationBase (slab, markings, rear fence) · StationSign · ControlPanel · StackLight
 * ├── TrayConveyor (kit line belt along z = 0, −2.25 … 2.25)
 * ├── TrayLocator (stop pin, two clamp jaws with air cylinders) · FlushSensor
 * ├── CapGantry (posts, rails, bridge, carriage, ram › tool › CapGripper, CapDriver)
 * ├── CapTable › CapTray (rings, Tray cap 1…3)
 * └── ScrewFeeder (table, drive, bowl, escapement, feed hose to the gantry's right rear post)
 */
export function buildCapScrewing(definition = CAP_SCREWING) {
  const materials = createCapScrewingMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const { belt } = definition;
  const conveyor = createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [belt.start, 0], to: [belt.end, 0] }]), beltHeight: belt.height, width: belt.width, name: 'TrayConveyor' });
  root.add(conveyor.root);

  const locator = createTrayLocator(materials, definition);
  root.add(locator.root);
  root.add(createFlushSensor(materials, definition));

  const gantry = createCartesianGantry({ materials, ...definition.gantry, name: 'CapGantry', screwdriver: true });
  gantry.gripper.root.name = 'CapGripper';
  gantry.tool.getObjectByName('Screwdriver').name = 'CapDriver';
  root.add(gantry.root);

  const tableDef = definition.capTable;
  const table = createTable(materials, { length: tableDef.length, width: tableDef.width, height: tableDef.height, name: 'CapTable' });
  table.root.position.set(...tableDef.position);
  root.add(table.root);
  const capTray = createCapTray(materials, definition);
  root.add(capTray.root);

  const feeder = createScrewFeeder(materials, { ...definition, lamp: materials.feedLamp });
  root.add(feeder.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color, height: definition.sign.height });
  sign.root.position.set(...definition.sign.position);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...definition.controlPanel.position);
  controlPanel.root.rotation.y = definition.controlPanel.yaw;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...definition.stackLight.position);
  root.add(stackLight.root);

  return {
    root,
    materials,
    conveyor,
    locator,
    gantry,
    capTray,
    feeder,
    controlPanel,
    stackLight,
    setFeedLamp: (on) => setLamp(materials.feedLamp, on),
    setCheckLamp: (on) => setLamp(materials.checkLamp, on),
  };
}
