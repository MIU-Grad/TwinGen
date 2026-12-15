import { StationController } from '../../../kit/StationController.js';
import { buildPuckPress } from './PuckPressEquipment.js';
import { PuckPressCycle } from './PuckPressCycle.js';

/**
 * The press as a station class, for one of the line's three presses: `puckPress(definition)`
 * returns the class (the line builds each station from its class, like any station).
 */
export function puckPress(definition) {
  return class PuckPressStation extends StationController {
    constructor(options) {
      super({
        ...options,
        buildParts: () => buildPuckPress(definition),
        createCycle: (parts, onUpdate) => new PuckPressCycle({ parts, onUpdate, definition }),
      });
    }
  };
}
