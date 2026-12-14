import { group } from '../../kit/Geometry.js';
import { createStationBase } from '../../kit/StationBase.js';
import { createControlPanel } from '../../kit/ControlPanel.js';
import { createLiftUnit, createPalletConveyor, createStackLight, createStationSign } from '../../kit/Equipment.js';
import { createPrinterLineMaterials } from './PrinterMaterials.js';
import { createProductFactory } from './PrinterModel.js';
import { PALLET_CONVEYOR, PRINTER_LINE } from './PrinterLineDefinition.js';

/**
 * Common shell of a printer-line station: floor slab with markings and rear guard fence,
 * station sign, twin-strand pallet conveyor with stop / lift-and-locate at the work position
 * and return-line lifts at both ends, HMI pedestal and stack light.
 *
 * Returns the station `parts` object that each station adds its own equipment to. The station
 * controller is the kit's StationController.
 */
export function createStationShell({ code, title, color, minZ, maxZ = 1.6, describe, stateColors = {}, panelX = -1.55 }) {
  const materials = createPrinterLineMaterials();
  const root = group(null, `${code} ${title}`);
  const { conveyor: conveyorDef, ports, slabHalfLength } = PRINTER_LINE;

  const base = createStationBase({ materials, bounds: { minX: -slabHalfLength, maxX: slabHalfLength, minZ, maxZ }, walkwayZ: 1.05 });
  root.add(base.root);

  const conveyor = createPalletConveyor({ materials, ...PALLET_CONVEYOR, name: 'MainConveyor', start: conveyorDef.start, end: conveyorDef.end, stopX: ports.work });
  root.add(conveyor.root);

  // Return-line lifts. A line only shows the first station's input and the last station's output.
  const lifts = { input: createLiftUnit(materials, PALLET_CONVEYOR), output: createLiftUnit(materials, PALLET_CONVEYOR) };
  lifts.input.name = 'InputLift';
  lifts.output.name = 'OutputLift';
  lifts.input.position.x = ports.input;
  lifts.output.position.x = ports.output;
  root.add(lifts.input, lifts.output);

  const sign = createStationSign(materials, { code, title, color });
  sign.root.position.set(0, 0, minZ + 0.45);
  root.add(sign.root);

  const controlPanel = createControlPanel({ materials, title: `${code} · ${title.toUpperCase()}`, describe, stateColors });
  controlPanel.root.position.set(panelX, 0, 0.95);
  controlPanel.root.rotation.y = 0.3;
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.position.set(1.95, 0, -0.55);
  root.add(stackLight.root);

  return {
    root,
    materials,
    conveyor,
    lifts,
    controlPanel,
    stackLight,
    createProduct: createProductFactory(materials),
  };
}
