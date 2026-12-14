import * as THREE from 'three';
import { box, canvasTexture, cylinder, group, pipeRun, roundedBox } from '../../kit/Geometry.js';
import { createKitMaterials, textLabel } from '../../kit/Materials.js';
import { createStationBase } from '../../kit/StationBase.js';
import { createLiftUnit, createPalletConveyor, createStackLight, createStationSign, createTable } from '../../kit/Equipment.js';
import { createControlPanel } from '../../kit/ControlPanel.js';
import { createCartesianGantry } from '../../kit/Robots.js';
import { ST2 } from './St2Definition.js';
import { addPrinterMaterials, createBaseFrame, createKitPart, PART_BUILDERS } from './St2Printer.js';

const PART_NUMBERS = {
  Motor_Z: 'P1-210', Motor_Y: 'P1-220', Bed: 'P1-400', Upright_L: 'P1-110', Upright_R: 'P1-111', XGantry: 'P1-300',
  LeadScrew: 'P1-230', TopBar: 'P1-120', ElectronicsBox: 'P1-500', PSU: 'P1-510', PrintHead: 'P1-600', Display: 'P1-520', Harness: 'P1-530',
};
// Plan footprints [x, z] of the parts as they lie in the tray.
const FOOTPRINTS = {
  Motor_Z: [0.066, 0.05], Motor_Y: [0.087, 0.042], Bed: [0.2, 0.2], Upright_L: [0.04, 0.404], Upright_R: [0.04, 0.404],
  XGantry: [0.12, 0.423], LeadScrew: [0.012, 0.33], TopBar: [0.04, 0.36],
  ElectronicsBox: [0.162, 0.118], PSU: [0.206, 0.136], PrintHead: [0.059, 0.038], Display: [0.122, 0.03], Harness: [0.06, 0.055],
};

function createFoamTexture() {
  const { tray, parts, kitParts } = ST2;
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#3c4046';
    ctx.fillRect(0, 0, w, h);
    const k = w / tray.size[0];
    [...parts.map((p) => ({ id: p.id, at: p.start })), ...kitParts.map((p) => ({ id: p.id, at: p.at }))].forEach(({ id, at }) => {
      const [fx, fz] = FOOTPRINTS[id];
      const cx = (at[0] - tray.printerX + tray.size[0] / 2) * k;
      const cz = (at[2] + tray.size[2] / 2) * k;
      ctx.fillStyle = '#25282c';
      ctx.fillRect(cx - (fx / 2 + 0.004) * k, cz - (fz / 2 + 0.004) * k, (fx + 0.008) * k, (fz + 0.008) * k);
      ctx.fillStyle = '#9aa0a8';
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(PART_NUMBERS[id], cx, cz + (fz / 2 + 0.014) * k);
    });
  });
}

/** Kit materials plus the printer's finishes and this station's foam texture. */
function createSt2Materials() {
  const materials = addPrinterMaterials(createKitMaterials());
  materials.foam = materials.foam.clone();
  materials.foam.map = createFoamTexture();
  materials.foam.color.set(0xffffff);
  return materials;
}

/** Blue kit tray. Origin: centre of its underside. */
function createKitTray(m) {
  const { size, floor, wall, foam } = ST2.tray;
  const root = group(null, 'KitTray');
  box(root, [size[0], floor - foam, size[2]], [0, (floor - foam) / 2, 0], m.tray, 'Tray floor');
  box(root, [size[0] - 2 * wall, foam, size[2] - 2 * wall], [0, floor - foam / 2, 0], m.foam, 'Foam insert');
  [-1, 1].forEach((s) => {
    roundedBox(root, [size[0], size[1], wall], [0, size[1] / 2, s * (size[2] / 2 - wall / 2)], m.tray, 'Tray wall', 0.002);
    roundedBox(root, [wall, size[1], size[2] - 2 * wall], [s * (size[0] / 2 - wall / 2), size[1] / 2, 0], m.tray, 'Tray wall', 0.002);
  });
  return root;
}

/**
 * A work carrier with its kitted printer: base frame on the build zone, every other part in the
 * tray. WorkCarrier › Printer › BaseFrame / KitTray › parts. Returns { root, printer, tray, parts, disposables }.
 */
export function createWorkUnit(m, serial) {
  const { carrier } = ST2;
  const root = group(null, 'WorkCarrier');
  const [cw, ch, cd] = carrier.size;
  roundedBox(root, [cw, ch - 0.006, cd], [0, 0.003, 0], m.carrier, 'Carrier plate', 0.008);
  [-1, 1].forEach((s) => box(root, [1.1, 0.006, 0.05], [0, -ch / 2 + 0.003, s * 0.24], m.frameDark, 'Wear strip'));
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => cylinder(root, 0.01, 0.006, [sx * 0.55, ch / 2 + 0.003, sz * 0.27], m.chrome, 'Locating bushing', { segments: 14 })));
  const printer = group(root, 'Printer', [carrier.buildX, ch / 2, 0]);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => box(printer, [0.04, 0.003, 0.04], [sx * 0.16, 0.0015, sz * 0.19], m.plasticBlack, 'Frame locator')));
  const base = createBaseFrame(m);
  base.position.set(0, 0.032, 0);
  printer.add(base);
  const tray = createKitTray(m);
  tray.position.set(carrier.trayX, ch / 2, 0);
  root.add(tray);
  const parts = {};
  const place = (object, at, yaw, swing) => {
    object.position.set(at[0] - ST2.tray.printerX, at[1], at[2]);
    object.quaternion.setFromEuler(new THREE.Euler(0, yaw, swing, 'YXZ'));
    tray.add(object);
  };
  ST2.parts.forEach((def) => {
    const object = PART_BUILDERS[def.id](m);
    place(object, def.start, def.yaw, def.swing);
    parts[def.id] = object;
  });
  ST2.kitParts.forEach((def) => {
    const object = createKitPart(m, def);
    object.rotation.y = 0;
    place(object, def.at, def.yaw, 0);
    parts[def.id] = object;
  });
  // RFID tag and serial plate on the front edge.
  const plateMaterial = new THREE.MeshStandardMaterial({ map: textLabel({ width: 256, height: 64, lines: [{ text: serial, size: 36 }], background: '#f2f2f2' }) });
  roundedBox(root, [0.16, 0.022, 0.004], [0.3, 0, cd / 2 + 0.002], plateMaterial, 'Serial plate', 0.001);
  box(root, [0.05, 0.02, 0.003], [0.45, 0, cd / 2 + 0.0015], m.machineBlue, 'RFID tag');
  return { root, printer, tray, parts, disposables: [plateMaterial] };
}

/** Screw presenter: table with three vibratory feeder bowls and hoses rising to the gantry. */
function createScrewPresenter(m) {
  const { position, table: size, bowlX, bowlY, sizes } = ST2.presenter;
  const root = group(null, 'ScrewPresenter');
  root.position.set(...position);
  const table = createTable(m, { length: size[0], width: size[1], height: size[2], name: 'PresenterTable' });
  root.add(table.root);
  sizes.forEach((screwSize, i) => {
    const x = bowlX[i];
    const bowl = group(root, `Feeder bowl ${screwSize}`, [x, 0, 0]);
    box(bowl, [0.16, 0.05, 0.14], [0, table.topY + 0.025, 0], m.machineGrey, 'Feeder drive');
    cylinder(bowl, 0.13, 0.1, [0, bowlY, 0], m.stainless, 'Bowl', { radiusBottom: 0.09, segments: 28 });
    cylinder(bowl, 0.11, 0.002, [0, bowlY + 0.0515, 0], m.frameDark, 'Bowl floor', { segments: 24 });
    roundedBox(bowl, [0.03, 0.02, 0.08], [0, bowlY + 0.045, -0.15], m.stainless, 'Escapement chute', 0.003);
    roundedBox(bowl, [0.07, 0.035, 0.004], [0, bowlY, 0.108], new THREE.MeshStandardMaterial({ map: textLabel({ width: 128, height: 64, lines: [{ text: screwSize, size: 44 }] }) }), `Size label ${screwSize}`, 0.001);
    const hx = 1.0 + i * 0.04 - (position[0] + x);
    pipeRun(bowl, [[0, bowlY + 0.055, -0.15], [0, 1.3, -0.15], [hx * 0.5, 1.45, 0.2], [hx, 1.5, 0.55]], 0.006, m.hose, `Feed hose ${screwSize}`);
  });
  return root;
}

/** Flexible feed tube from the hose ends to the screwdriver's feed tube; re-shaped every frame as the wrist moves. */
function createFeedTube(root, gantry, material) {
  const SEGMENTS = 24;
  const holder = group(root, 'Screw feed line');
  const links = Array.from({ length: SEGMENTS }, (_, i) => {
    const link = cylinder(holder, 0.008, 1, [0, 0, 0], material, `Feed line segment ${i + 1}`, { segments: 8 });
    return link;
  });
  const anchor = new THREE.Vector3(1.04, 1.5, -0.5);
  const tubeTop = gantry.root.getObjectByName('Screw feed tube');
  const p0 = anchor.clone();
  const p1 = anchor.clone().add(new THREE.Vector3(0, 1.1, 0));
  const p2 = new THREE.Vector3();
  const p3 = new THREE.Vector3();
  const points = Array.from({ length: SEGMENTS + 1 }, () => new THREE.Vector3());
  const dir = new THREE.Vector3();
  const update = () => {
    root.updateMatrixWorld(true);
    p3.set(0, 0.11, 0);
    tubeTop.localToWorld(p3);
    root.worldToLocal(p3);
    p2.copy(p3).add(new THREE.Vector3(0, 0.45, 0));
    for (let i = 0; i <= SEGMENTS; i += 1) {
      const t = i / SEGMENTS;
      const u = 1 - t;
      points[i].set(0, 0, 0)
        .addScaledVector(p0, u * u * u).addScaledVector(p1, 3 * u * u * t)
        .addScaledVector(p2, 3 * u * t * t).addScaledVector(p3, t * t * t);
    }
    links.forEach((link, i) => {
      dir.subVectors(points[i + 1], points[i]);
      link.position.addVectors(points[i], points[i + 1]).multiplyScalar(0.5);
      link.scale.set(1, dir.length(), 1);
      link.quaternion.setFromUnitVectors(UP_AXIS, dir.normalize());
    });
  };
  update();
  return { root: holder, update };
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Gantry', status.robot],
      ['Gripper', status.gripper],
      ['Screws driven', `${status.screws} / ${status.screwTotal}`],
      ['Frames built', status.completed],
    ],
    bar: { fraction: status.installed / status.total, label: `Frame ${status.installed}/${status.total} parts   ·   Speed ${status.speed}×` },
  };
}

/**
 * ST2
 * ├── StationBase (slab, markings, rear fence) · StationSign · ControlPanel · StackLight
 * ├── MainConveyor · InputLift · OutputLift
 * ├── AssemblyGantry (posts › rails › bridge › carriage › ram › wrist › Gripper + Screwdriver)
 * ├── ScrewPresenter (PresenterTable, three feeder bowls with hoses)
 * └── WorkCarrier (made per unit by the cycle) › Printer / KitTray › parts
 */
export function buildSt2(definition = ST2) {
  const materials = createSt2Materials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ }).root;
  base.name = 'StationBase';
  root.add(base);

  const c = definition.conveyor;
  const conveyor = createPalletConveyor({ materials, name: 'MainConveyor', start: c.start, end: c.end, beltHeight: c.beltHeight, strandZ: c.strandZ, strandWidth: c.strandWidth, carrierLength: c.carrierLength, stopX: c.stopX });
  root.add(conveyor.root);
  [['InputLift', -1.6], ['OutputLift', 1.6]].forEach(([name, x]) => {
    const lift = createLiftUnit(materials, { beltHeight: c.beltHeight, strandZ: c.strandZ });
    lift.name = name;
    lift.position.x = x;
    root.add(lift);
  });

  const g = definition.gantry;
  const gantry = createCartesianGantry({ materials, x: g.x, z: g.z, beamY: g.beamY, maxGap: g.maxGap, screwdriver: true, name: 'AssemblyGantry' });
  root.add(gantry.root);
  gantry.setTool(g.home);

  const presenter = createScrewPresenter(materials);
  root.add(presenter);
  const feedTube = createFeedTube(root, gantry, materials.hose);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, definition.sign.z);
  root.add(sign.root);
  const controlPanel = createControlPanel({
    materials,
    title: `${definition.code} · ${definition.title.toUpperCase()}`,
    describe,
    stateColors: { IDLE: '#f2a516', INFEED: '#4fb3e8', FRAME_ASSEMBLY: '#e3a52b', FASTENING: '#5d8de0', ADJUSTING: '#d6e4ec', OUTPUT: '#39c46a' },
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...definition.controlPanel.position);
  controlPanel.root.rotation.y = definition.controlPanel.yaw;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...definition.stackLight.position);
  root.add(stackLight.root);

  return { root, materials, conveyor, gantry, presenter, feedTube, controlPanel, stackLight };
}
