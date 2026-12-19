import * as THREE from 'three';
import { addMesh, box, cylinder, cylinderGeometry, group, hose, lathe, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { FILL } from './FillDefinition.js';

/** Kit materials plus this station's own finishes. */
function createFillMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    carrier: standard({ color: 0x3a3d42, metalness: 0.1, roughness: 0.55 }),
    coffeeBrown: standard({ color: 0x4a2c17, metalness: 0, roughness: 0.95 }),
    scaleMark: standard({ color: 0xf4f4f0, metalness: 0, roughness: 0.6 }),
  };
}

/** A pocket carrier (group 'PocketCarrier'), origin at the product origin: its top face is y = 0. */
export function createCarrier(materials) {
  const { size, ringInner, ringOuter, ringHeight } = FILL.carrier;
  const carrier = group(null, 'PocketCarrier');
  roundedBox(carrier, size, [0, -size[1] / 2, 0], materials.carrier, 'Carrier plate', 0.008, 1);
  lathe(carrier, [[ringInner, 0], [ringOuter, 0], [ringOuter, ringHeight], [ringInner, ringHeight], [ringInner, 0]], [0, 0, 0], materials.frameDark, 'Carrier ring', { segments: 24 });
  return carrier;
}

function buildColumn(materials, root) {
  const z = FILL.column.z;
  const column = group(root, 'FillingColumn');
  roundedBox(column, [0.7, 0.03, 0.24], [0, 0.015, z], materials.frameDark, 'Base plate', 0.004, 1);
  [[-0.3, -0.09], [0.3, -0.09], [-0.3, 0.09], [0.3, 0.09]].forEach(([dx, dz], i) => {
    cylinder(column, 0.025, 0.01, [dx, 0.005, z + dz], materials.rubber, `Foot ${i + 1}`, { segments: 12 });
  });
  roundedBox(column, [0.2, 1.32, 0.24], [0, 0.69, z], materials.machineGrey, 'Column body', 0.01, 1);
  roundedBox(column, [0.22, 0.7, 0.24], [0.22, 0.38, z], materials.darkPanel, 'Electrical cabinet', 0.006, 1);
  const lamp = createLampMaterial(0x39c46a);
  setLamp(lamp, true, 1.4);
  addMesh(column, new THREE.SphereGeometry(0.012, 10, 8), lamp, 'Status lamp', [0.22, 0.65, z + 0.132]);
  // Hopper: cone, clear wall, lid.
  cylinder(column, 0.12, 0.15, [0, 1.425, z], materials.stainless, 'Hopper cone', { radiusBottom: 0.03, segments: 28 });
  cylinder(column, 0.12, 0.22, [0, 1.61, z], materials.sightGlass, 'Hopper wall', { segments: 28, openEnded: true });
  cylinder(column, 0.125, 0.03, [0, 1.735, z], materials.stainless, 'Hopper lid', { segments: 28 });
  const fillGeometry = cylinderGeometry(FILL.hopper.radius, FILL.hopper.height, { segments: 24 });
  fillGeometry.translate(0, FILL.hopper.height / 2, 0);
  const coffee = addMesh(column, fillGeometry, materials.coffeeBrown, 'HopperCoffee', [0, FILL.hopper.baseY, z]);
  // Fill-level scale printed on the front of the wall.
  [[0.2, 0.05], [0.5, 0.05], [1.0, 0.07]].forEach(([fraction, width]) => {
    box(column, [width, 0.004, 0.003], [0.0, FILL.hopper.baseY + FILL.hopper.height * fraction - 0.002, z + 0.121], materials.scaleMark, `Scale mark ${Math.round(fraction * 100)}`);
  });
  // Level sensor and its cable down to the cabinet.
  const sensor = roundedBox(column, [0.03, 0.05, 0.03], [0.135, 1.65, z], materials.machineBlue, 'LevelSensor', 0.004, 1);
  const sensorLamp = createLampMaterial(0xffaa33);
  addMesh(sensor, new THREE.SphereGeometry(0.006, 8, 6), sensorLamp, 'Sensor lamp', [0.016, 0.01, 0]);
  hose(column, [[0.15, 1.65, z], [0.19, 1.55, z], [0.2, 1.2, z], [0.22, 0.9, z], [0.22, 0.73, z]], 0.003, materials.hose, 'Level sensor cable', { segments: 16, radialSegments: 5 });
  return { column, hopperCoffee: coffee, sensorLamp };
}

function buildHead(materials, root) {
  const head = group(root, 'FillHead');
  roundedBox(head, [0.12, 0.12, 0.53], [0, 1.35, -0.235], materials.machineGrey, 'Arm housing', 0.008, 1);
  cylinder(head, 0.04, 0.12, [0, 1.47, 0], materials.machineBlue, 'Auger motor', { segments: 20 });
  cylinder(head, 0.046, 0.02, [0, 1.42, 0], materials.plasticBlack, 'Gearbox ring', { segments: 20 });
  cylinder(head, 0.03, 0.17, [0, 1.205, 0], materials.sightGlass, 'Auger housing', { segments: 20, openEnded: true });
  const auger = group(head, 'AugerScrew');
  auger.position.set(0, 1.215, 0);
  cylinder(auger, 0.006, 0.17, [0, 0, 0], materials.chrome, 'Auger shaft', { segments: 8 });
  [-0.05, 0, 0.05].forEach((dy, i) => {
    const flight = cylinder(auger, 0.025, 0.004, [0, dy, 0], materials.chrome, `Auger flight ${i + 1}`, { segments: 16 });
    flight.rotation.set(0.35, (i * Math.PI) / 3, 0);
  });
  const nozzle = addMesh(head, cylinderGeometry(0.03, 0.09, { radiusBottom: 0.015, segments: 20 }), materials.stainless, 'FillNozzle', [0, 1.075, 0]);
  cylinder(head, 0.0165, 0.004, [0, 1.032, 0], materials.plasticBlack, 'Nozzle tip ring', { segments: 16 });
  // Coffee stream: unit-height cylinder, scaled and placed each frame.
  const streamGeometry = cylinderGeometry(0.006, 1, { segments: 8 });
  const stream = addMesh(head, streamGeometry, materials.coffeeBrown, 'Coffee stream', [0, 1.0, 0], { castShadow: false });
  stream.visible = false;
  const grains = [];
  for (let i = 0; i < 5; i += 1) {
    const grain = box(head, [0.004, 0.004, 0.004], [0, 1.0, 0], materials.coffeeBrown, `Coffee grain ${i + 1}`);
    grain.visible = false;
    grains.push(grain);
  }
  return { head, auger, nozzle, stream, grains };
}

function buildLocator(materials, root) {
  const { x, tipExtended, fingerLength, fingerY } = FILL.locator;
  const locator = group(root, 'CarrierLocator');
  box(locator, [0.06, 0.02, 0.12], [x, 0.86, 0.19], materials.aluminium, 'Locator bracket');
  roundedBox(locator, [0.08, 0.08, 0.1], [x, 0.91, 0.2], materials.machineBlue, 'Locator cylinder', 0.006, 1);
  const finger = box(locator, [0.02, 0.02, fingerLength], [x, fingerY, tipExtended + fingerLength / 2], materials.aluminium, 'Locating finger');
  return { locator, finger };
}

/**
 * FillStation
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── FillBelt (line conveyor through the whole station)
 * ├── CarrierLocator (bracket, cylinder, finger)
 * ├── FillingColumn (base, column, cabinet, hopper, level sensor)
 * └── FillHead (arm, motor, auger housing + AugerScrew, FillNozzle, coffee stream)
 */
export function buildFill() {
  const materials = createFillMaterials();
  const root = group(null, `${FILL.code} ${FILL.title}`);
  const base = createStationBase({ materials, bounds: FILL.bounds, walkwayZ: FILL.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const { start, end, height, width } = FILL.belt;
  const path = new LinePath([{ kind: 'line', from: [start, 0], to: [end, 0] }]);
  const belt = createLineConveyor({ materials, path, beltHeight: height, width, name: 'FillBelt' });
  root.add(belt.root);

  const { locator, finger } = buildLocator(materials, root);
  const { hopperCoffee, sensorLamp } = buildColumn(materials, root);
  const head = buildHead(materials, root);

  const sign = createStationSign(materials, { code: FILL.code, title: FILL.title, color: FILL.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, FILL.signZ);
  root.add(sign.root);

  const controlPanel = createControlPanel({
    materials,
    title: `${FILL.code} · ${FILL.title.toUpperCase()}`,
    describe: (s) => ({
      rows: [
        ['Unit', s.unit],
        ['Auger', s.auger],
        ['Coffee dosed', `${s.dose} / ${s.doseTarget} g`],
        ['Hopper level', `${s.hopperLevel} %`],
        ['Capsules filled', s.completed],
        ['Fault stops', s.faults],
      ],
      bar: { fraction: s.dose / s.doseTarget, label: `Dose ${s.dose}/${s.doseTarget} g   ·   Speed ${s.speed}×` },
    }),
    stateColors: { INFEED: '#4fb3e8', FILLING: '#c58a4a', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' },
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...FILL.panel.position);
  controlPanel.root.rotation.y = FILL.panel.yaw;
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...FILL.stackLight);
  root.add(stackLight.root);

  return { root, materials, belt, locator, finger, hopperCoffee, sensorLamp, ...head, controlPanel, stackLight };
}
