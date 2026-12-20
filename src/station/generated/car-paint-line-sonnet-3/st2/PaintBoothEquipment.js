import * as THREE from 'three';
import { addMesh, box, cylinder, cylinderBetween, group, hose, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../../kit/Robots.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { BOOTH } from './PaintBoothDefinition.js';

function createMaterials() {
  const std = (p) => new THREE.MeshStandardMaterial(p);
  return {
    ...createKitMaterials(),
    wall: std({ color: 0xc9cdd1, metalness: 0.2, roughness: 0.6 }),
    roof: std({ color: 0x9aa0a6, metalness: 0.3, roughness: 0.55 }),
    platform: std({ color: 0x33373c, metalness: 0.4, roughness: 0.6 }),
    gun: std({ color: 0x8c9399, metalness: 0.6, roughness: 0.35 }),
    cabinet: std({ color: 0x8a9096, metalness: 0.3, roughness: 0.55 }),
    canisterGreen: std({ color: 0x1f7a4a, roughness: 0.4 }),
    canisterRed: std({ color: 0xc0261f, roughness: 0.4 }),
    canisterClear: std({ color: 0xa7d8ee, roughness: 0.2, transparent: true, opacity: 0.7 }),
    lampPanel: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4d6, emissiveIntensity: 1.1, roughness: 0.4 }),
  };
}

function buildWalls(root, m) {
  const { walls } = BOOTH;
  const L = walls.halfLength;
  const rear = group(root, 'BoothRearWall', [0, 0, walls.rearZ]);
  roundedBox(rear, [2 * L, walls.height, walls.thickness], [0, walls.height / 2, 0], m.wall, 'Rear wall panel', 0.005, 1);
  [-2.2, -1.1, 0, 1.1, 2.2].forEach((x, i) => {
    box(rear, [0.8, 0.3, 0.012], [x, 2.3, walls.thickness / 2 + 0.004], m.lampPanel, `Rear lamp panel ${i + 1}`);
  });

  const front = group(root, 'BoothFrontWall', [0, 0, walls.frontZ]);
  const t = walls.thickness;
  roundedBox(front, [2 * L, 1.2, t], [0, 0.6, 0], m.wall, 'Front wall lower panel', 0.005, 1);
  roundedBox(front, [2 * L, walls.height - 2.2, t], [0, 2.2 + (walls.height - 2.2) / 2, 0], m.wall, 'Front wall upper panel', 0.005, 1);
  [[-2.625, 0.25], [-0.9, 0.4], [0.9, 0.4], [2.625, 0.25]].forEach(([x, w], i) => {
    roundedBox(front, [w, 1, t], [x, 1.7, 0], m.wall, `Front wall pillar ${i + 1}`, 0.005, 1);
  });
  [-1.8, 0, 1.8].forEach((x, i) => {
    const pane = box(front, [1.4, 1.0, 0.02], [x, 1.7, 0], m.sightGlass, `Inspection window ${i + 1}`);
    pane.castShadow = false;
  });

  const ends = [
    ['EndWallLR', -1, -1], ['EndWallLF', -1, 1], ['EndWallRR', 1, -1], ['EndWallRF', 1, 1],
  ];
  ends.forEach(([id, sx, sz]) => {
    const w = group(root, id, [sx * (L + walls.endThickness / 2 - 0.075 + 0.075) - sx * 0, 0, sz * 1.75]);
    w.position.x = sx * 2.825;
    roundedBox(w, [walls.endThickness, walls.height, 1.1], [0, walls.height / 2, 0], m.wall, `${id} panel`, 0.005, 1);
  });
  ['EndHeaderL', 'EndHeaderR'].forEach((id, i) => {
    const h = group(root, id, [i === 0 ? -2.825 : 2.825, 2.6, 0]);
    roundedBox(h, [walls.endThickness, 0.25, walls.openingWidth], [0, 0.125, 0], m.wall, `${id} beam`, 0.005, 1);
  });
  // Hose port through the right rear end wall (a grommet ring on each face).
  const port = group(root, 'HosePort', [2.825, 2.3, -1.75]);
  [-1, 1].forEach((s) => cylinder(port, 0.07, 0.02, [s * 0.085, 0, 0], m.plasticBlack, `Hose port ring ${s > 0 ? 'outer' : 'inner'}`, { axis: 'x', segments: 16 }));

  const roof = group(root, 'BoothRoof', [0, BOOTH.roof.y, 0]);
  roundedBox(roof, BOOTH.roof.size, [0, 0.075, 0], m.roof, 'Roof panel', 0.01, 1);
  roundedBox(roof, [0.8, 0.15, 0.8], [0, 0.225, 0], m.machineGrey, 'Air-supply plenum', 0.01, 1);
  cylinder(roof, 0.15, 0.3, [2.6, 0.3, -2.0], m.stainless, 'Extraction duct', { segments: 20 });
}

function buildPlatform(root, m, id, z) {
  const p = group(root, id, [0, 0, z]);
  const { size, plate } = BOOTH.platform;
  roundedBox(p, size, [0, size[1] / 2, 0], m.platform, `${id} body`, 0.01, 1);
  box(p, plate, [0, plate[1] / 2, 0], m.frameDark, `${id} base plate`);
  box(p, [0.46, 0.02, 0.46], [0, size[1] + 0.01, 0], m.frameDark, `${id} top plate`);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz], i) => {
    cylinder(p, 0.012, 0.015, [sx * 0.2, size[1] + 0.0275, sz * 0.2], m.chrome, `${id} bolt ${i + 1}`, { segments: 6 });
  });
}

/** Spray gun on an arm's tool: replaces the kit gripper. Returns { gun, cone, nozzleMat }. */
function buildGun(arm, m, id) {
  arm.gripper.root.visible = false;
  const gun = group(arm.tool, id);
  cylinder(gun, 0.022, 0.26, [0, 0.13, 0], m.gun, `${id} neck`, { segments: 12 });
  roundedBox(gun, [0.05, 0.07, 0.11], [0, 0, -0.045], m.gun, `${id} body`, 0.008, 1);
  roundedBox(gun, [0.02, 0.05, 0.012], [0, -0.04, -0.02], m.frameDark, `${id} trigger`, 0.003, 1);
  cylinder(gun, 0.016, 0.06, [0, 0, -0.12], m.chrome, `${id} nozzle block`, { axis: 'z', segments: 12 });
  cylinder(gun, 0.03, 0.04, [0, 0.27, 0], m.frameDark, `${id} flange`, { segments: 14 });
  const fitting = cylinder(gun, 0.012, 0.03, [0.045, 0.25, 0.0], m.chrome, `${id} hose fitting`, { segments: 8 });
  hose(gun, [[0.0, 0.015, -0.07], [0.04, 0.06, -0.06], [0.07, 0.15, -0.02], [0.045, 0.235, 0]], 0.007, m.hose, `${id} hose`, { segments: 12, radialSegments: 5 });
  const { coneLength, coneR0, coneR1, nozzleReach } = BOOTH.spray;
  const coneMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide });
  const geometry = new THREE.CylinderGeometry(coneR1, coneR0, coneLength, 20, 1, true);
  const cone = addMesh(gun, geometry, coneMat, `${id} spray cone`, [0, 0, -(nozzleReach + coneLength / 2)], { castShadow: false, receiveShadow: false });
  cone.rotation.x = -Math.PI / 2;
  cone.visible = false;
  return { gun, cone, coneMat, fitting };
}

function buildCabinet(root, m) {
  const c = group(root, 'PaintCabinet', [3.5, 0, -1.6]);
  // Hollow front: back block plus a frame around a window opening, so the canisters show.
  roundedBox(c, [0.9, 1.9, 0.5], [0, 0.95, -0.15], m.cabinet, 'Cabinet body', 0.01, 1);
  box(c, [0.9, 0.65, 0.3], [0, 0.325, 0.25], m.cabinet, 'Cabinet front base');
  box(c, [0.9, 0.35, 0.3], [0, 1.725, 0.25], m.cabinet, 'Cabinet front top');
  [-1, 1].forEach((sx) => box(c, [0.05, 0.9, 0.3], [sx * 0.425, 1.1, 0.25], m.cabinet, 'Cabinet front post'));
  box(c, [0.8, 0.9, 0.012], [0, 1.1, 0.4 + 0.004], m.sightGlass, 'Cabinet window').castShadow = false;
  [[-0.26, m.canisterGreen, 'dark green'], [0, m.canisterRed, 'red'], [0.26, m.canisterClear, 'clear']].forEach(([x, mat, label]) => {
    cylinder(c, 0.1, 0.6, [x, 1.0, 0.2], mat, `Canister ${label}`, { segments: 16 });
    cylinder(c, 0.104, 0.04, [x, 1.32, 0.2], m.plasticBlack, `Canister cap ${label}`, { segments: 16 });
  });
  roundedBox(c, [0.5, 0.25, 0.4], [-0.1, 2.025, 0], m.machineBlue, 'Pump unit', 0.01, 1);
  cylinder(c, 0.05, 0.12, [0.25, 2.0, 0.05], m.motor, 'Pump motor', { segments: 14 });
  cylinder(c, 0.03, 0.08, [0, 1.94, -0.2], m.chrome, 'Hose outlet', { segments: 10 });
  const label = new THREE.MeshStandardMaterial({ map: textLabel({ width: 256, height: 96, background: '#c0392b', color: '#fff', lines: [{ text: 'PAINT SUPPLY', size: 40, y: 0.5 }] }) });
  box(c, [0.5, 0.1, 0.01], [0, 1.65, 0.405], label, 'Cabinet label');
}

function buildHoses(root, m) {
  // Bundled hose: cabinet top → arch → through the port → rail start.
  hose(root, [[3.5, 1.94, -1.8], [3.5, 2.25, -1.8], [3.35, 2.3, -1.75], [3.0, 2.3, -1.75], [2.6, 2.3, -1.75], [2.5, 2.55, -1.75]], 0.025, m.hose, 'Paint hose bundle', { segments: 40, radialSegments: 8 });
  cylinder(root, 0.04, 0.12, [2.5, 2.62, -1.75], m.chrome, 'Hose rail inlet', { segments: 10 });
  // Overhead hose rail y = 2.7: x 2.75 → 0 along z = -1.75, then across to z = +1.75.
  cylinderBetween(root, [2.75, 2.7, -1.75], [0, 2.7, -1.75], 0.04, m.frameDark, 'Hose rail along X', 12);
  cylinderBetween(root, [0, 2.7, -1.75], [0, 2.7, 1.75], 0.04, m.frameDark, 'Hose rail across', 12);
  [[2.75, -1.75], [1.4, -1.75], [0, -1.75], [0, 0], [0, 1.75]].forEach(([x, z], i) => {
    cylinder(root, 0.015, 0.15, [x, 2.775, z], m.frameDark, `Hose rail hanger ${i + 1}`, { segments: 8 });
  });
  cylinder(root, 0.05, 0.08, [2.75, 2.7, -1.75], m.frameDark, 'Hose rail end cap', { axis: 'x', segments: 12 });
  // Drops to the shoulder fittings.
  [-1.9, 1.9].forEach((z, i) => {
    const name = z > 0 ? 'Front' : 'Rear';
    const rail = z > 0 ? 1.75 : -1.75;
    const fit = cylinder(root, 0.04, 0.08, [0, 1.8, z], m.chrome, `${name} shoulder fitting`, { segments: 12 });
    hose(root, [[0, 2.7, rail], [0, 2.5, rail], [0, 2.1, z * 0.97], [0, 1.84, z]], 0.02, m.hose, `${name} hose drop`, { segments: 20, radialSegments: 6 });
    return [fit, i];
  });
}

/**
 * ST2 · Paint booth
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── BoothConveyor (line conveyor along z = 0, 2 m wide)
 * ├── BoothRearWall · BoothFrontWall · EndWall* · EndHeader* · BoothRoof · HosePort
 * ├── FrontArmPlatform › FrontArm › FrontSprayGun · RearArmPlatform › RearArm › RearSprayGun
 * └── PaintCabinet · Paint hose bundle · hose rail and drops
 */
export function buildPaintBooth() {
  const m = createMaterials();
  const root = group(null, 'ST2 Paint booth');
  const base = createStationBase({ materials: m, bounds: BOOTH.bounds, walkwayZ: BOOTH.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const { start, end, width } = BOOTH.conveyor;
  const conveyor = createLineConveyor({ materials: m, path: new LinePath([{ kind: 'line', from: [start, 0], to: [end, 0] }]), beltHeight: BOOTH.beltHeight, width, name: 'BoothConveyor' });
  root.add(conveyor.root);

  buildWalls(root, m);
  buildPlatform(root, m, 'FrontArmPlatform', 1.9);
  buildPlatform(root, m, 'RearArmPlatform', -1.9);

  const arms = {};
  Object.entries(BOOTH.arms).forEach(([key, a]) => {
    const robot = createSixAxisArm({ materials: m, position: a.base, heading: a.heading, name: a.id, bodyMaterial: m.machineWhite });
    root.add(robot.root);
    arms[key] = { robot, ...buildGun(robot, m, a.gun) };
    robot.setTool(a.home);
  });
  buildCabinet(root, m);
  buildHoses(root, m);

  const sign = createStationSign(m, { code: BOOTH.code, title: BOOTH.title, color: '#c0392b' });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, BOOTH.bounds.minZ + 0.45);
  root.add(sign.root);

  const describe = (s) => ({
    rows: [['Unit', s.unit], ['Arms', s.arms], ['Coat', s.coat], ['Coats completed', `${s.coatsDone} / ${s.coatTotal}`], ['Bodies painted', s.completed]],
    bar: { fraction: s.coatsDone / s.coatTotal, label: `Coat ${s.coatsDone}/${s.coatTotal}   ·   Speed ${s.speed}×` },
  });
  const controlPanel = createControlPanel({
    materials: m, title: 'ST2 · PAINT BOOTH', describe,
    stateColors: { IDLE: '#f2a516', INFEED: '#4fb3e8', PRIMING: '#2e7d4f', BASE_COATING: '#d93a2f', CLEAR_COATING: '#9ad3f0', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' },
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-3.4, 0, 2.6);
  controlPanel.root.rotation.y = THREE.MathUtils.degToRad(17.2);
  root.add(controlPanel.root);
  const stackLight = createStackLight(m);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(3.8, 0, 2.6);
  root.add(stackLight.root);

  return { root, materials: m, conveyor, arms, controlPanel, stackLight };
}
