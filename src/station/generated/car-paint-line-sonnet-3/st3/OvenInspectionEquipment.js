import * as THREE from 'three';
import { addMesh, box, canvasTexture, cylinder, group, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createPalletConveyor, createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createCartesianGantry } from '../../../kit/Robots.js';
import { OVEN, OVEN_STATES } from './OvenInspectionDefinition.js';

function createOvenMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    ovenWall: standard({ color: 0xc9ccd0, metalness: 0.3, roughness: 0.55 }),
    ovenSill: standard({ color: 0x3a3e44, metalness: 0.4, roughness: 0.6 }),
    ovenInside: standard({ color: 0x55585c, metalness: 0.3, roughness: 0.7 }),
    element: createLampMaterial(0xff6a1a),
    cameraHousing: standard({ color: 0x3b3f45, metalness: 0.3, roughness: 0.5 }),
    lightSheet: new THREE.MeshBasicMaterial({ color: 0x3fa0ff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }),
    lampGreen: createLampMaterial(0x2fd05a),
    lampRed: createLampMaterial(0xe0302a),
  };
}

/** The oven tunnel (origin: the tunnel's centre on the floor). */
function createOven(materials) {
  const oven = group(null, 'OvenTunnel', [OVEN.oven.x, 0, 0]);
  const L = 5.6;
  [-1, 1].forEach((s) => roundedBox(oven, [L, 0.2, 0.15], [0, 0.1, s * 1.375], materials.ovenSill, 'Oven sill', 0.01, 1));
  roundedBox(oven, [L, 2.75, 0.15], [0, 0.2 + 1.375, -1.375], materials.ovenWall, 'Oven rear wall', 0.01, 1);
  roundedBox(oven, [L, 1.1, 0.15], [0, 0.2 + 0.55, 1.375], materials.ovenWall, 'Oven front lower panel', 0.01, 1);
  box(oven, [L, 1.2, 0.04], [0, 1.9, 1.375], materials.sightGlass, 'Oven sight glass');
  roundedBox(oven, [L, 0.45, 0.15], [0, 2.5 + 0.225, 1.375], materials.ovenWall, 'Oven front upper panel', 0.01, 1);
  // Frames around the glass band.
  box(oven, [L, 0.03, 0.17], [0, 1.3, 1.375], materials.frameDark, 'Glass frame bottom');
  box(oven, [L, 0.03, 0.17], [0, 2.5, 1.375], materials.frameDark, 'Glass frame top');
  [-2.8, -1.4, 0, 1.4, 2.8].forEach((x) => box(oven, [0.06, 1.2, 0.17], [x, 1.9, 1.375], materials.frameDark, 'Glass mullion'));
  roundedBox(oven, [L, 0.15, 2.9], [0, 3.025, 0], materials.ovenWall, 'Oven roof', 0.01, 1);
  // Inner lining so the interior reads as a heated chamber.
  box(oven, [L - 0.02, 2.7, 0.01], [0, 0.2 + 1.35, -1.295], materials.ovenInside, 'Oven rear lining');
  // Heating elements.
  [-1, 1].forEach((s) => [1.4, 1.9, 2.4].forEach((y) => box(oven, [5.2, 0.06, 0.06], [0, y, s * 1.25], materials.element, 'Side heating element')));
  [-0.6, 0, 0.6].forEach((z) => box(oven, [5.2, 0.06, 0.06], [0, 2.75, z], materials.element, 'Roof heating element'));
  // Element hangers (support brackets at both ends).
  [-2.55, 2.55].forEach((x) => {
    [-1, 1].forEach((s) => box(oven, [0.04, 1.1, 0.04], [x, 1.9, s * 1.28], materials.ovenSill, 'Element bracket'));
    box(oven, [0.04, 0.04, 1.4], [x, 2.78, 0], materials.ovenSill, 'Element roof bracket');
  });
  // Roof gear.
  roundedBox(oven, [0.8, 0.5, 0.6], [1.5, 3.35, -0.6], materials.frameDark, 'Oven control box', 0.01, 1);
  box(oven, [0.5, 0.03, 0.02], [1.5, 3.4, -0.29], materials.safetyYellow, 'Control box label');
  const stack = cylinder(oven, 0.18, 0.6, [-1.5, 3.4, 0.6], materials.brushed, 'Exhaust stack', { segments: 24 });
  cylinder(oven, 0.21, 0.04, [-1.5, 3.12, 0.6], materials.frameDark, 'Exhaust stack flange', { segments: 24 });
  stack.castShadow = true;
  // Temperature display on the front upper panel.
  const texture = canvasTexture(256, 128, (c, w, h) => {
    c.fillStyle = '#0b0f0c'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#39ff6a'; c.font = 'bold 80px monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(`${OVEN.oven.temperature}°C`, w / 2, h / 2 + 4);
  });
  const screen = new THREE.MeshStandardMaterial({ map: texture, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.6, roughness: 0.4 });
  addMesh(oven, new THREE.BoxGeometry(0.3, 0.15, 0.04), [materials.darkPanel, materials.darkPanel, materials.darkPanel, materials.darkPanel, screen, materials.darkPanel], 'Temperature display', [-2.0, 2.725, 1.47]);
  return oven;
}

/** The camera on the gantry's tool, plus its light sheet. */
function addCamera(tool, materials) {
  const gripper = tool.getObjectByName('Gripper');
  if (gripper) gripper.visible = false;
  const camera = group(tool, 'Camera');
  roundedBox(camera, [0.16, 0.12, 0.12], [0.15, 0, 0], materials.cameraHousing, 'Camera housing', 0.008, 1);
  cylinder(camera, 0.035, 0.04, [0.15, -0.08, 0], materials.lens, 'Camera lens', { segments: 16 });
  cylinder(camera, 0.045, 0.012, [0.15, 0.066, 0], materials.frameDark, 'Camera mount', { segments: 12 });
  box(camera, [0.04, 0.12, 0.04], [0.07, 0.06, 0], materials.frameDark, 'Camera bracket');
  const sheet = addMesh(camera, new THREE.BoxGeometry(0.03, 0.4, 1.0), materials.lightSheet, 'Light sheet', [0.15, -0.3, 0], { castShadow: false, receiveShadow: false });
  sheet.visible = false;
  return { camera, sheet };
}

function createResultLight(materials) {
  const root = group(null, 'ResultLight', OVEN.resultLight.position);
  cylinder(root, 0.04, 1.9, [0, 0.95, 0], materials.brushed, 'Light pole', { segments: 14 });
  roundedBox(root, [0.3, 0.02, 0.3], [0, 0.01, 0], materials.frameDark, 'Light base plate', 0.004, 1);
  roundedBox(root, [0.7, 0.4, 0.3], [0, 2.1, 0], materials.plasticBlack, 'Light housing', 0.012, 2);
  cylinder(root, 0.12, 0.04, [-0.18, 2.1, 0.15], materials.lampGreen, 'Green lens', { axis: 'z', segments: 24 });
  cylinder(root, 0.12, 0.04, [0.18, 2.1, 0.15], materials.lampRed, 'Red lens', { axis: 'z', segments: 24 });
  return root;
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Oven', `${status.ovenTemp} °C`],
      ['Gantry', status.gantry],
      ['Result', status.result],
      ['Pass / fail', `${status.passed} / ${status.failed}`],
      ['Bodies done', status.completed],
    ],
    bar: { fraction: status.scanPasses / status.scanTotal, label: `Scan ${status.scanPasses}/${status.scanTotal} passes · Speed ${status.speed}×` },
  };
}

/**
 * OvenInspectionStation
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── MainConveyor (skid conveyor, stop pin and locator at x = 0)
 * ├── OvenTunnel (walls, glass band, roof, 9 heating elements, control box, stack, display)
 * ├── CameraGantry › Tool › Camera (housing, lens, light sheet)
 * └── ResultLight (pole, housing, green and red lens)
 */
export function buildOvenInspection() {
  const materials = createOvenMaterials();
  const root = group(null, `${OVEN.code} ${OVEN.title}`);
  const base = createStationBase({ materials, bounds: OVEN.bounds, walkwayZ: OVEN.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const conveyor = createPalletConveyor({ materials, name: 'MainConveyor', start: OVEN.conveyor.start, end: OVEN.conveyor.end, beltHeight: OVEN.beltHeight, strandZ: OVEN.conveyor.strandZ, strandWidth: OVEN.conveyor.strandWidth, carrierLength: OVEN.conveyor.carrierLength, stopX: OVEN.conveyor.stopX, returnLine: false });
  root.add(conveyor.root);

  root.add(createOven(materials));

  let cameraParts = null;
  const g = OVEN.gantry;
  const gantry = createCartesianGantry({ materials, x: g.x, z: g.z, beamY: g.beamY, minToolY: g.minToolY, maxGap: g.maxGap, name: 'CameraGantry', extras: (tool) => { cameraParts = addCamera(tool, materials); } });
  gantry.setTool(g.home);
  root.add(gantry.root);

  const resultLight = createResultLight(materials);
  root.add(resultLight);

  const sign = createStationSign(materials, { code: OVEN.code, title: OVEN.title, color: OVEN.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(-5.55, 0, -2.05);
  root.add(sign.root);

  const controlPanel = createControlPanel({ materials, title: 'ST3 · OVEN & INSPECTION', describe, stateColors: { INFEED: '#4fb3e8', CURING: '#e8742a', SCANNING: '#5d8de0', RESULT: '#d6e4ec', OUTPUT: '#39c46a', WAITING: '#f2a516', IDLE: '#f2a516' } });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-1.6, 0, 1.75);
  controlPanel.root.rotation.y = THREE.MathUtils.degToRad(17.2);
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(1.5, 0, -1.7);
  root.add(stackLight.root);

  return { root, materials, conveyor, gantry, camera: cameraParts.camera, sheet: cameraParts.sheet, resultLight, controlPanel, stackLight, OVEN_STATES };
}
