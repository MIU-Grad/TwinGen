import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'car-paint-line-sonnet-3-st1',
  name: 'ST1 · Pre-treatment (car-paint-line-sonnet-3-st1)',
  type: 'Overhead hoist dips a car body in a phosphate tank',
  description: 'An overhead hoist lifts a car body on its skid, lowers it into a purple phosphate dip tank, holds it, raises it, lets it drip over the tank and puts it back on the conveyor.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { PretreatmentStation } = await import('./PretreatmentStation.js');
    return cycleStation(new PretreatmentStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Conveyor', (s) => s.conveyor],
    ['Hoist', (s) => s.hoist],
    ['Body', (s) => s.body],
    ['Dip Done', (s) => `${s.dipped} / 1`],
    ['Units Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
