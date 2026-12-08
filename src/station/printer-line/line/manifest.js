import { defineStation, words } from '../../kit/StationManifest.js';

export default defineStation({
  id: 'printer-line',
  name: '3D Printer Line · Full line',
  type: 'ST1 → ST6: kitting to dispatch as one production line',
  description: 'Component kitting → frame assembly → electronics wiring → calibration & testing → quality inspection → packaging & dispatch. A run of 8 printers; click a station to inspect it.',
  line: { id: 'printer', name: '3D Printer Assembly Line', order: 2, full: true },
  async create(context) {
    const [{ PrinterAssemblyLine }, { PRINTER_LINE_OVERLAY }, { lineScene }] = await Promise.all([
      import('./PrinterAssemblyLine.js'),
      import('./PrinterLineOverlay.js'),
      import('../../factory/LineScene.js'),
    ]);
    const { scene, renderer } = context;
    return lineScene(new PrinterAssemblyLine({ scene, renderer }), context, PRINTER_LINE_OVERLAY);
  },
  fields: [
    ['Line State', (s) => words(s.state)],
    ['Units Released', (s) => `${s.released} / ${s.runSize}`],
    ['ST1 Kitting', (s) => s.station1],
    ['ST2 Frame', (s) => s.station2],
    ['ST3 Wiring', (s) => s.station3],
    ['ST4 Testing', (s) => s.station4],
    ['ST5 Inspection', (s) => s.station5],
    ['ST6 Packaging', (s) => s.station6],
    ['In Process', (s) => s.inProcess],
    ['Dispatched / Rejected', (s) => `${s.dispatched} / ${s.rejected}`],
    ['Dispatch Pallet', (s) => s.pallet],
  ],
});
