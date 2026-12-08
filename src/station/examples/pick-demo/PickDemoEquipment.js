import * as THREE from 'three';
import { group, roundedBox } from '../../kit/Geometry.js';
import { createKitMaterials } from '../../kit/Materials.js';
import { createStationBase } from '../../kit/StationBase.js';
import { createPalletConveyor, createStackLight, createStationSign, createTable } from '../../kit/Equipment.js';
import { createControlPanel } from '../../kit/ControlPanel.js';
import { createScaraRobot } from '../../kit/Robots.js';
import { PICK_DEMO } from './PickDemoDefinition.js';

/** Kit materials plus this station's own finishes. */
function createPickDemoMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    part: standard({ color: 0xd8572a, metalness: 0.1, roughness: 0.45 }),
    tote: standard({ color: 0x2f6fb0, metalness: 0.05, roughness: 0.6 }),
  };
}

/** Open plastic tote, origin at the centre of its floor. Written for this station. */
function createTote(materials, { columns, rows, pitch }) {
  const root = group(null, 'Tote');
  const [width, depth, height, wall] = [columns * pitch + 0.04, rows * pitch + 0.04, 0.12, 0.012];
  roundedBox(root, [width, wall, depth], [0, wall / 2, 0], materials.tote, 'Tote floor', 0.004);
  [-1, 1].forEach((side) => {
    roundedBox(root, [width, height, wall], [0, height / 2, side * (depth / 2 - wall / 2)], materials.tote, 'Tote wall', 0.004);
    roundedBox(root, [wall, height, depth], [side * (width / 2 - wall / 2), height / 2, 0], materials.tote, 'Tote wall', 0.004);
  });
  return { root, floorY: wall };
}

/** One part: a small machined block. */
export function createPart(materials, size, serial) {
  const part = group(null, `Part ${serial}`);
  roundedBox(part, size, [0, 0, 0], materials.part, 'Part body', 0.01);
  return part;
}

function describe(status) {
  return {
    rows: [
      ['Robot', status.robot],
      ['Gripper', status.gripper],
      ['Tote', `${status.inTote} / ${status.toteSize}`],
      ['Parts picked', status.picked],
      ['Totes filled', status.totes],
    ],
    bar: { fraction: status.inTote / status.toteSize, label: `Tote ${status.inTote}/${status.toteSize}   ·   Speed ${status.speed}×` },
  };
}

/**
 * PickDemoStation
 * ├── StationBase (slab, markings, rear fence) · StationSign · ControlPanel · StackLight
 * ├── InfeedConveyor (pallet conveyor along +X)
 * ├── ScaraRobot (J1 › J2 › J3 › J4 › Tool › Gripper)
 * └── ToteTable › Tote (parts are attached to the tote once placed)
 */
export function buildPickDemo(definition = PICK_DEMO) {
  const materials = createPickDemoMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  root.add(createStationBase({ materials, bounds: definition.bounds, walkwayZ: 1.0 }).root);

  const { start, end, beltHeight, strandZ, strandWidth, carrierLength } = definition.conveyor;
  const conveyor = createPalletConveyor({ materials, name: 'InfeedConveyor', start, end, beltHeight, strandZ, strandWidth, carrierLength, returnLine: false });
  root.add(conveyor.root);

  const scara = createScaraRobot({ materials, ...definition.scara });
  root.add(scara.root);

  const [toteX, toteZ] = definition.tote.center;
  const table = createTable(materials, { length: 0.7, width: 0.6, height: definition.tote.tableHeight, name: 'ToteTable' });
  table.root.position.set(toteX, 0, toteZ);
  root.add(table.root);
  const tote = createTote(materials, definition.tote);
  tote.root.position.set(toteX, table.topY, toteZ);
  root.add(tote.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title });
  sign.root.position.set(0, 0, definition.bounds.minZ + 0.45);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: { PICKING: '#5d8de0', TOTE_SWAP: '#f2a516' } });
  controlPanel.root.position.set(-1.2, 0, 0.9);
  controlPanel.root.rotation.y = 0.3;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.position.set(1.85, 0, -0.65);
  root.add(stackLight.root);

  return { root, materials, conveyor, scara, tote, controlPanel, stackLight };
}
