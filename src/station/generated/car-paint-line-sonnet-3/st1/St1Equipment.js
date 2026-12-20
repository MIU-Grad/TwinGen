import * as THREE from 'three';
import { addMesh, box, cylinder, group, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStationSign, createStackLight } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { ST1 } from './St1Definition.js';

/*
 * Tree: StationRoot
 *   StationBase, MainConveyor, DipTank (walls, rim, Solution), OverheadHoist
 *     (posts, rails, HoistBridge: beams, trucks, motor, drums, cables, SkidHooks frame with rods
 *      and hooks), StationSign, ControlPanel, StackLight
 */
export function createMaterials() {
  const kit = createKitMaterials();
  return {
    ...kit,
    tankSteel: new THREE.MeshStandardMaterial({ color: 0x5d646b, metalness: 0.6, roughness: 0.5 }),
    tankFloor: new THREE.MeshStandardMaterial({ color: 0x2b2f34, metalness: 0.6, roughness: 0.6 }),
    solution: new THREE.MeshStandardMaterial({ color: ST1.tank.color, transparent: true, opacity: ST1.tank.opacity, roughness: 0.2, depthWrite: false }),
    solutionTop: new THREE.MeshStandardMaterial({ color: 0xa876d0, transparent: true, opacity: 0.45, roughness: 0.1, metalness: 0.2, depthWrite: false }),
    drop: new THREE.MeshStandardMaterial({ color: ST1.tank.color, roughness: 0.2 }),
    cable: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.4 }),
  };
}

function buildTank(root, m) {
  const t = ST1.tank;
  const [sx, sy, sz] = t.size;
  const tank = group(root, 'DipTank', [t.center[0], 0, t.center[1]]);
  roundedBox(tank, [sx, t.floor, sz], [0, t.floor / 2, 0], m.tankFloor, 'Tank floor plate', 0.01, 1);
  const wallH = sy - t.floor - t.rim;
  [-1, 1].forEach((s, i) => {
    roundedBox(tank, [sx, wallH, t.wall], [0, t.floor + wallH / 2, s * (sz / 2 - t.wall / 2)], m.tankSteel, `Tank long wall ${i + 1}`, 0.008, 1);
    box(tank, [sx, t.rim, t.wall], [0, sy - t.rim / 2, s * (sz / 2 - t.wall / 2)], m.stainless, `Tank rim cap long ${i + 1}`);
    roundedBox(tank, [t.wall, wallH, sz - 2 * t.wall], [s * (sx / 2 - t.wall / 2), t.floor + wallH / 2, 0], m.tankSteel, `Tank end wall ${i + 1}`, 0.008, 1);
    box(tank, [t.wall, t.rim, sz - 2 * t.wall], [s * (sx / 2 - t.wall / 2), sy - t.rim / 2, 0], m.stainless, `Tank rim cap end ${i + 1}`);
  });
  // stiffener ribs and feet on the outside of the long walls
  [-2, -1, 0, 1, 2].forEach((k, i) => {
    [-1, 1].forEach((s, j) => box(tank, [0.08, wallH - 0.1, 0.05], [k * 1.0, t.floor + wallH / 2, s * (sz / 2 + 0.025)], m.frame, `Tank rib ${i * 2 + j + 1}`));
  });
  const inner = [sx - 2 * t.wall, t.solutionTop - t.solutionBottom, sz - 2 * t.wall];
  // BoxGeometry face order: +x, -x, +y (the lighter top face), -y, +z, -z
  const body = addMesh(tank, new THREE.BoxGeometry(inner[0], inner[1], inner[2]), [m.solution, m.solution, m.solutionTop, m.solution, m.solution, m.solution], 'Solution', [0, t.solutionBottom + inner[1] / 2, 0], { castShadow: false });
  body.renderOrder = 1;
  // overflow pipe and valve on the rear long wall's outside
  cylinder(tank, 0.04, 0.5, [2.2, 1.3, -sz / 2 - 0.1], m.stainless, 'Drain pipe', { axis: 'y', segments: 12 });
  cylinder(tank, 0.06, 0.1, [2.2, 0.9, -sz / 2 - 0.1], m.safetyYellow, 'Drain valve', { axis: 'x', segments: 12 });
  return tank;
}

function buildHoist(root, m) {
  const h = ST1.hoist;
  const hoist = group(root, 'OverheadHoist');
  let n = 0;
  [-1, 1].forEach((sx) => h.postZ.forEach((z) => {
    n += 1;
    roundedBox(hoist, h.postSize, [sx * h.postX, h.postSize[1] / 2, z], m.frameDark, `Hoist post ${n}`, 0.01, 1);
    box(hoist, h.plate, [sx * h.postX, h.plate[1] / 2, z], m.frameDark, `Post base plate ${n}`);
    [-1, 1].forEach((fx, i) => [-1, 1].forEach((fz, j) => cylinder(hoist, 0.015, 0.03, [sx * h.postX + fx * 0.15, 0.035, z + fz * 0.15], m.chrome, `Anchor bolt ${n}.${i * 2 + j + 1}`, { segments: 6 })));
  }));
  const railLen = h.railZ[1] - h.railZ[0];
  [-1, 1].forEach((sx, i) => {
    roundedBox(hoist, [0.15, h.railY[1] - h.railY[0], railLen], [sx * h.postX, (h.railY[0] + h.railY[1]) / 2, (h.railZ[0] + h.railZ[1]) / 2], m.aluminium, `Hoist rail ${i + 1}`, 0.01, 1);
  });
  // the bridge, which travels along z
  const bridge = group(hoist, 'HoistBridge');
  roundedBox(bridge, [5.8, h.bridgeY[1] - h.bridgeY[0], 0.4], [0, (h.bridgeY[0] + h.bridgeY[1]) / 2, 0], m.machineBlue, 'Bridge beam', 0.015, 1);
  [-1, 1].forEach((sx, i) => {
    roundedBox(bridge, [0.4, 0.2, 0.5], [sx * h.postX, (h.bridgeY[0] + h.bridgeY[1]) / 2, 0], m.machineBlue, `Bridge end truck ${i + 1}`, 0.015, 1);
    [-1, 1].forEach((sz, j) => cylinder(bridge, 0.05, 0.04, [sx * h.postX, h.railY[1] + 0.05, sz * 0.18], m.frameDark, `Truck wheel ${i * 2 + j + 1}`, { axis: 'x', segments: 12 }));
  });
  roundedBox(bridge, [0.3, 0.25, 0.3], [0, 5.5, 0.35], m.machineGrey, 'Hoist motor box', 0.01, 1);
  const drums = [];
  [-1, 1].forEach((sx, i) => {
    cylinder(bridge, h.drumRadius, h.drumLength, [sx * h.drumX, h.drumY, 0], m.frameDark, `Cable drum ${i + 1}`, { axis: 'z', segments: 20 });
    box(bridge, [0.06, 0.12, 0.34], [sx * h.drumX, h.bridgeY[0] - 0.04, 0], m.frame, `Drum bracket ${i + 1}`);
    drums.push(sx * h.drumX);
  });
  // yellow hook frame
  const frame = group(bridge, 'SkidHooks');
  [-1, 1].forEach((sx, i) => {
    box(frame, [0.1, 0.1, 1.8], [sx * 2.3, 0, 0], m.safetyYellow, `Frame cross beam ${i + 1}`);
    box(frame, [4.7, 0.1, 0.1], [0, 0, sx * 0.8], m.safetyYellow, `Frame long beam ${i + 1}`);
  });
  let k = 0;
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    k += 1;
    const x = sx * 2.3; const z = sz * 0.8;
    cylinder(frame, 0.015, h.rodLength, [x, -h.rodLength / 2, z], m.chrome, `Hook rod ${k}`, { segments: 8 });
    const hook = addMesh(frame, new THREE.TorusGeometry(0.02, 0.007, 6, 10, Math.PI * 1.5), m.chrome, `Hook ${k}`, [x, -h.hookDrop + 0.02, z]);
    hook.rotation.set(0, Math.PI / 2, Math.PI * 0.75);
  }));
  const cables = [-1, 1].map((sx, i) => {
    const cable = cylinder(bridge, 0.01, 1, [sx * h.drumX, 4.5, 0], m.cable, `Hoist cable ${i + 1}`, { segments: 6 });
    return cable;
  });
  /** Puts the bridge at z and the hook frame centre at height y. */
  const setPose = (z, y) => {
    bridge.position.z = z;
    frame.position.y = y;
    const len = h.cableTopY - y;
    cables.forEach((c) => { c.scale.y = len; c.position.y = y + len / 2; });
  };
  setPose(0, h.frameHome);
  return { root: hoist, bridge, frame, setPose };
}

export function buildPretreatment() {
  const m = createMaterials();
  const root = group(null, 'Pretreatment');
  const base = createStationBase({ materials: m, bounds: ST1.bounds, walkwayZ: ST1.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);
  const b = ST1.belt;
  const conveyor = createLineConveyor({ materials: m, path: new LinePath([{ kind: 'line', from: [b.start, 0], to: [b.end, 0] }]), beltHeight: b.height, width: b.width, name: 'MainConveyor' });
  root.add(conveyor.root);
  buildTank(root, m);
  const hoist = buildHoist(root, m);
  const sign = createStationSign(m, { code: 'ST1', title: 'Pre-treatment', color: '#7b3fa8' });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, -3.75);
  root.add(sign.root);
  const controlPanel = createControlPanel({
    materials: m,
    title: 'ST1 · PRE-TREATMENT',
    stateColors: ST1.stateColors,
    describe: (s) => ({
      rows: [['Unit', s.unit], ['Hoist', s.hoist], ['Body', s.body], ['Dip done', `${s.dipped} / 1`], ['Bodies treated', s.completed]],
      bar: { fraction: s.dipped, label: `Dip ${s.dipped}/1   ·   Speed ${s.speed}×` },
    }),
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-3.3, 0, 2.05);
  controlPanel.root.rotation.y = (17 * Math.PI) / 180;
  root.add(controlPanel.root);
  const stackLight = createStackLight(m);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(3.6, 0, -3);
  root.add(stackLight.root);
  return { root, materials: m, conveyor, hoist, controlPanel, stackLight };
}
