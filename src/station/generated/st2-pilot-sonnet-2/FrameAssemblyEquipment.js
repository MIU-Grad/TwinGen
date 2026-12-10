// src/station/generated/st2-pilot-sonnet-2/FrameAssemblyEquipment.js
import { cylinder, group, pipeRun, roundedBox } from '../../kit/Geometry.js';
import { createKitMaterials } from '../../kit/Materials.js';
import { createStationBase } from '../../kit/StationBase.js';
import { createLiftUnit, createPalletConveyor, createStackLight, createStationSign, createTable } from '../../kit/Equipment.js';
import { createControlPanel } from '../../kit/ControlPanel.js';
import { createCartesianGantry } from '../../kit/Robots.js';
import { FRAME_ASSEMBLY as D, STATE_COLORS } from './FrameAssemblyDefinition.js';
import { createPrinterMaterials } from './PrinterProduct.js';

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

/** Screw presenter: a bench with three vibratory feeder bowls (M3, M4, M5) and a hose each towards the gantry. */
function createScrewPresenter(materials) {
  const root = group(null, 'ScrewPresenter');
  const [length, width, height] = D.presenter.table;
  const table = createTable(materials, { length, width, height, name: 'PresenterTable' });
  root.add(table.root);
  ['M3', 'M4', 'M5'].forEach((size, index) => {
    const x = (index - 1) * D.presenter.bowlSpacing;
    const bowl = group(root, `Feeder bowl ${size}`, [x, 0, 0]);
    const y = D.presenter.bowlY;
    cylinder(bowl, 0.1, 0.05, [0, table.topY + 0.025, 0], materials.machineGrey, 'Feeder drive', { segments: 24 });
    cylinder(bowl, 0.13, 0.1, [0, y, 0], materials.stainless, 'Bowl shell', { radiusBottom: 0.09, segments: 28 });
    cylinder(bowl, 0.1, 0.004, [0, y + 0.047, 0], materials.brushed, 'Bowl floor', { radiusBottom: 0.1, segments: 24 });
    roundedBox(bowl, [0.05, 0.03, 0.03], [0.15, y + 0.01, 0], materials.stainless, 'Escapement chute', 0.004);
    pipeRun(bowl, [[0.17, y + 0.02, 0], [0.17, 1.5, 0], [0.05, 1.95, 0.1], [-0.3 + (1 - index) * 0.1, 2.0, 0.3]], 0.006, materials.hose, 'Feed hose');
  });
  root.position.set(...D.presenter.position);
  return root;
}

/**
 * ST2 Frame Assembly
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── MainConveyor (+ InputLift, OutputLift) · carriers are made by the cycle
 * ├── AssemblyGantry (Gripper, Screwdriver)
 * └── ScrewPresenter (PresenterTable, Feeder bowl M3/M4/M5)
 */
export function buildFrameAssembly(definition = D) {
  const materials = createPrinterMaterials(createKitMaterials());
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const c = definition.conveyor;
  const conveyor = createPalletConveyor({ materials, name: 'MainConveyor', start: c.start, end: c.end, beltHeight: c.beltHeight, strandZ: c.strandZ, strandWidth: c.strandWidth, carrierLength: c.carrierLength, stopX: c.stopX });
  root.add(conveyor.root);
  const lifts = [['InputLift', definition.lifts.inputX], ['OutputLift', definition.lifts.outputX]].map(([name, x]) => {
    const lift = createLiftUnit(materials, { beltHeight: c.beltHeight, strandZ: c.strandZ });
    lift.name = name;
    lift.position.x = x;
    root.add(lift);
    return lift;
  });

  const g = definition.gantry;
  const gantry = createCartesianGantry({ materials, x: g.x, z: g.z, beamY: g.beamY, maxGap: g.maxGap, screwdriver: true, name: 'AssemblyGantry' });
  root.add(gantry.root);

  const presenter = createScrewPresenter(materials);
  root.add(presenter);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, definition.signZ);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...definition.panel.position);
  controlPanel.root.rotation.y = definition.panel.yaw;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...definition.stackLight.position);
  root.add(stackLight.root);

  return { root, materials, conveyor, lifts, gantry, controlPanel, stackLight, presenter };
}
