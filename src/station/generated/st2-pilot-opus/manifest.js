// src/station/generated/st2-pilot-opus/manifest.js
import { cycleStation, defineStation, words } from '../../kit/StationManifest.js';

export default defineStation({
  id: 'st2-pilot-opus',
  name: 'ST2 · Frame Assembly (pilot · Opus)',
  group: 'ST2 pilot runs',
  type: 'Gantry builds a 3D printer frame and screws it together',
  description: 'A carrier with a kitted desktop 3D printer is located at the work position. An overhead gantry installs eight frame parts from the kit tray in the real build order, its automatic screwdriver drives all twelve screws, and the framed printer leaves for wiring.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { FrameAssemblyStation } = await import('./FrameAssemblyStation.js');
    return cycleStation(new FrameAssemblyStation({ scene, renderer, cameraManager, controls }));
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
