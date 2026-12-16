import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'toy-car-line-sonnet-st2',
  name: 'ST2 · Insert axles (toy-car-line-sonnet-st2)',
  type: 'Toy car line, station 2: a SCARA inserts two axles into a drilled car',
  description: 'A drilled toy car stops against the stop pin. A SCARA robot picks two axle assemblies (axle with wheels) from a tray, lowers each onto the car at its hole, and a force-sensing pusher presses it home. Then the pin retracts and the car leaves.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { AxleInsertStation } = await import('./AxleInsertStation.js');
    return cycleStation(new AxleInsertStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Car', (s) => s.unit],
    ['Belt', (s) => s.belt],
    ['Robot', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Press Force', (s) => s.force],
    ['Axles Inserted', (s) => `${s.axles} / ${s.axleTotal}`],
    ['Cars Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
