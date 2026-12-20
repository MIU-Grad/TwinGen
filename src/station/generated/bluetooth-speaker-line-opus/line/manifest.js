import { defineStation } from '../../../kit/StationManifest.js';
import { lineFields } from '../../../kit/Line.js';

// Written by the program from the approved line spec (line-spec.json beside this file) and the
// stations' approved specs, after the builder built the product and every station (step 1.4 of the
// line builder, agent/line-builder/line-files.mjs). Don't edit it by hand: a new build writes it again.
const STATIONS = ["ST1 Driver & battery placing","ST2 Cap screwing","ST3 Sound test & sorting"];

export default defineStation({
  id: "bluetooth-speaker-line-opus",
  name: "Bluetooth speaker assembly line",
  type: "Generated line: 3 stations joined by the kit (U)",
  description: "Speaker housings in trays get a driver and battery, then an end cap with 4 screws, then a sound test that sorts good speakers from rejects.",
  async create({ scene, renderer, cameraManager, controls }) {
    const [{ ProductionLine, lineRuntime }, product, ...modules] = await Promise.all([
      import('../../../kit/Line.js'),
      import('../product/index.js'),
      import('../st1/DriverBatteryStation.js'),
      import('../st2/CapScrewingStation.js'),
      import('../st3/SoundTestStation.js'),
    ]);
    const line = new ProductionLine({
      scene,
      renderer,
      name: "Bluetooth speaker assembly line",
      stations: [
      {
        id: "ST1",
        name: STATIONS[0],
        Station: modules[0].DriverBatteryStation,
        ports: { input: { at: [-0.6,0.9,0], edge: [-2.25,0.9,0] }, output: { at: [0.6,0.9,0], edge: [2.25,0.9,0] } },
        footprint: { center: [0,0], size: [4.5,3.2] },
      },
      {
        id: "ST2",
        name: STATIONS[1],
        Station: modules[1].CapScrewingStation,
        ports: { input: { at: [-0.6,0.9,0], edge: [-2.25,0.9,0] }, output: { at: [0.6,0.9,0], edge: [2.25,0.9,0] } },
        footprint: { center: [0,0], size: [4.5,3.2] },
      },
      {
        id: "ST3",
        name: STATIONS[2],
        Station: modules[2].SoundTestStation,
        ports: { input: { at: [-0.3,0.9,0], edge: [-2.25,0.9,0] }, output: { at: [0.3,0.9,0], edge: [2.25,0.9,0] } },
        footprint: { center: [0,0], size: [4.5,3.2] },
      },
      ],
      layout: {"template":"U","gap":1,"radius":0.6,"aisle":1.2,"turnAfter":0},
      product: { create: product.createProduct, stage: "open-housing" },
      runSize: 30,
      belt: { width: 0.22, speed: 0.2, pitch: 0.2 },
    });
    return lineRuntime(line, { cameraManager, controls });
  },
  fields: lineFields(STATIONS),
});
