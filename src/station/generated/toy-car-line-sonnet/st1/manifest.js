import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'toy-car-line-sonnet-st1',
  name: 'ST1 · Drill axle holes (toy-car-line-sonnet-st1)',
  type: 'Toy car line, station 1: a clamp holds the car while a drill makes two axle holes',
  description: 'A plain wooden car rolls in on the belt and stops at the drill. An overhead clamp presses it on the belt, the drill feeds through it for hole 1, slides along and drills hole 2, then the clamp releases and the drilled car rolls on to the right.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { DrillAxleHolesStation } = await import('./DrillAxleHolesStation.js');
    return cycleStation(new DrillAxleHolesStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Car', (s) => s.unit],
    ['Belt', (s) => s.belt],
    ['Clamp', (s) => s.clamp],
    ['Drill', (s) => s.drill],
    ['Holes Drilled', (s) => `${s.holes} / ${s.holeTotal}`],
    ['Cars Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
