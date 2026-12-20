// src/station/generated/bluetooth-speaker-line-opus/st1/DriverBatteryStation.js
import { StationController } from '../../../kit/StationController.js';
import { buildDriverBattery } from './DriverBatteryEquipment.js';
import { DriverBatteryCycle } from './DriverBatteryCycle.js';

/** ST1 controller: the kit's StationController with this station's parts and cycle. */
export class DriverBatteryStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildDriverBattery(),
      createCycle: (parts, onUpdate) => new DriverBatteryCycle({ parts, onUpdate }),
    });
  }
}
