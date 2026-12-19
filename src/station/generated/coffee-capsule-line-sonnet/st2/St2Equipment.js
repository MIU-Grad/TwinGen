import * as THREE from 'three';
import { box, cylinder, cylinderBetween, group, lathe, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createScaraRobot } from '../../../kit/Robots.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { createFoilLid } from '../product/index.js';
import { ST2 } from './St2Definition.js';

function createMaterials() {
  const kit = createKitMaterials();
  const standard = (p) => new THREE.MeshStandardMaterial(p);
  return {
    ...kit,
    carrier: standard({ color: 0x7b7f85, metalness: 0.05, roughness: 0.6 }),
    heater: standard({ color: 0x2a2724, metalness: 0.7, roughness: 0.4 }),
    hot: standard({ color: 0xff5a1a, emissive: 0xff4a10, emissiveIntensity: 1.2, metalness: 0.3, roughness: 0.5 }),
    lidEdge: standard({ color: 0xd9dde0, metalness: 0.9, roughness: 0.25 }),
    blueSteel: standard({ color: 0x2b64b0, metalness: 0.4, roughness: 0.5 }),
  };
}

/** Pocket carrier: grey plate with a raised locating ring; origin the middle of its underside. */
export function createCarrier(materials) {
  const { size, ringInner, ringOuter, ringHeight } = ST2.carrier;
  const root = group(null, 'PocketCarrier');
  roundedBox(root, size, [0, size[1] / 2, 0], materials.carrier, 'Carrier plate', 0.008, 1);
  lathe(root, [[ringInner, 0], [ringOuter, 0], [ringOuter, ringHeight], [ringInner, ringHeight], [ringInner, 0]], [0, size[1], 0], materials.carrier, 'Locating ring', { segments: 20 });
  return root;
}

function buildMagazine(root, materials) {
  const { x, z } = ST2.magazine;
  const mag = group(root, 'LidMagazine', [x, 0, z]);
  roundedBox(mag, [0.16, 0.03, 0.16], [0, 0.015, 0], materials.frameDark, 'Magazine base plate', 0.004, 1);
  roundedBox(mag, [0.1, 0.31, 0.1], [0, 0.185, 0], materials.machineGrey, 'Magazine pedestal', 0.005, 1);
  lathe(mag, [[0.026, 0], [0.032, 0], [0.032, 0.605], [0.026, 0.605], [0.026, 0]], [0, 0.34, 0], materials.stainless, 'Lid tube', { segments: 24 });
  cylinder(mag, 0.0255, 0.012, [0, 0.346, 0], materials.machineGrey, 'Spring riser', { segments: 16 });
  cylinder(mag, 0.022, 0.598, [0, 0.651, 0], materials.lidEdge, 'Lid stack', { segments: 24 });
  roundedBox(mag, [0.012, 0.5, 0.004], [0, 0.65, 0.0335], materials.sightGlass, 'Lid slot glass', 0.001, 1);
  box(mag, [0.008, 0.5, 0.002], [0, 0.65, 0.0305], materials.lidEdge, 'Lid slot edges');
  const label = new THREE.MeshStandardMaterial({ map: textLabel({ width: 256, height: 96, background: '#f2f2f2', lines: [{ text: 'FOIL LIDS Ø44', size: 40, y: 0.5 }] }), roughness: 0.6 });
  box(mag, [0.08, 0.03, 0.004], [0, 0.2, 0.052], label, 'Magazine label plate');
  // The top lid of the stack, shown always (a spring riser keeps it at the same height).
  const top = createFoilLid('Magazine lid');
  top.position.set(0, ST2.magazine.topLidY, 0);
  mag.add(top);
  return { root: mag, topLid: top, label };
}

function buildPress(root, materials) {
  const [cx, cz] = ST2.press.column;
  const unit = group(root, 'SealHeadUnit');
  const column = group(root, 'SealPressColumn');
  roundedBox(column, [0.2, 0.03, 0.2], [cx, 0.015, cz], materials.frameDark, 'Column base plate', 0.004, 1);
  roundedBox(column, [0.12, 1.35, 0.12], [cx, 0.705, cz], materials.blueSteel, 'Press column', 0.006, 1);
  roundedBox(column, [0.04, 0.1, 0.08], [0.44, 1.0, cz], materials.plasticBlack, 'Valve box', 0.004, 1);
  cylinderBetween(column, [0.452, 1.05, cz], [0.452, 1.38, cz], 0.004, materials.airLine, 'Valve air line', 8);
  roundedBox(unit, [0.2, 0.47, 0.2], [cx, 1.615, cz], materials.blueSteel, 'Shoulder block', 0.008, 1);
  roundedBox(unit, [0.36, 0.2, 0.14], [0.17, 1.75, cz], materials.blueSteel, 'Seal arm 1', 0.008, 1);
  roundedBox(unit, [0.14, 0.2, 0.35], [0, 1.75, -0.135], materials.blueSteel, 'Seal arm 2', 0.008, 1);
  cylinder(unit, 0.035, 0.13, [0, 1.585, 0], materials.machineGrey, 'Pneumatic cylinder', { segments: 20 });
  // Moving part: head, ring; the rod and heater cable stretch with it.
  const head = group(unit, 'SealHead', [0, ST2.press.headUp, 0]);
  lathe(head, [[0.016, 0], [0.022, 0], [0.022, 0.003], [0.016, 0.003], [0.016, 0]], [0, 0, 0], materials.hot, 'Sealing ring', { segments: 20 });
  cylinder(head, 0.024, 0.047, [0, 0.003 + 0.0235, 0], materials.heater, 'Heater block', { segments: 20 });
  cylinder(head, 0.0255, 0.012, [0, 0.03, 0], materials.hot, 'Heater band', { segments: 20 });
  box(head, [0.02, 0.02, 0.016], [0.036, 0.04, 0], materials.heater, 'Heater lug');
  const rod = cylinder(unit, 0.01, 1, [0, 1.5, 0], materials.chrome, 'Seal rod', { segments: 12 });
  const cable = cylinder(unit, 0.003, 1, [0.045, 1.5, 0], materials.hose, 'Heater cable', { segments: 6 });
  const headPos = (offset) => {
    const y = ST2.press.headUp - offset;
    head.position.y = y;
    const rodTop = ST2.press.cylinderBottom + 0.05;
    const rodBottom = y + 0.05;
    rod.scale.y = Math.max(rodTop - rodBottom, 0.001);
    rod.position.y = (rodTop + rodBottom) / 2;
    const cableTop = 1.68;
    const cableBottom = y + 0.05;
    cable.scale.y = cableTop - cableBottom;
    cable.position.y = (cableTop + cableBottom) / 2;
  };
  headPos(0);
  return { unit, head, setHead: headPos };
}

function buildStop(root, materials) {
  const stop = group(root, 'CarrierStop');
  roundedBox(stop, [0.06, 0.08, 0.06], [0.075, 0.96, 0.16 + 0.03], materials.machineGrey, 'Stop block', 0.004, 1);
  const finger = roundedBox(stop, [0.015, 0.03, 0.15], [ST2.stop.x, 0.915, 0.085], materials.chrome, 'Stop finger', 0.002, 1);
  [0.18, 0.2].forEach((z, i) => cylinder(stop, 0.006, 0.012, [0.075 + (i ? 0.015 : -0.015), 0.965, 0.222 + 0.006], materials.plasticBlack, `Cable fitting ${i + 1}`, { axis: 'z', segments: 8 }));
  cylinderBetween(stop, [0.075, 0.93, 0.19], [0.075, 0.86, 0.19], 0.004, materials.airLine, 'Stop air line', 8);
  const set = (t) => { finger.position.y = 0.915 - ST2.stop.lowerBy * (1 - t); finger.visible = t > 0.05; };
  set(0);
  return { root: stop, set };
}

/** Gives the SCARA's gripper its vacuum cup between the fingers. */
function addVacuumCup(robot, materials) {
  const cup = group(robot.tool, 'LidCup');
  cylinder(cup, 0.015, 0.012, [0, 0.006, 0], materials.plasticBlack, 'Cup skirt', { radiusBottom: 0.015, segments: 16 });
  cylinder(cup, 0.0055, 0.1, [0, 0.062, 0], materials.plasticBlack, 'Cup neck', { segments: 10 });
  const ejector = roundedBox(cup, [0.02, 0.02, 0.02], [0.062, 0.15, 0], materials.machineGrey, 'Vacuum ejector', 0.003, 1);
  cylinderBetween(cup, [0, 0.1, 0], [ejector.position.x, ejector.position.y, 0], 0.0025, materials.airLine, 'Cup air line', 6);
}

/**
 * ST2 root
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── MainBelt (line conveyor) · CarrierStop
 * ├── LidMagazine · LidScara (LidGripper, LidCup)
 * └── SealPressColumn · SealHeadUnit › SealHead
 * (products and their PocketCarrier are added by the cycle)
 */
export function buildSt2(definition = ST2) {
  const materials = createMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const belt = createLineConveyor({
    materials, beltHeight: definition.beltHeight, width: definition.beltWidth, name: 'MainBelt',
    path: new LinePath([{ kind: 'line', from: [definition.bounds.minX, 0], to: [definition.bounds.maxX, 0] }]),
  });
  root.add(belt.root);
  const stop = buildStop(root, materials);
  const magazine = buildMagazine(root, materials);

  const scara = createScaraRobot({ materials, ...definition.scara, name: 'LidScara' });
  scara.gripper.root.name = 'LidGripper';
  addVacuumCup(scara, materials);
  root.add(scara.root);

  const press = buildPress(root, materials);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: '#c9772b' });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, definition.bounds.minZ + 0.45);
  root.add(sign.root);

  const describe = (s) => ({
    rows: [['Unit', s.unit], ['SCARA', s.robot], ['Seal head', s.sealHead], ['Temperature', `${s.sealTemp} °C`], ['Capsules sealed', s.completed]],
    bar: { fraction: s.lids / s.lidTotal, label: `Lid ${s.lids}/${s.lidTotal}   ·   Speed ${s.speed}×` },
  });
  const controlPanel = createControlPanel({
    materials, title: 'ST2 · FOIL LID SEALING', describe,
    stateColors: { INFEED: '#4fb3e8', LID_PLACING: '#e3a52b', SEALING: '#e0562a', OUTPUT: '#39c46a', FAULT: '#d8362f', WAITING: '#f2a516', HOLDING: '#f2a516' },
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...definition.panel.position);
  controlPanel.root.rotation.y = definition.panel.yaw;
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...definition.stackLight.position);
  root.add(stackLight.root);

  return { root, materials, belt, stop, magazine, scara, press, controlPanel, stackLight };
}
