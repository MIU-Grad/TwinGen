// src/station/generated/st2-pilot-sonnet-2/FrameAssemblyStation.js
import { StationController } from '../../kit/StationController.js';
import { buildFrameAssembly } from './FrameAssemblyEquipment.js';
import { FrameAssemblyCycle } from './FrameAssemblyCycle.js';

/** The kit's StationController, told how to build this station's parts and cycle. */
export class FrameAssemblyStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildFrameAssembly(),
      createCycle: (parts, onUpdate) => new FrameAssemblyCycle({ parts, onUpdate }),
    });
  }
}
