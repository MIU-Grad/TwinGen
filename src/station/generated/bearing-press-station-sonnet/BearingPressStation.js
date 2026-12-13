import { StationController } from '../../kit/StationController.js';
import { buildBearingPress } from './BearingPressEquipment.js';
import { BearingPressCycle } from './BearingPressCycle.js';

/** The station controller: the kit's StationController does the work. */
export class BearingPressStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildBearingPress(),
      createCycle: (parts, onUpdate) => new BearingPressCycle({ parts, onUpdate }),
    });
  }
}
