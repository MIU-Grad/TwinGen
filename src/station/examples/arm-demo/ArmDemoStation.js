import { StationController } from '../../kit/StationController.js';
import { buildArmDemo } from './ArmDemoEquipment.js';
import { ArmDemoCycle } from './ArmDemoCycle.js';

/**
 * The station controller. The kit's StationController gives the standard station interface
 * (show / hide / startCycle / resetCycle / setCycleSpeed / update / setCycleUpdateHandler);
 * the station only says how to build its parts and its cycle.
 */
export class ArmDemoStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildArmDemo(),
      createCycle: (parts, onUpdate) => new ArmDemoCycle({ parts, onUpdate }),
    });
  }
}
