import { StationController } from '../../../kit/StationController.js';
import { buildOvenInspection } from './OvenInspectionEquipment.js';
import { OvenInspectionCycle } from './OvenInspectionCycle.js';

export class OvenInspectionStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildOvenInspection(),
      createCycle: (parts, onUpdate) => new OvenInspectionCycle({ parts, onUpdate }),
    });
  }
}
