// src/station/generated/pizza-topping-opus/PizzaToppingStation.js
import { StationController } from '../../kit/StationController.js';
import { buildPizzaTopping } from './PizzaToppingEquipment.js';
import { PizzaToppingCycle } from './PizzaToppingCycle.js';

/** The station controller: the kit gives the standard interface, the station its parts and cycle. */
export class PizzaToppingStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildPizzaTopping(),
      createCycle: (parts, onUpdate) => new PizzaToppingCycle({ parts, onUpdate }),
    });
  }
}
