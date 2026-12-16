import { StationController } from '../../../kit/StationController.js';
import { buildAxleInsert } from './AxleInsertEquipment.js';
import { AxleInsertCycle } from './AxleInsertCycle.js';

export class AxleInsertStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildAxleInsert(),
      createCycle: (parts, onUpdate) => new AxleInsertCycle({ parts, onUpdate }),
    });
  }
}
