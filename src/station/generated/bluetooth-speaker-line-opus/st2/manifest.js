// src/station/generated/bluetooth-speaker-line-opus/st2/manifest.js
import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'bluetooth-speaker-line-opus-st2',
  name: 'ST2 · Cap screwing (bluetooth-speaker-line-opus-st2)',
  type: 'Bluetooth speaker line, station 2: gantry fits the end cap and drives 4 screws',
  description: 'A tray with a loaded Bluetooth speaker is stopped by a stop pin and clamped. An overhead gantry picks an end cap from the cap tray, sets it on the housing, and its automatic screwdriver drives 4 screws round the cap, each presented by a vibratory screw feeder. After a flush check the tray leaves, about every 30 seconds.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { CapScrewingStation } = await import('./CapScrewingStation.js');
    return cycleStation(new CapScrewingStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Conveyor', (s) => s.conveyor],
    ['Gantry', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Screwdriver', (s) => s.screwdriver],
    ['Screws Driven', (s) => `${s.screws} / ${s.screwTotal}`],
    ['Jam Count', (s) => s.jams],
    ['Units Done', (s) => s.completed],
  ],
});
