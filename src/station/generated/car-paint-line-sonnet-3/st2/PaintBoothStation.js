import { StationController } from '../../../kit/StationController.js';
import { buildPaintBooth } from './PaintBoothEquipment.js';
import { PaintBoothCycle } from './PaintBoothCycle.js';

export class PaintBoothStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildPaintBooth(),
      createCycle: (parts, onUpdate) => new PaintBoothCycle({ parts, onUpdate }),
    });
  }
}
