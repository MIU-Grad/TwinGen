// src/station/generated/st2-pilot-opus/FrameAssemblyEquipment.js
import * as THREE from 'three';
import { box, cylinder, cylinderGeometry, group, addMesh, pipeRun, roundedBox } from '../../kit/Geometry.js';
import { createKitMaterials, textLabel } from '../../kit/Materials.js';
import { createStationBase } from '../../kit/StationBase.js';
import { createLiftUnit, createPalletConveyor, createStackLight, createStationSign, createTable } from '../../kit/Equipment.js';
import { createControlPanel } from '../../kit/ControlPanel.js';
import { createCartesianGantry } from '../../kit/Robots.js';
import { foamTexture } from './Printer.js';
import { FRAME_ASSEMBLY, FRAME_STATE_COLORS } from './FrameAssemblyDefinition.js';

/** Kit materials plus this station's own finishes (carrier, tray, printer parts). */
function createFrameAssemblyMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  const kit = createKitMaterials();
  return {
    ...kit,
    carrier: standard({ color: 0x8a9098, metalness: 0.3, roughness: 0.5 }),
    tray: standard({ color: 0x2f6fb0, metalness: 0.05, roughness: 0.6 }),
    foam: standard({ map: foamTexture(), roughness: 0.95 }),
    foamPlain: standard({ color: 0x2b2f36, roughness: 0.95 }),
    extrusion: standard({ color: 0xc4c9cf, metalness: 0.7, roughness: 0.35 }),
    bracket: standard({ color: 0x2a2d32, metalness: 0.5, roughness: 0.45 }),
    buildSheet: standard({ color: 0x1d1f22, metalness: 0.2, roughness: 0.7 }),
    spring: standard({ color: 0xd9b23c, metalness: 0.6, roughness: 0.35 }),
    knob: standard({ color: 0xe0782a, metalness: 0.05, roughness: 0.5 }),
    brass: standard({ color: 0xc9a440, metalness: 0.8, roughness: 0.3 }),
    screwHead: standard({ color: 0x1a1a1c, metalness: 0.7, roughness: 0.35 }),
    screen: standard({ color: 0x2c5d8f, emissive: 0x10253a, roughness: 0.3 }),
  };
}

/**
 * Screw presenter: a kit table with three vibratory feeder bowls (M3, M4, M5) on grey drives,
 * each with an escapement chute and a feed hose rising towards the gantry. Origin on the floor
 * at the table's centre.
 */
function createScrewPresenter(materials) {
  const { presenter } = FRAME_ASSEMBLY;
  const root = group(null, 'ScrewPresenter');
  const table = createTable(materials, { ...presenter.table, top: materials.brushed, name: 'Presenter bench' });
  root.add(table.root);
  const { top, bottom, height, driveHeight } = presenter.bowl;
  const bowlMaterial = materials.stainless.clone();
  bowlMaterial.side = THREE.DoubleSide;
  const bowlGeometry = cylinderGeometry(top, height, { radiusBottom: bottom, segments: 24, openEnded: true });
  presenter.sizes.forEach((size, i) => {
    const x = (i - 1) * presenter.bowlPitch;
    const feeder = group(root, `Feeder ${size}`, [x, table.topY, 0]);
    cylinder(feeder, bottom + 0.01, driveHeight, [0, driveHeight / 2, 0], materials.machineGrey, 'Feeder drive', { segments: 20 });
    roundedBox(feeder, [0.07, 0.02, 0.004], [0, driveHeight / 2, bottom + 0.012], new THREE.MeshStandardMaterial({ map: textLabel({ width: 256, height: 96, lines: [{ text: size, size: 64, y: 0.5 }] }) }), `Size label ${size}`, 0.001);
    addMesh(feeder, bowlGeometry, bowlMaterial, `Feeder bowl ${size}`, [0, driveHeight + height / 2, 0]);
    cylinder(feeder, bottom, 0.004, [0, driveHeight + 0.002, 0], materials.stainless, 'Bowl floor', { segments: 20 });
    cylinder(feeder, top + 0.004, 0.008, [0, driveHeight + height, 0], materials.brushed, 'Bowl rim', { segments: 24, openEnded: true });
    // Escapement chute out of the front-left of the rim, then the hose up towards the gantry.
    const chuteEnd = [0.09, driveHeight + height - 0.02, 0.15];
    roundedBox(feeder, [0.03, 0.012, 0.07], [0.09, driveHeight + height - 0.006, 0.11], materials.stainless, 'Escapement chute', 0.003);
    roundedBox(feeder, [0.04, 0.04, 0.03], [chuteEnd[0], chuteEnd[1] - 0.01, chuteEnd[2]], materials.machineBlue, 'Escapement', 0.004);
    const hoseX = 0.09;
    pipeRun(feeder, [
      [hoseX, chuteEnd[1] + 0.01, chuteEnd[2]],
      [hoseX, chuteEnd[1] + 0.45, chuteEnd[2] + 0.04],
      [hoseX - 0.15 - i * 0.05, chuteEnd[1] + 0.95, chuteEnd[2] + 0.12],
    ], 0.006, materials.airLine, `Feed hose ${size}`);
  });
  box(root, [0.12, 0.08, 0.1], [-0.45, table.topY + 0.04, -0.08], materials.darkPanel, 'Feeder controller');
  return root;
}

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
 * ST2 Frame Assembly
 * ├── StationBase (slab, markings, rear fence) · StationSign · ControlPanel · StackLight
 * ├── MainConveyor (twin-strand pallet conveyor, stop + lift-and-locate at x = 0) · InputLift · OutputLift
 * ├── AssemblyGantry (XAxis › ZAxis › YAxis › Wrist › Tool › Gripper + Screwdriver)
 * ├── ScrewPresenter (bench › Feeder M3/M4/M5 › drive, bowl, chute, feed hose)
 * └── WorkCarrier › Printer (made by the cycle, see Printer.js)
 */
export function buildFrameAssembly(definition = FRAME_ASSEMBLY) {
  const materials = createFrameAssemblyMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const { start, end, beltHeight, strandZ, strandWidth, carrierLength, stopX } = definition.conveyor;
  const conveyor = createPalletConveyor({ materials, name: 'MainConveyor', start, end, beltHeight, strandZ, strandWidth, carrierLength, stopX });
  root.add(conveyor.root);
  [['InputLift', definition.lifts.inX], ['OutputLift', definition.lifts.outX]].forEach(([name, x]) => {
    const lift = createLiftUnit(materials, { beltHeight, strandZ });
    lift.name = name;
    lift.position.x = x;
    root.add(lift);
  });

  const g = definition.gantry;
  const gantry = createCartesianGantry({ materials, name: 'AssemblyGantry', x: g.x, z: g.z, beamY: g.beamY, maxGap: g.maxGap, screwdriver: true });
  root.add(gantry.root);

  const presenter = createScrewPresenter(materials);
  presenter.position.set(definition.presenter.tableAt[0], 0, definition.presenter.tableAt[1]);
  root.add(presenter);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.position.set(0, 0, definition.bounds.minZ + 0.45);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: FRAME_STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(definition.controlPanel.at[0], 0, definition.controlPanel.at[1]);
  controlPanel.root.rotation.y = definition.controlPanel.yaw;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(definition.stackLight.at[0], 0, definition.stackLight.at[1]);
  root.add(stackLight.root);

  return { root, materials, conveyor, gantry, controlPanel, stackLight };
}
