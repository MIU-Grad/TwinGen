import { StationController } from '../../../kit/StationController.js';
import { buildSt2 } from './St2Equipment.js';
import { St2Cycle } from './St2Cycle.js';

export class FoilSealStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildSt2(),
      createCycle: (parts, onUpdate) => new St2Cycle({ parts, onUpdate }),
    });
  }
}
