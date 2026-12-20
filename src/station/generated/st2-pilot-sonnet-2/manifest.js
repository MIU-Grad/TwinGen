// src/station/generated/st2-pilot-sonnet-2/manifest.js
import { cycleStation, defineStation, words } from '../../kit/StationManifest.js';

export default defineStation({
  id: 'st2-pilot-sonnet-2',
  name: 'ST2 · Frame Assembly (pilot · Sonnet, run 2)',
  group: 'ST2 pilot runs',
  type: 'Gantry builds a 3D printer frame from its kit tray and screws every part down',
  description: 'An overhead gantry takes a carrier with a kitted desktop 3D printer, installs both motors, the bed, two uprights, the X axis, the lead screw and the top bar in the real build order, and its automatic screwdriver drives all twelve screws. Four adjustments follow, then the carrier leaves.',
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
