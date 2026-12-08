import { printerStation } from '../common/PrinterStationManifest.js';

export default printerStation({
  id: 'printer-st5',
  name: 'ST5 · Quality Inspection',
  type: 'Vision scan, QC label and reject diversion',
  description: 'Vision bridge (4 cameras, light bars, laser line) scans in two passes; QC PASS label or REJECT tag; failed units go to the reject lane.',
  tag: 'ST5',
  short: 'Quality Inspection',
  order: 5,
  load: async () => (await import('./InspectionStation.js')).InspectionStation,
  fields: [
    ['Vision', (s) => s.scan],
    ['Features', (s) => `${s.checked} / ${s.total}`],
    ['Bed Flatness', (s) => s.flatness],
    ['Verdict', (s) => s.verdict ?? '—'],
    ['Passed / Rejected', (s) => `${s.passed} / ${s.rejected}`],
  ],
});
