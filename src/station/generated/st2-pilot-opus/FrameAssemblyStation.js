// src/station/generated/st2-pilot-opus/FrameAssemblyStation.js
import { StationController } from '../../kit/StationController.js';
import { buildFrameAssembly } from './FrameAssemblyEquipment.js';
import { FrameAssemblyCycle } from './FrameAssemblyCycle.js';

/**
 * The station controller. The kit's StationController gives the standard station interface;
 * the station only says how to build its parts and its cycle.
 */
export class FrameAssemblyStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildFrameAssembly(),
      createCycle: (parts, onUpdate) => new FrameAssemblyCycle({ parts, onUpdate }),
    });
  }
}
