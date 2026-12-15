import * as THREE from 'three';
import { addMesh, box, cylinder, cylinderBetween, cylinderGeometry, group, hose, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { DRILL_STATION as D, STATE_COLORS } from './DrillAxleHolesDefinition.js';

function describe(status) {
  return {
    rows: [
      ['Car', status.unit],
      ['Clamp', status.clamp],
      ['Drill', status.drill],
      ['Holes drilled', `${status.holes} / ${status.holeTotal}`],
      ['Cars done', status.completed],
    ],
    bar: { fraction: status.holes / status.holeTotal, label: `Holes ${status.holes}/${status.holeTotal}   ·   Speed ${status.speed}×` },
  };
}

/**
 * ST1
 * ├── StationBase · StationBelt (kit line conveyor) · StationSign · ControlPanel · StackLight
 * ├── DrillUnit: cabinet, top plate, X rails
 * │   └── Carriage (slides in X) › SpindleHead (slides in Z) › housing, motor, chuck, DrillBit
 * ├── ClampStand: base plate, post, bolts
 * └── ClampHead: arm, cylinder, piston rod › ClampPad (moves in Y)
 * Everything is placed in the station frame (the groups sit at the origin).
 */
export function buildDrillStation() {
  const m = createKitMaterials();
  const materials = {
    ...m,
    bit: new THREE.MeshStandardMaterial({ color: 0xaab2ba, metalness: 0.9, roughness: 0.25 }),
    stripe: new THREE.MeshStandardMaterial({ color: 0xf2e6b8, metalness: 0.6, roughness: 0.3 }),
    padRubber: new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0, roughness: 0.95 }),
    carriage: new THREE.MeshStandardMaterial({ color: 0x8a949c, metalness: 0.5, roughness: 0.4 }),
  };
  const root = group(null, `${D.code} ${D.title}`);

  const base = createStationBase({ materials, bounds: D.bounds, walkwayZ: D.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const conveyor = createLineConveyor({
    materials,
    path: new LinePath([{ kind: 'line', from: [D.belt.start, 0], to: [D.belt.end, 0] }]),
    beltHeight: D.belt.height,
    width: D.belt.width,
    name: 'StationBelt',
  });
  root.add(conveyor.root);

  const sign = createStationSign(materials, { code: D.code, title: D.title, color: D.color, height: D.sign.height });
  sign.root.name = 'StationSign';
  sign.root.position.set(...D.sign.position);
  root.add(sign.root);

  const controlPanel = createControlPanel({ materials, title: `${D.code} · ${D.title.toUpperCase()}`, describe, stateColors: STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...D.panel.position);
  controlPanel.root.rotation.y = THREE.MathUtils.degToRad(D.panel.yaw);
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...D.stackLight.position);
  root.add(stackLight.root);

  // ---- Drilling unit ----
  const drill = group(root, 'DrillUnit');
  const { cabinet } = D.drill;
  const cw = cabinet.x[1] - cabinet.x[0];
  const cd = cabinet.z[1] - cabinet.z[0];
  const czMid = (cabinet.z[0] + cabinet.z[1]) / 2;
  roundedBox(drill, [cw, 0.75, cd], [0, 0.375, czMid], materials.machineBlue, 'Drill cabinet', 0.008, 2);
  box(drill, [0.5, 0.45, 0.003], [0, 0.4, cabinet.z[1] + 0.0015], materials.darkPanel, 'Cabinet front panel');
  roundedBox(drill, [0.3, 0.05, 0.012], [0, 0.18, cabinet.z[1] + 0.008], materials.frameDark, 'Cabinet vent', 0.003, 1);
  const label = new THREE.MeshStandardMaterial({ map: textLabel({ width: 256, height: 96, background: '#1c2024', color: '#e8eef2', lines: [{ text: 'DRILL 4.2', size: 52, y: 0.5 }] }), roughness: 0.6 });
  box(drill, [0.2, 0.075, 0.004], [0, 0.6, cabinet.z[1] + 0.005], label, 'Cabinet label');
  [-0.34, 0.34].forEach((x) => {
    roundedBox(drill, [0.05, 0.02, 0.05], [x, 0.01, cabinet.z[0] + 0.05], materials.frameDark, 'Cabinet foot', 0.004, 1);
    roundedBox(drill, [0.05, 0.02, 0.05], [x, 0.01, cabinet.z[1] - 0.05], materials.frameDark, 'Cabinet foot', 0.004, 1);
  });
  roundedBox(drill, [cw, 0.03, cd], [0, 0.765, czMid], materials.machineGrey, 'Top plate', 0.004, 1);
  [0.22, 0.48].forEach((z, i) => {
    box(drill, [0.76, 0.02, 0.02], [0, 0.79, z], materials.chrome, `X rail ${i + 1}`);
  });
  [-0.38, 0.38].forEach((x, i) => {
    roundedBox(drill, [0.02, 0.04, 0.34], [x, 0.8, czMid], materials.frameDark, `Rail stop ${i + 1}`, 0.003, 1);
  });

  const carriage = group(drill, 'Carriage', [D.drill.park, 0, 0]);
  roundedBox(carriage, [0.14, 0.065, 0.4], [0, 0.8325, czMid], materials.carriage, 'Carriage plate', 0.005, 1);
  const head = group(carriage, 'SpindleHead', [0, 0, D.drill.stroke]);
  roundedBox(head, [0.06, 0.01, 0.3], [0, 0.87, 0.23], materials.frameDark, 'Head saddle', 0.002, 1);
  cylinder(head, 0.04, 0.14, [0, D.drill.axisY, 0.15], materials.machineGrey, 'Spindle housing', { axis: 'z', segments: 24 });
  cylinder(head, 0.04, 0.16, [0, D.drill.axisY, 0.3], materials.machineBlue, 'Spindle motor', { axis: 'z', segments: 24 });
  cylinder(head, 0.043, 0.012, [0, D.drill.axisY, 0.226], materials.frameDark, 'Motor flange', { axis: 'z', segments: 24 });
  cylinder(head, 0.015, 0.04, [0, D.drill.axisY, 0.06], materials.chrome, 'Chuck', { axis: 'z', segments: 16 });
  cylinder(head, 0.011, 0.012, [0, D.drill.axisY, 0.384], materials.plasticBlack, 'Motor cap', { axis: 'z', segments: 12 });
  const bit = group(head, 'DrillBit', [0, D.drill.axisY, 0]);
  cylinder(bit, 0.0021, 0.06, [0, 0, 0.01], materials.bit, 'Bit shank', { axis: 'z', segments: 8 });
  const tipGeometry = new THREE.ConeGeometry(0.0021, 0.01, 8);
  tipGeometry.rotateX(-Math.PI / 2);
  addMesh(bit, tipGeometry, materials.bit, 'Bit tip', [0, 0, -0.025]);
  box(bit, [0.0015, 0.0015, 0.055], [0.0021, 0, 0.005], materials.stripe, 'Bit stripe');
  // Air-less cable from the motor to the cabinet (rises from the cap, ends in the cabinet top).
  hose(head, [[0.02, D.drill.axisY + 0.02, 0.37], [0.03, 0.95, 0.4], [0.03, 0.9, 0.5]], 0.005, materials.hose, 'Motor cable', { segments: 12, radialSegments: 6 });

  // ---- Clamp stand and head ----
  const stand = group(root, 'ClampStand');
  roundedBox(stand, [0.2, 0.02, 0.08], [0, 0.01, -0.26], materials.frameDark, 'Stand base plate', 0.003, 1);
  roundedBox(stand, [0.06, 1.08, 0.06], [0, 0.56, -0.25], materials.safetyYellow, 'Stand post', 0.006, 1);
  [-0.085, 0.085].forEach((x) => [-0.285, -0.235].forEach((z) => {
    cylinder(stand, 0.004, 0.006, [x, 0.023, z], materials.brushed, 'Base bolt head', { segments: 6 });
  }));

  const clamp = group(root, 'ClampHead');
  roundedBox(clamp, [0.06, 0.04, 0.25], [0, 1.08, -0.095], materials.machineGrey, 'Clamp arm', 0.004, 1);
  cylinder(clamp, 0.02, 0.08, [0, 1.14, 0], materials.machineBlue, 'Clamp cylinder', { segments: 20 });
  cylinder(clamp, 0.022, 0.008, [0, 1.184, 0], materials.frameDark, 'Clamp cylinder cap', { segments: 20 });
  const rod = addMesh(clamp, cylinderGeometry(0.006, 1, { segments: 12 }), materials.chrome, 'Piston rod');
  const pad = group(clamp, 'ClampPad');
  roundedBox(pad, [0.05, D.clamp.padHeight, 0.03], [0, D.clamp.padHeight / 2, 0], materials.padRubber, 'Pad rubber', 0.002, 1);
  cylinderBetween(clamp, [0.02, 1.16, 0.0], [0.04, 1.1, -0.1], 0.003, materials.airLine, 'Clamp air line', 8);

  const setClamp = (fraction) => {
    const padY = D.clamp.openY + (D.clamp.closedY - D.clamp.openY) * fraction;
    pad.position.y = padY;
    const top = padY + D.clamp.padHeight;
    const length = D.clamp.armTopY - top;
    rod.scale.y = length;
    rod.position.y = top + length / 2;
  };
  setClamp(0);

  const setDrill = ({ x = D.drill.park, feed = 0 }) => {
    carriage.position.x = x;
    head.position.z = D.drill.stroke * (1 - feed);
  };

  return { root, materials, conveyor, carriage, head, bit, setClamp, setDrill, controlPanel, stackLight };
}
