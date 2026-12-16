import { StationController } from '../../../kit/StationController.js';
import { buildDrillStation } from './DrillAxleHolesEquipment.js';
import { DrillAxleHolesCycle } from './DrillAxleHolesCycle.js';

export class DrillAxleHolesStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildDrillStation(),
      createCycle: (parts, onUpdate) => new DrillAxleHolesCycle({ parts, onUpdate }),
    });
  }
}
