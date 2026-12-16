import { StationController } from '../../../kit/StationController.js';
import { buildCheckWheels } from './CheckWheelsEquipment.js';
import { CheckWheelsCycle } from './CheckWheelsCycle.js';

export class CheckWheelsStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildCheckWheels(),
      createCycle: (parts, onUpdate) => new CheckWheelsCycle({ parts, onUpdate }),
    });
  }
}
