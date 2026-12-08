import { cycleStation, defineStation } from '../kit/StationManifest.js';

export default defineStation({
  id: 'oil-station',
  name: 'S1 · Oil Filling & Capping',
  type: 'Procedural lubricant filling and capping line',
  description: 'Procedural lubricant line: conveyor, 4-head filler, oil tank and servo capper.',
  line: { id: 'lubricant', tag: 'S1', short: 'Oil Filling & Capping', order: 1 },
  async create({ scene, renderer, cameraManager, controls }) {
    const { OilFillingStation } = await import('./OilFillingStation.js');
    return cycleStation(new OilFillingStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => s.state],
    ['Current Step', (s) => s.step],
    ['Conveyor', (s) => s.mainConveyor],
    ['Outfeed', (s) => s.outfeedConveyor],
    ['Filling Head', (s) => s.fillingHead],
    ['Valves', (s) => s.valves],
    ['Capping Head', (s) => s.cappingHead],
    ['Fill Level', (s) => `${Math.round(s.fillLevel * 100)} %`],
    ['Filled / Capped', (s) => `${s.filledCount} / ${s.cappedCount}`],
    ['Output', (s) => s.outputCount],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
