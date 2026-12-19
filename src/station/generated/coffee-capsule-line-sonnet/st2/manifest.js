import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'coffee-capsule-line-sonnet-st2',
  name: 'ST2 · Foil lid sealing (coffee-capsule-line-sonnet-st2)',
  type: 'Line station: SCARA places a foil lid, a heated head seals it',
  description: 'Station 2 of the coffee capsule line. A filled capsule in its carrier is located at a stop, a SCARA with a vacuum cup places a foil lid from the magazine on its mouth, and a heated seal head presses the rim for 0.9 s before the carrier is released to the belt.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { FoilSealStation } = await import('./FoilSealStation.js');
    return cycleStation(new FoilSealStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Belt', (s) => s.conveyor],
    ['SCARA', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Seal Head', (s) => s.sealHead],
    ['Capsules Sealed', (s) => s.completed],
    ['Fault Stops', (s) => s.faults],
  ],
});
