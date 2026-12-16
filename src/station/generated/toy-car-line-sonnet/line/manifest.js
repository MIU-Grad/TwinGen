import { defineStation } from '../../../kit/StationManifest.js';
import { lineFields } from '../../../kit/Line.js';

// Written by the program from the approved line spec (line-spec.json beside this file) and the
// stations' approved specs, after the builder built the product and every station (step 1.4 of the
// line builder, agent/line-builder/line-files.mjs). Don't edit it by hand: a new build writes it again.
const STATIONS = ["ST1 Drill axle holes","ST2 Insert axles","ST3 Check wheels"];

export default defineStation({
  id: "toy-car-line-sonnet",
  name: "Wooden toy car line",
  type: "Generated line: 3 stations joined by the kit (straight)",
  description: "Wooden toy cars get two axle holes drilled, axles with wheels pushed in, and a camera check that sends cars with missing wheels to a bin.",
  async create({ scene, renderer, cameraManager, controls }) {
    const [{ ProductionLine, lineRuntime }, product, ...modules] = await Promise.all([
      import('../../../kit/Line.js'),
      import('../product/index.js'),
      import('../st1/DrillAxleHolesStation.js'),
      import('../st2/AxleInsertStation.js'),
      import('../st3/CheckWheelsStation.js'),
    ]);
    const line = new ProductionLine({
      scene,
      renderer,
      name: "Wooden toy car line",
      stations: [
      {
        id: "ST1",
        name: STATIONS[0],
        Station: modules[0].DrillAxleHolesStation,
        ports: { input: { at: [-0.3,0.9,0], edge: [-1.75,0.9,0] }, output: { at: [0.3,0.9,0], edge: [1.75,0.9,0] } },
        footprint: { center: [0,0], size: [3.5,3] },
      },
      {
        id: "ST2",
        name: STATIONS[1],
        Station: modules[1].AxleInsertStation,
        ports: { input: { at: [-0.1,0.9,0], edge: [-1.75,0.9,0] }, output: { at: [0.1,0.9,0], edge: [1.75,0.9,0] } },
        footprint: { center: [0,0], size: [3.5,3] },
      },
      {
        id: "ST3",
        name: STATIONS[2],
        Station: modules[2].CheckWheelsStation,
        ports: { input: { at: [-0.45,0.9,0], edge: [-1.75,0.9,0] }, output: { at: [0.45,0.9,0], edge: [1.75,0.9,0] } },
        footprint: { center: [0,0.05], size: [3.5,3] },
      },
      ],
      layout: {"template":"straight","gap":0.6,"radius":0.8,"aisle":1.2},
      product: { create: product.createProduct, stage: "body" },
      runSize: 20,
      belt: { width: 0.1, speed: 0.1, pitch: 0.16 },
    });
    return lineRuntime(line, { cameraManager, controls });
  },
  fields: lineFields(STATIONS),
});
