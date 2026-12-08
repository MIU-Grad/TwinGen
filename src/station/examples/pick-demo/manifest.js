import { cycleStation, defineStation, words } from '../../kit/StationManifest.js';

export default defineStation({
  id: 'pick-demo',
  name: 'EX1 · Pick & Place Demo',
  type: 'Handbook example: SCARA picks parts off a conveyor into a tote',
  description: 'The example station of the kit handbook. Parts ride the infeed conveyor to the pick point, a SCARA robot places each one in the next slot of a 2 × 2 tote, and a full tote is swapped for an empty one.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { PickDemoStation } = await import('./PickDemoStation.js');
    return cycleStation(new PickDemoStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Conveyor', (s) => s.conveyor],
    ['Robot', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Tote', (s) => `${s.inTote} / ${s.toteSize}`],
    ['Parts Picked', (s) => s.picked],
    ['Totes Filled', (s) => s.totes],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
