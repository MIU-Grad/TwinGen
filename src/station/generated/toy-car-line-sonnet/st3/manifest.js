import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'toy-car-line-sonnet-st3',
  name: 'ST3 · Check wheels (toy-car-line-sonnet-st3)',
  type: 'Camera checks four wheels per toy car; bad cars are pushed into a bin',
  description: 'Last station of the wooden toy car line. A car stops under a camera that counts its four wheels. A good car rides on out; a car with a missing wheel is pushed by a pneumatic paddle off the belt, down a chute and into the reject bin.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { CheckWheelsStation } = await import('./CheckWheelsStation.js');
    return cycleStation(new CheckWheelsStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Car', (s) => s.unit],
    ['Belt', (s) => s.conveyor],
    ['Camera', (s) => s.camera],
    ['Paddle', (s) => s.paddle],
    ['Wheels Found', (s) => `${s.wheelsFound} / ${s.wheelTotal}`],
    ['Result', (s) => s.result],
    ['Cars Passed', (s) => s.passed],
    ['Cars Rejected', (s) => s.rejected],
    ['Units Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
