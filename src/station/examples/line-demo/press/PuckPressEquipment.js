import * as THREE from 'three';
import { cylinder, group, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { createPuck, PUCK_COLORS } from '../product/index.js';

function describe(status) {
  return {
    rows: [
      ['Tray', status.unit],
      ['Belt', status.belt],
      ['Ram', status.ram],
      ['Trays done', status.completed],
    ],
    bar: { fraction: status.state === 'PRESSING' ? 1 : 0, label: `Speed ${status.speed}×` },
  };
}

/**
 * PuckPress
 * ├── StationBase (slab, markings, rear fence) · StationSign · ControlPanel · StackLight
 * ├── Belt (kit line conveyor, straight, edge to edge)
 * └── PressFrame (column, arm, cylinder housing) › Ram (rod, head, the puck it holds)
 */
export function buildPuckPress(definition) {
  const materials = { ...createKitMaterials(), paint: new THREE.MeshStandardMaterial({ color: PUCK_COLORS[definition.pocket], metalness: 0.2, roughness: 0.5 }) };
  const root = group(null, `${definition.code} ${definition.title}`);
  root.add(createStationBase({ materials, bounds: definition.bounds, walkwayZ: 1.0 }).root);

  const { start, end, height, width } = definition.belt;
  const conveyor = createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [start, 0], to: [end, 0] }]), beltHeight: height, width, name: 'Belt' });
  root.add(conveyor.root);

  const { x, up, frameZ } = definition.ram;
  const frame = group(root, 'PressFrame');
  roundedBox(frame, [0.16, 1.95, 0.16], [x, 0.975, frameZ], materials.paint, 'Column', 0.01);
  roundedBox(frame, [0.4, 0.03, 0.4], [x, 0.015, frameZ], materials.frameDark, 'Column foot', 0.005);
  roundedBox(frame, [0.16, 0.14, -frameZ + 0.12], [x, 1.88, frameZ / 2], materials.paint, 'Arm', 0.01);
  cylinder(frame, 0.07, 0.5, [x, 1.7, 0], materials.stainless, 'Cylinder housing', { segments: 24 });

  const ram = group(root, 'Ram', [x, up, 0]);
  cylinder(ram, 0.022, 0.65, [0, 0.36, 0], materials.chrome, 'Ram rod', { segments: 16 });
  cylinder(ram, 0.05, 0.035, [0, 0.0175, 0], materials.machineGrey, 'Ram head', { segments: 20 });
  const puck = createPuck(definition.pocket, 'Held puck');
  puck.position.y = -0.011;
  ram.add(puck);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title });
  sign.root.position.set(0, 0, definition.bounds.minZ + 0.45);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: { PRESSING: '#5d8de0', WAITING: '#f2a516', HOLDING: '#f2a516' } });
  controlPanel.root.position.set(-0.75, 0, 0.75);
  controlPanel.root.rotation.y = 0.3;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.position.set(0.7, 0, -0.6);
  root.add(stackLight.root);

  return { root, materials, conveyor, ram, puck, controlPanel, stackLight };
}
