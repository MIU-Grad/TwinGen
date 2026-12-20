import { cycleStation, defineStation } from '../../../kit/StationManifest.js';
import { words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'car-paint-line-sonnet-3-st3',
  name: 'ST3 · Curing oven and inspection (car-paint-line-sonnet-3-st3)',
  type: 'Curing oven with camera inspection of a painted car body',
  description: 'A painted body on its skid creeps through a heated tunnel oven, stops under a camera gantry that scans it in two passes, and a green or red light shows pass or fail before the skid is released.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { OvenInspectionStation } = await import('./OvenInspectionStation.js');
    return cycleStation(new OvenInspectionStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Conveyor', (s) => s.conveyor],
    ['Oven Temperature', (s) => `${s.ovenTemp} °C`],
    ['Camera Gantry', (s) => s.gantry],
    ['Scan Passes', (s) => `${s.scanPasses} / ${s.scanTotal}`],
    ['Result', (s) => s.result],
    ['Passed', (s) => s.passed],
    ['Failed', (s) => s.failed],
    ['Bodies Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
