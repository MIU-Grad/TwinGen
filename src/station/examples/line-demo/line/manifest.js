import { defineStation } from '../../../kit/StationManifest.js';
import { lineFields } from '../../../kit/Line.js';

// The handbook's example line (D40): three puck presses in an L, joined by the kit's belts. A
// generated line's manifest looks the same: the program writes it from the line spec.
const STATIONS = ['P1 Red puck press', 'P2 Yellow puck press', 'P3 Blue puck press'];

export default defineStation({
  id: 'line-demo',
  name: 'EX4 · Example Line (L)',
  type: 'Handbook example: three stations joined into one line by the kit',
  description: 'Trays pass through three puck presses, each dropping one puck, on belts the kit lays out in an L. A full belt holds the press before it; an empty one keeps the next press waiting.',
  async create({ scene, renderer, cameraManager, controls }) {
    const [{ ProductionLine, lineRuntime }, { puckPress }, { PUCK_PRESSES }, product] = await Promise.all([
      import('../../../kit/Line.js'),
      import('../press/PuckPressStation.js'),
      import('../press/PuckPressDefinition.js'),
      import('../product/index.js'),
    ]);
    const line = new ProductionLine({
      scene,
      renderer,
      name: 'Example line',
      stations: PUCK_PRESSES.map((definition, index) => ({
        id: definition.code,
        name: STATIONS[index],
        Station: puckPress(definition),
        ports: definition.ports,
        footprint: { center: [0, (definition.bounds.minZ + definition.bounds.maxZ) / 2], size: [definition.bounds.maxX - definition.bounds.minX, definition.bounds.maxZ - definition.bounds.minZ] },
      })),
      layout: { template: 'L', gap: 1.4, radius: 0.8, aisle: 1.5 },
      product: { create: product.createProduct, stage: product.STAGES[0] },
      runSize: 6,
      belt: { width: 0.34, speed: 0.3, pitch: 0.42 },
    });
    return lineRuntime(line, { cameraManager, controls });
  },
  fields: lineFields(STATIONS),
});
