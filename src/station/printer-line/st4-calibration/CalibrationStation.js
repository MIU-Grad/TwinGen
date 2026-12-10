import { StationController } from '../../kit/StationController.js';
import { createStationShell } from '../common/PrinterStationShell.js';
import { CALIBRATION_DEFINITION } from './CalibrationDefinition.js';
import { addCalibrationEquipment } from './CalibrationEquipment.js';
import { CalibrationCycle } from './CalibrationCycle.js';

const STATE_COLORS = { TESTING: '#5d8de0', CALIBRATING: '#e3a52b', TEST_PRINT: '#c98d16', INFEED: '#4fb3e8', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' };

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Test', status.test],
      ['Hotend / bed', `${Math.round(status.hotend)} / ${Math.round(status.bed)} °C`],
      ['Bed flatness', status.flatness],
      ['Units tested', status.completed],
    ],
    bar: { fraction: status.print, label: `Test print ${Math.round(status.print * 100)} %   ·   Speed ${status.speed}×` },
  };
}

/**
 * CalibrationStation
 * ├── station shell (base, sign, conveyor, lifts, HMI, stack light)
 * ├── TestEnclosure (posts, acrylic panels, Shutter ×2, extraction hood)
 * ├── DockingUnit (Plug)
 * ├── TestMonitor (temperatures, live bed-mesh heat map)
 * └── TestRack
 */
export function buildCalibrationStation(definition = CALIBRATION_DEFINITION) {
  const parts = createStationShell({ code: definition.code, title: definition.title, color: definition.color, minZ: definition.minZ, describe, stateColors: STATE_COLORS });
  parts.equipment = addCalibrationEquipment(parts, definition);
  parts.update = (delta, cycle) => {
    const { status } = cycle;
    parts.equipment.monitor.update({
      unit: status.unit,
      step: status.step,
      hotend: status.hotend,
      bed: status.bed,
      mesh: status.mesh,
      flatness: status.flatness,
      dimError: status.dimError,
      print: status.print,
    });
  };
  return parts;
}

export class CalibrationStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildCalibrationStation(),
      createCycle: (parts, onUpdate) => new CalibrationCycle({ parts, onUpdate }),
    });
  }
}
