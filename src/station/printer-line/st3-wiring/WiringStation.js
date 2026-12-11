import { StationController } from '../../kit/StationController.js';
import { createStationShell } from '../common/PrinterStationShell.js';
import { WIRING_DEFINITION } from './WiringDefinition.js';
import { addWiringEquipment } from './WiringEquipment.js';
import { WiringCycle } from './WiringCycle.js';

const STATE_COLORS = { INSTALL_ELECTRONICS: '#e3a52b', WIRING: '#c98d16', CONTINUITY_TEST: '#5d8de0', INFEED: '#4fb3e8', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' };

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Gantry', status.robot],
      ['Modules', `${status.installed} / ${status.modules}`],
      ['Continuity', status.circuit],
      ['Units wired', status.completed],
    ],
    bar: { fraction: status.cables / status.cableTotal, label: `Harness ${status.cables}/${status.cableTotal} cables   ·   Speed ${status.speed}×` },
  };
}

/**
 * WiringStation
 * ├── station shell (base, sign, conveyor, lifts, HMI, stack light)
 * ├── WiringGantry (… › Tool › Gripper + automatic screwdriver)
 * ├── HarnessBoard
 * └── ContinuityTester (+ test probe cable)
 */
export function buildWiringStation(definition = WIRING_DEFINITION) {
  const parts = createStationShell({ code: definition.code, title: definition.title, color: definition.color, minZ: definition.minZ, describe, stateColors: STATE_COLORS });
  parts.equipment = addWiringEquipment(parts, definition);
  return parts;
}

export class WiringStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildWiringStation(),
      createCycle: (parts, onUpdate) => new WiringCycle({ parts, onUpdate }),
    });
  }
}
