import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'line-demo-press',
  name: 'EX3 · Puck Press (alone)',
  type: 'Handbook example: the first press of the example line, running on its own',
  description: 'The station of the handbook\'s example line, on its own: its ports make a new empty tray for every cycle and remove each finished one. The press drops a red puck into the first pocket of every tray.',
  async create({ scene, renderer, cameraManager, controls }) {
    const [{ puckPress }, { PUCK_PRESSES }] = await Promise.all([import('./PuckPressStation.js'), import('./PuckPressDefinition.js')]);
    const PuckPressStation = puckPress(PUCK_PRESSES[0]);
    return cycleStation(new PuckPressStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Tray', (s) => s.unit],
    ['Belt', (s) => s.belt],
    ['Ram', (s) => s.ram],
    ['Trays Done', (s) => s.completed],
  ],
});
