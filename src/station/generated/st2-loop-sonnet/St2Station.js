import { StationController } from '../../kit/StationController.js';
import { buildSt2 } from './St2Equipment.js';
import { St2Cycle } from './St2Cycle.js';

/** The standard station interface; the station only says how to build its parts and its cycle. */
export class St2Station extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildSt2(),
      createCycle: (parts, onUpdate) => new St2Cycle({ parts, onUpdate }),
    });
  }
}
