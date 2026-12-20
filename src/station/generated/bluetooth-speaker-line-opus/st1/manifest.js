// src/station/generated/bluetooth-speaker-line-opus/st1/manifest.js
import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'bluetooth-speaker-line-opus-st1',
  name: 'ST1 · Driver & battery placing (bluetooth-speaker-line-opus-st1)',
  type: 'SCARA with a vacuum cup loads a driver and a battery pack into a speaker housing',
  description: 'Station 1 of the Bluetooth speaker line. A tray with an open speaker housing is stopped on the belt by a pneumatic stop pin. A SCARA with a vacuum cup picks a driver from the left parts tray and drops it into the housing, then lays a battery pack from the right tray on top of it. A camera checks each step before the loaded speaker leaves for ST2.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { DriverBatteryStation } = await import('./DriverBatteryStation.js');
    return cycleStation(new DriverBatteryStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Conveyor', (s) => s.conveyor],
    ['SCARA', (s) => s.robot],
    ['Vacuum Cup', (s) => s.gripper],
    ['Parts Placed', (s) => `${s.placed} / ${s.total}`],
    ['Drivers Left', (s) => `${s.driversLeft} / 20`],
    ['Batteries Left', (s) => `${s.batteriesLeft} / 20`],
    ['Units Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
