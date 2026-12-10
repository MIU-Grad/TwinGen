import { StationController } from '../../kit/StationController.js';
import { createStationShell } from '../common/PrinterStationShell.js';
import { PACKAGING_DEFINITION } from './PackagingDefinition.js';
import { addPackagingEquipment } from './PackagingEquipment.js';
import { PackagingCycle } from './PackagingCycle.js';

const STATE_COLORS = { PACKING: '#e3a52b', CASE_CLOSING: '#c98d16', PALLETIZING: '#5d8de0', DISPATCH: '#39c46a', INFEED: '#4fb3e8', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' };

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Gantry', status.robot],
      ['Carton', status.carton],
      ['Dispatched', status.dispatched],
      ['Pallets shipped', status.pallets],
    ],
    bar: { fraction: status.pallet / status.capacity, label: `Pallet ${status.pallet}/${status.capacity} cartons   ·   Speed ${status.speed}×` },
  };
}

/**
 * PackagingStation
 * ├── station shell (base, sign, conveyor, lifts, HMI, stack light)
 * ├── PackagingGantry (long Z stroke: line → carton station → pallet)
 * ├── CartonConveyor, CaseErector (flat blanks), FoamMagazine (FoamStack)
 * ├── CaseTaper (TapeHead), CartonLabeller (TampRam)
 * └── Dispatch pallet + bay marking
 */
export function buildPackagingStation(definition = PACKAGING_DEFINITION) {
  const parts = createStationShell({ code: definition.code, title: definition.title, color: definition.color, minZ: definition.minZ, describe, stateColors: STATE_COLORS });
  parts.equipment = addPackagingEquipment(parts, definition);
  return parts;
}

export class PackagingStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildPackagingStation(),
      createCycle: (parts, onUpdate) => new PackagingCycle({ parts, onUpdate }),
    });
  }
}
