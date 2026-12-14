import { StationController } from '../../kit/StationController.js';
import { buildPickDemo } from './PickDemoEquipment.js';
import { PickDemoCycle } from './PickDemoCycle.js';

/**
 * The station controller. The kit's StationController gives the standard station interface
 * (show / hide / startCycle / resetCycle / setCycleSpeed / update / setCycleUpdateHandler);
 * the station only says how to build its parts and its cycle.
 */
export class PickDemoStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildPickDemo(),
      createCycle: (parts, onUpdate) => new PickDemoCycle({ parts, onUpdate }),
    });
  }
}
