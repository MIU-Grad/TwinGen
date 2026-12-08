import { printerStation } from '../common/PrinterStationManifest.js';

export default printerStation({
  id: 'printer-st1',
  name: 'ST1 · Component Kitting',
  type: 'Supermarket kitting with pick-to-light and a SCARA robot',
  description: 'Parts are presented in labelled totes, a long-part cradle and nests. For each part number the pick light comes on and the SCARA places one part into its foam cut-out in the kit tray; the base frame goes onto the carrier locators.',
  tag: 'ST1',
  short: 'Component Kitting',
  order: 1,
  load: async () => (await import('./KittingStation.js')).KittingStation,
  fields: [
    ['SCARA Robot', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Pick Light', (s) => s.pickLight],
    ['Kit Progress', (s) => `${s.picked} / ${s.total}`],
  ],
});
