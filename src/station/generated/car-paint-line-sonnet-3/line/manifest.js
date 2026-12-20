import { defineStation } from '../../../kit/StationManifest.js';
import { lineFields } from '../../../kit/Line.js';

// Written by the program from the approved line spec (line-spec.json beside this file) and the
// stations' approved specs, after the builder built the product and every station (step 1.4 of the
// line builder, agent/line-builder/line-files.mjs). Don't edit it by hand: a new build writes it again.
const STATIONS = ["ST1 Pre-treatment","ST2 Paint booth","ST3 Curing oven and inspection"];

export default defineStation({
  id: "car-paint-line-sonnet-3",
  name: "Car paint shop line",
  type: "Generated line: 3 stations joined by the kit (L)",
  description: "Car body shells on skids are dipped in phosphate, painted in three coats and then cured and inspected, in an L-shaped line of three stations.",
  async create({ scene, renderer, cameraManager, controls }) {
    const [{ ProductionLine, lineRuntime }, product, ...modules] = await Promise.all([
      import('../../../kit/Line.js'),
      import('../product/index.js'),
      import('../st1/PretreatmentStation.js'),
      import('../st2/PaintBoothStation.js'),
      import('../st3/OvenInspectionStation.js'),
    ]);
    const line = new ProductionLine({
      scene,
      renderer,
      name: "Car paint shop line",
      stations: [
      {
        id: "ST1",
        name: STATIONS[0],
        Station: modules[0].PretreatmentStation,
        ports: { input: { at: [-0.8,0.9,0], edge: [-4,0.9,0] }, output: { at: [0.8,0.9,0], edge: [4,0.9,0] } },
        footprint: { center: [0,-0.85], size: [8,6.7] },
      },
      {
        id: "ST2",
        name: STATIONS[1],
        Station: modules[1].PaintBoothStation,
        ports: { input: { at: [-1,0.9,0], edge: [-4.2,0.9,0] }, output: { at: [1,0.9,0], edge: [4.2,0.9,0] } },
        footprint: { center: [0,0.15], size: [8.4,6.1] },
      },
      {
        id: "ST3",
        name: STATIONS[2],
        Station: modules[2].OvenInspectionStation,
        ports: { input: { at: [-5.3,0.9,0], edge: [-7.9,0.9,0] }, output: { at: [0.2,0.9,0], edge: [2.1,0.9,0] } },
        footprint: { center: [-2.9,0], size: [10,5] },
      },
      ],
      layout: {"template":"L","gap":2,"radius":1,"aisle":1.5,"turnAfter":1},
      product: { create: product.createProduct, stage: "bare" },
      runSize: 10,
      belt: { width: 2, speed: 0.15, pitch: 5.2 },
    });
    return lineRuntime(line, { cameraManager, controls });
  },
  fields: lineFields(STATIONS),
});
