import { StationController } from '../../kit/StationController.js';
import { createStationShell } from '../common/PrinterStationShell.js';
import { INSPECTION_DEFINITION } from './InspectionDefinition.js';
import { addInspectionEquipment } from './InspectionEquipment.js';
import { InspectionCycle } from './InspectionCycle.js';

const STATE_COLORS = { INSPECTING: '#5d8de0', LABELLING: '#e3a52b', REJECT: '#c8231d', INFEED: '#4fb3e8', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' };

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Vision', status.scan],
      ['Bed flatness', status.flatness],
      ['Verdict', status.verdict ?? '—'],
      ['Passed / rejected', `${status.passed} / ${status.rejected}`],
    ],
    bar: { fraction: status.checked / status.total, label: `Features ${status.checked}/${status.total}   ·   Speed ${status.speed}×` },
  };
}

/**
 * InspectionStation
 * ├── station shell (base, sign, conveyor, lifts, HMI, stack light)
 * ├── VisionScanner (rails, ScanArch: cameras, light bars, laser sheet)
 * ├── Labeller (TampRam)
 * ├── RejectLane (CrossTransfer, RejectConveyor, bay marking) + RejectSign
 * └── VisionMonitor
 */
export function buildInspectionStation(definition = INSPECTION_DEFINITION) {
  const parts = createStationShell({ code: definition.code, title: definition.title, color: definition.color, minZ: definition.minZ, describe, stateColors: STATE_COLORS });
  parts.equipment = addInspectionEquipment(parts, definition);
  parts.update = (delta, cycle) => {
    const { status } = cycle;
    parts.equipment.monitor.update({
      unit: status.unit,
      step: status.step,
      checked: status.checked,
      total: status.total,
      failedFeature: status.failedFeature,
      flatness: status.flatness,
      verdict: status.verdict,
    });
  };
  return parts;
}

export class InspectionStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildInspectionStation(),
      createCycle: (parts, onUpdate) => new InspectionCycle({ parts, onUpdate }),
    });
  }
}
