// src/station/generated/bluetooth-speaker-line-opus/st3/manifest.js
import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'bluetooth-speaker-line-opus-st3',
  name: 'ST3 · Sound test & sorting (bluetooth-speaker-line-opus-st3)',
  type: 'Six-axis arm loads a sound test box and sorts good speakers from rejects',
  description: 'Last station of the Bluetooth speaker line. Each capped speaker arrives in its tray, is stopped and centred, and a six-axis arm lifts it into a sound test box. After the 12 s test a green or red lamp shows the result: good speakers go back into their tray and leave on the output belt, failed ones slide down a red chute into the reject bin.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { SoundTestStation } = await import('./SoundTestStation.js');
    return cycleStation(new SoundTestStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Conveyor', (s) => s.conveyor],
    ['Arm', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Test Box Lid', (s) => s.lid],
    ['Last Test Result', (s) => s.result],
    ['Good Speakers', (s) => s.good],
    ['Rejected Speakers', (s) => s.rejected],
    ['Units Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
