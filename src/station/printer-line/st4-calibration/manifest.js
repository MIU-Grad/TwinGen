import { printerStation } from '../common/PrinterStationManifest.js';

export default printerStation({
  id: 'printer-st4',
  name: 'ST4 · Calibration & Testing',
  type: 'End-of-line functional test in an enclosure',
  description: 'Docked to power and data: self test and fan check, homing X/Y/Z, belt-tension and resonance tests, 3 × 3 bed mesh with the probe, heat-up, purge line and a 40 mm calibration cube. Results go to the unit record.',
  tag: 'ST4',
  short: 'Calibration & Testing',
  order: 4,
  load: async () => (await import('./CalibrationStation.js')).CalibrationStation,
  fields: [
    ['Test', (s) => s.test],
    ['Hotend / Bed', (s) => `${Math.round(s.hotend)} / ${Math.round(s.bed)} °C`],
    ['Bed Mesh Points', (s) => `${s.probed} / 9`],
    ['Belts', (s) => s.belts],
    ['Resonance', (s) => s.resonance],
    ['Bed Flatness', (s) => s.flatness],
    ['Test Print', (s) => `${Math.round(s.print * 100)} %`],
    ['Result', (s) => s.result],
  ],
});
