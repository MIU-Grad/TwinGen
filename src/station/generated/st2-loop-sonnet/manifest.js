import { cycleStation, defineStation, words } from '../../kit/StationManifest.js';

export default defineStation({
  id: 'st2-loop-sonnet',
  name: 'ST2 · Frame Assembly (review loop · Sonnet)',
  group: 'ST2 pilot runs',
  type: 'Overhead gantry builds a 3D printer frame and drives 12 screws',
  description: 'An overhead gantry takes a kitted desktop 3D printer on its carrier and builds the frame in the real build order: both motors, the bed, two uprights, the X axis, the lead screw and the top bar. Its automatic screwdriver, fed from three vibratory bowls, drives every screw.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { St2Station } = await import('./St2Station.js');
    return cycleStation(new St2Station({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Conveyor', (s) => s.conveyor],
    ['Gantry', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Parts Installed', (s) => `${s.installed} / ${s.total}`],
    ['Screws Driven', (s) => `${s.screws} / ${s.screwTotal}`],
    ['Adjustment', (s) => s.fastening],
    ['Units Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
