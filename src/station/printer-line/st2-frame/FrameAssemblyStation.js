import { StationController } from '../../kit/StationController.js';
import { createStationShell } from '../common/PrinterStationShell.js';
import { FRAME_DEFINITION } from './FrameAssemblyDefinition.js';
import { addFrameEquipment } from './FrameAssemblyEquipment.js';
import { FrameAssemblyCycle } from './FrameAssemblyCycle.js';

const STATE_COLORS = { FRAME_ASSEMBLY: '#e3a52b', FASTENING: '#5d8de0', INFEED: '#4fb3e8', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' };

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
 * FrameAssemblyStation
 * ├── station shell (base, sign, conveyor, lifts, HMI, stack light)
 * ├── AssemblyGantry (XAxis › ZAxis › YAxis › Wrist › Tool › Gripper)
 * ├── (gantry tool: gripper + automatic screwdriver)
 * └── ScrewPresenter (feeder bowls, feed hoses)
 */
export function buildFrameStation(definition = FRAME_DEFINITION) {
  const parts = createStationShell({ code: definition.code, title: definition.title, color: definition.color, minZ: definition.minZ, describe, stateColors: STATE_COLORS });
  parts.equipment = addFrameEquipment(parts, definition);
  return parts;
}

export class FrameAssemblyStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildFrameStation(),
      createCycle: (parts, onUpdate) => new FrameAssemblyCycle({ parts, onUpdate }),
    });
  }
}
