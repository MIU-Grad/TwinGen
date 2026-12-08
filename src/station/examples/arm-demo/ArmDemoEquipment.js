import * as THREE from 'three';
import { group, roundedBox } from '../../kit/Geometry.js';
import { createKitMaterials } from '../../kit/Materials.js';
import { createStationBase } from '../../kit/StationBase.js';
import { createPalletConveyor, createStackLight, createStationSign, createTable } from '../../kit/Equipment.js';
import { createControlPanel } from '../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../kit/Robots.js';
import { ARM_DEMO } from './ArmDemoDefinition.js';

/** Kit materials plus this station's own finishes. */
function createArmDemoMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    part: standard({ color: 0x3f8f5a, metalness: 0.2, roughness: 0.4 }),
    tray: standard({ color: 0x30353a, metalness: 0.1, roughness: 0.7 }),
  };
}

/** Shallow tray with a rim, origin at the centre of its floor. Written for this station. */
function createTray(materials, { columns, rows, pitchX, pitchZ }) {
  const root = group(null, 'Tray');
  const [width, depth, height, wall] = [columns * pitchX + 0.06, rows * pitchZ + 0.04, 0.05, 0.012];
  roundedBox(root, [width, wall, depth], [0, wall / 2, 0], materials.tray, 'Tray floor', 0.004);
  [-1, 1].forEach((side) => {
    roundedBox(root, [width, height, wall], [0, height / 2, side * (depth / 2 - wall / 2)], materials.tray, 'Tray rim', 0.004);
    roundedBox(root, [wall, height, depth], [side * (width / 2 - wall / 2), height / 2, 0], materials.tray, 'Tray rim', 0.004);
  });
  return { root, floorY: wall };
}

/** One part: a machined block. */
export function createPart(materials, size, serial) {
  const part = group(null, `Part ${serial}`);
  roundedBox(part, size, [0, 0, 0], materials.part, 'Part body', 0.008);
  return part;
}

function describe(status) {
  return {
    rows: [
      ['Robot', status.robot],
      ['Gripper', status.gripper],
      ['Tray', `${status.inTray} / ${status.traySize}`],
      ['Parts placed', status.placed],
      ['Trays filled', status.trays],
    ],
    bar: { fraction: status.inTray / status.traySize, label: `Tray ${status.inTray}/${status.traySize}   ·   Speed ${status.speed}×` },
  };
}

/**
 * ArmDemoStation
 * ├── StationBase (slab, markings, rear fence) · StationSign · ControlPanel · StackLight
 * ├── InfeedConveyor (pallet conveyor along +X)
 * ├── SixAxisArm (Arm mount › Arm model › joint_a1 › … › joint_a6 › A6 Flange › Tool › Gripper)
 * └── TrayTable › Tray (parts are attached to the tray once placed)
 */
export function buildArmDemo(definition = ARM_DEMO) {
  const materials = createArmDemoMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  root.add(createStationBase({ materials, bounds: definition.bounds, walkwayZ: 1.1 }).root);

  const { start, end, beltHeight, strandZ, strandWidth, carrierLength } = definition.conveyor;
  const conveyor = createPalletConveyor({ materials, name: 'InfeedConveyor', start, end, beltHeight, strandZ, strandWidth, carrierLength, returnLine: false });
  root.add(conveyor.root);

  const arm = createSixAxisArm({ materials, ...definition.arm });
  root.add(arm.root);

  const [trayX, trayZ] = definition.tray.center;
  const table = createTable(materials, { length: 0.6, width: 0.9, height: definition.tray.tableHeight, name: 'TrayTable' });
  table.root.position.set(trayX, 0, trayZ);
  root.add(table.root);
  const tray = createTray(materials, definition.tray);
  tray.root.position.set(trayX, table.topY, trayZ);
  root.add(tray.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title });
  sign.root.position.set(-0.6, 0, definition.bounds.minZ + 0.45);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: { PICKING: '#5d8de0', TRAY_SWAP: '#f2a516' } });
  controlPanel.root.position.set(-1.4, 0, 1.0);
  controlPanel.root.rotation.y = 0.3;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.position.set(2.2, 0, -0.9);
  root.add(stackLight.root);

  return { root, materials, conveyor, arm, tray, controlPanel, stackLight };
}
