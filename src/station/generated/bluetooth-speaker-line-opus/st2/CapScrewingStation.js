// src/station/generated/bluetooth-speaker-line-opus/st2/CapScrewingStation.js
import { StationController } from '../../../kit/StationController.js';
import { buildCapScrewing } from './CapScrewingEquipment.js';
import { CapScrewingCycle } from './CapScrewingCycle.js';

/**
 * The station controller. The kit's StationController gives the standard station interface;
 * the station only says how to build its parts and its cycle.
 */
export class CapScrewingStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildCapScrewing(),
      createCycle: (parts, onUpdate) => new CapScrewingCycle({ parts, onUpdate }),
    });
  }
}
