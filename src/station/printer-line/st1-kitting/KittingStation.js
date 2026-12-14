import { StationController } from '../../kit/StationController.js';
import { createStationShell } from '../common/PrinterStationShell.js';
import { KITTING_DEFINITION } from './KittingDefinition.js';
import { addKittingEquipment } from './KittingEquipment.js';
import { KittingCycle } from './KittingCycle.js';

const STATE_COLORS = { KITTING: '#e3a52b', REPLENISH: '#5d8de0', INFEED: '#4fb3e8', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' };

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['SCARA robot', status.robot],
      ['Gripper', status.gripper],
      ['Pick light', status.pickLight],
      ['Kitted units', status.completed],
    ],
    bar: { fraction: status.picked / status.total, label: `Kit ${status.picked}/${status.total} parts   ·   Speed ${status.speed}×` },
  };
}

/**
 * KittingStation
 * ├── StationBase, StationSign, MainConveyor (stop, lift & locate), lifts, ControlPanel, StackLight
 * ├── ScaraRobot (J1 › J2 › J3 quill › J4 › Tool › Gripper)
 * ├── KittingTable, SupermarketTray (one copy of every kit part), FrameNest, PickToLight
 * └── FlowRack (bins, pick lights)
 */
export function buildKittingStation(definition = KITTING_DEFINITION) {
  const parts = createStationShell({ code: definition.code, title: definition.title, color: definition.color, minZ: definition.minZ, describe, stateColors: STATE_COLORS });
  parts.equipment = addKittingEquipment(parts, definition);
  return parts;
}

export class KittingStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildKittingStation(),
      createCycle: (parts, onUpdate) => new KittingCycle({ parts, onUpdate }),
    });
  }
}
