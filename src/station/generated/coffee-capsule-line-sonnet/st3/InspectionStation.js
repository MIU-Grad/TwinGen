// src/station/generated/coffee-capsule-line-sonnet/st3/InspectionStation.js
import { StationController } from '../../../kit/StationController.js';
import { buildInspection } from './InspectionEquipment.js';
import { InspectionCycle } from './InspectionCycle.js';

export class InspectionStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildInspection(),
      createCycle: (parts, onUpdate) => new InspectionCycle({ parts, onUpdate }),
    });
  }
}
