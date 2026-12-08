import { cycleStation, defineStation, words } from '../../kit/StationManifest.js';

export default defineStation({
  id: 'arm-demo',
  name: 'EX2 · Six-Axis Arm Demo',
  type: 'Kit example: a six-axis arm moves parts from a conveyor into a tray',
  description: 'The kit\'s six-axis arm, built in code and moved by the project\'s IK solver. Parts ride the infeed conveyor to the pick point, the arm swings each one round to the table and sets it into a 2 × 3 tray turned a quarter turn, and a full tray is swapped for an empty one.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { ArmDemoStation } = await import('./ArmDemoStation.js');
    return cycleStation(new ArmDemoStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Conveyor', (s) => s.conveyor],
    ['Robot', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Tray', (s) => `${s.inTray} / ${s.traySize}`],
    ['Parts Placed', (s) => s.placed],
    ['Trays Filled', (s) => s.trays],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
