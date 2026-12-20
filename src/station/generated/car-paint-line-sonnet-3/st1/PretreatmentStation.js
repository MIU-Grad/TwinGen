import { StationController } from '../../../kit/StationController.js';
import { buildPretreatment } from './St1Equipment.js';
import { PretreatmentCycle } from './St1Cycle.js';

export class PretreatmentStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildPretreatment(),
      createCycle: (parts, onUpdate) => new PretreatmentCycle({ parts, onUpdate }),
    });
  }
}
