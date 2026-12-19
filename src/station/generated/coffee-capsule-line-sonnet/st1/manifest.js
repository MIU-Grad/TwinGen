import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'coffee-capsule-line-sonnet-st1',
  name: 'ST1 · Capsule filling (coffee-capsule-line-sonnet-st1)',
  type: 'Auger dosing of 6 g of ground coffee into each capsule',
  description: 'A pocket carrier with an empty aluminium capsule is indexed to the fill point and located. The hopper level is checked, the dosing auger drops 6 g of ground coffee into the capsule, and the carrier moves on to ST2.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { FillStation } = await import('./FillStation.js');
    return cycleStation(new FillStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Belt', (s) => s.conveyor],
    ['Auger', (s) => s.auger],
    ['Hopper Level', (s) => `${s.hopperLevel} %`],
    ['Coffee Dosed', (s) => `${s.dose} / ${s.doseTarget} g`],
    ['Capsules Filled', (s) => s.completed],
    ['Fault Stops', (s) => s.faults],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
