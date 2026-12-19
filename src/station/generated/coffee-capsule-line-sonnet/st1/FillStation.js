import { StationController } from '../../../kit/StationController.js';
import { buildFill } from './FillEquipment.js';
import { FillCycle } from './FillCycle.js';

export class FillStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildFill(),
      createCycle: (parts, onUpdate) => new FillCycle({ parts, onUpdate }),
    });
  }
}
