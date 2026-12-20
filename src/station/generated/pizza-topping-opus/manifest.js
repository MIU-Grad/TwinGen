// src/station/generated/pizza-topping-opus/manifest.js
import { cycleStation, defineStation, words } from '../../kit/StationManifest.js';

export default defineStation({
  id: 'pizza-topping-opus',
  name: 'PZ1 · PZ1 Topping (pizza-topping-opus)',
  type: 'Pizza topping: spiral sauce, cheese curtain, camera check, reject pusher',
  description: 'A white modular belt carries 30 cm pizza bases under a 2-axis head that spirals tomato sauce outward, through a waterfall cheese curtain and under a camera hood that checks the coverage. Passed pizzas leave on the right; a failed one is swept by a pneumatic paddle into the reject bin.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { PizzaToppingStation } = await import('./PizzaToppingStation.js');
    return cycleStation(new PizzaToppingStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Belt', (s) => s.conveyor],
    ['Sauce Head', (s) => s.sauceHead],
    ['Cheese Dispenser', (s) => s.dispenser],
    ['Camera', (s) => s.camera],
    ['Last Coverage %', (s) => s.coverage],
    ['Sauce / Cheese (g)', (s) => `${s.sauceGrams} / ${s.cheeseGrams}`],
    ['Pizzas Done', (s) => s.completed],
    ['Pizzas Passed', (s) => s.passed],
    ['Rejects', (s) => s.rejects],
  ],
});
