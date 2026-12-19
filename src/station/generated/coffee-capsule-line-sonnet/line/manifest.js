import { defineStation } from '../../../kit/StationManifest.js';
import { lineFields } from '../../../kit/Line.js';

// Written by the program from the approved line spec (line-spec.json beside this file) and the
// stations' approved specs, after the builder built the product and every station (step 1.4 of the
// line builder, agent/line-builder/line-files.mjs). Don't edit it by hand: a new build writes it again.
const STATIONS = ["ST1 Capsule filling","ST2 Foil lid sealing","ST3 Inspection and boxing"];

export default defineStation({
  id: "coffee-capsule-line-sonnet",
  name: "Coffee capsule line",
  type: "Generated line: 3 stations joined by the kit (straight)",
  description: "Empty aluminium capsules are filled with coffee, sealed with a foil lid, then checked by camera and packed in boxes of ten.",
  async create({ scene, renderer, cameraManager, controls }) {
    const [{ ProductionLine, lineRuntime }, product, ...modules] = await Promise.all([
      import('../../../kit/Line.js'),
      import('../product/index.js'),
      import('../st1/FillStation.js'),
      import('../st2/FoilSealStation.js'),
      import('../st3/InspectionStation.js'),
    ]);
    const line = new ProductionLine({
      scene,
      renderer,
      name: "Coffee capsule line",
      stations: [
      {
        id: "ST1",
        name: STATIONS[0],
        Station: modules[0].FillStation,
        ports: { input: { at: [-0.4,0.9,0], edge: [-2.35,0.9,0] }, output: { at: [0.4,0.9,0], edge: [2.35,0.9,0] } },
        footprint: { center: [0,0.05], size: [4.7,3.1] },
      },
      {
        id: "ST2",
        name: STATIONS[1],
        Station: modules[1].FoilSealStation,
        ports: { input: { at: [-0.3,0.9,0], edge: [-2.35,0.9,0] }, output: { at: [0.3,0.9,0], edge: [2.35,0.9,0] } },
        footprint: { center: [0,0.05], size: [4.7,3.1] },
      },
      {
        id: "ST3",
        name: STATIONS[2],
        Station: modules[2].InspectionStation,
        ports: { input: { at: [-0.2,0.9,0], edge: [-2.35,0.9,0] }, output: { at: [0.2,0.9,0], edge: [2.35,0.9,0] } },
        footprint: { center: [0,0.05], size: [4.7,3.1] },
      },
      ],
      layout: {"template":"straight","gap":1.5,"radius":0.8,"aisle":1.2},
      product: { create: product.createProduct, stage: "empty" },
      runSize: 100,
      belt: { width: 0.18, speed: 0.1, pitch: 0.4 },
    });
    return lineRuntime(line, { cameraManager, controls });
  },
  fields: lineFields(STATIONS),
});
