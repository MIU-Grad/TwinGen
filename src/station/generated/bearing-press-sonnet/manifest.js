// src/station/generated/bearing-press-sonnet/manifest.js
import { cycleStation, defineStation, words } from '../../kit/StationManifest.js';

export default defineStation({
  id: 'bearing-press-sonnet',
  name: 'BP · Bearing press station (bearing-press-sonnet)',
  type: 'A six-axis arm places a bearing on a shaft, a hydraulic press seats it',
  description: 'A pallet carries an upright steel shaft to the work position. A six-axis arm takes a ball bearing from the tray and sets it on the shaft end, then a hydraulic press pushes it 40 mm down onto its seat. One shaft every 20 seconds.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { BearingPressStation } = await import('./BearingPressStation.js');
    return cycleStation(new BearingPressStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Conveyor', (s) => s.conveyor],
    ['Arm', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Press', (s) => s.press],
    ['Pressed Depth', (s) => `${s.depth} / 40 mm`],
    ['Units Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
