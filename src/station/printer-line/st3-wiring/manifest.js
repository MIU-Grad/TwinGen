import { printerStation } from '../common/PrinterStationManifest.js';

export default printerStation({
  id: 'printer-st3',
  name: 'ST3 · Electronics Wiring',
  type: 'Modules fastened, harness plugged and clipped, continuity tested',
  description: 'Mainboard enclosure, PSU, hotend and LCD are placed and screwed down. Each cable: end A out of the harness bag into its device, then laid through the frame clips and plugged into the mainboard. Continuity test through the dock port.',
  tag: 'ST3',
  short: 'Electronics Wiring',
  order: 3,
  load: async () => (await import('./WiringStation.js')).WiringStation,
  fields: [
    ['Gantry', (s) => s.robot],
    ['Modules Installed', (s) => `${s.installed} / ${s.modules}`],
    ['Cables Routed', (s) => `${s.cables} / ${s.cableTotal}`],
    ['Continuity', (s) => s.circuit],
  ],
});
