import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'car-paint-line-sonnet-3-st2',
  name: 'ST2 · Paint booth (car-paint-line-sonnet-3-st2)',
  type: 'Two six-axis arms spray primer, base coat and clear coat on a car body',
  description: 'An enclosed paint booth. A skid with a treated car body moves into the booth, two white six-axis arms spray dark green primer, glossy red base coat and clear coat in three passes of about 15 s while the body changes colour, then the painted body moves out. One body every 60 s.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { PaintBoothStation } = await import('./PaintBoothStation.js');
    return cycleStation(new PaintBoothStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Conveyor', (s) => s.conveyor],
    ['Arms', (s) => s.arms],
    ['Current Coat', (s) => s.coat],
    ['Coats Completed', (s) => `${s.coatsDone} / ${s.coatTotal}`],
    ['Units Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
