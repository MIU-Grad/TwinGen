import { cycleStation, defineStation, words } from '../kit/StationManifest.js';

export default defineStation({
  id: 'packing-station',
  name: 'S2 · Jerry Can Case Packing',
  type: 'Gantry robot packs 4 jerry cans per case',
  description: 'Two-lane can infeed, gantry pick-and-place with 2×2 handle grippers, carton line and case taper.',
  line: { id: 'lubricant', tag: 'S2', short: 'Jerry Can Case Packing', order: 2 },
  async create({ scene, renderer, cameraManager, controls }) {
    const { CasePackingStation } = await import('./CasePackingStation.js');
    return cycleStation(new CasePackingStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Input Conveyor', (s) => s.inputConveyor],
    ['Case Conveyor', (s) => s.boxConveyor],
    ['Robot', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Cans in Case', (s) => `${s.cansInBox} / 4`],
    ['Cases Completed', (s) => s.boxesCompleted],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
