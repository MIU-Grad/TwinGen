import { printerStation } from '../common/PrinterStationManifest.js';

export default printerStation({
  id: 'printer-st2',
  name: 'ST2 · Frame Assembly',
  type: 'Gantry builds the frame in real order and screws every joint',
  description: 'Real build order: Z and Y motors, bed on its V-wheels, uprights, X-axis slid down the uprights, lead screw threaded into the nut, top bar. A gantry gripper places each part and its automatic screwdriver drives every screw.',
  tag: 'ST2',
  short: 'Frame Assembly',
  order: 2,
  load: async () => (await import('./FrameAssemblyStation.js')).FrameAssemblyStation,
  fields: [
    ['Gantry', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Parts Installed', (s) => `${s.installed} / ${s.total}`],
    ['Screws Driven', (s) => `${s.screws} / ${s.screwTotal}`],
    ['Adjustment', (s) => s.fastening],
  ],
});
