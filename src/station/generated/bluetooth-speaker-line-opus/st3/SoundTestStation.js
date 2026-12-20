// src/station/generated/bluetooth-speaker-line-opus/st3/SoundTestStation.js
import { StationController } from '../../../kit/StationController.js';
import { buildSoundTest } from './SoundTestEquipment.js';
import { SoundTestCycle } from './SoundTestCycle.js';

/** The station controller: the kit's StationController with this station's parts and cycle. */
export class SoundTestStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildSoundTest(),
      createCycle: (parts, onUpdate) => new SoundTestCycle({ parts, onUpdate }),
    });
  }
}
