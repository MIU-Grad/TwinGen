// src/station/generated/coffee-capsule-line-sonnet/st3/manifest.js
import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'coffee-capsule-line-sonnet-st3',
  name: 'ST3 · Inspection and boxing (coffee-capsule-line-sonnet-st3)',
  type: 'Camera check, gantry packing into boxes of ten, reject chute',
  description: 'A camera checks the seal and label of each sealed capsule. An overhead gantry packs good capsules into a box of ten (the full box closes and moves out) and puts defective ones on a reject chute into a bin.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { InspectionStation } = await import('./InspectionStation.js');
    return cycleStation(new InspectionStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Camera Result', (s) => s.camera],
    ['Accepted Capsules', (s) => s.accepted],
    ['Rejected Capsules', (s) => s.rejects],
    ['Capsules in Box', (s) => `${s.boxFill} / ${s.boxSize}`],
    ['Boxes Packed', (s) => s.boxes],
    ['Fault Stops', (s) => s.faults],
    ['Units Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
