import { box, cylinder, group, roundedBox } from '../../kit/Geometry.js';
import { createCartesianGantry } from '../../kit/Robots.js';
import { createTable } from '../../kit/Equipment.js';
import { FRAME_DEFINITION } from './FrameAssemblyDefinition.js';

/**
 * Screw presenter: vibratory feeder bowls with feed hoses up to the gantry (one per size).
 * Beside the gantry's right rear post, clear of it, of the sign's post and of the rear fence.
 */
function createScrewPresenter(materials) {
  const root = group(null, 'ScrewPresenter', [1.72, 0, -1.05]);
  const bench = createTable(materials, { length: 1.1, width: 0.36, height: 0.75 });
  root.add(bench.root);
  ['M3', 'M4', 'M5'].forEach((size, index) => {
    const x = -0.38 + index * 0.38;
    cylinder(root, 0.13, 0.1, [x, 0.85, 0], materials.stainless, `Feeder bowl ${size}`, { segments: 28, radiusBottom: 0.09 });
    roundedBox(root, [0.16, 0.05, 0.14], [x, 0.775, 0], materials.machineGrey, 'Feeder drive', 0.01);
    box(root, [0.05, 0.02, 0.12], [x + 0.11, 0.91, 0.04], materials.stainless, 'Escapement');
    cylinder(root, 0.006, 1.2, [x + 0.12, 1.5, 0.08], materials.guide, 'Feed hose', { segments: 8 });
  });
  return root;
}

export function addFrameEquipment(parts, definition = FRAME_DEFINITION) {
  const { root, materials } = parts;
  const gantry = createCartesianGantry({ materials, ...definition.gantry, name: 'AssemblyGantry', screwdriver: true });
  root.add(gantry.root);
  root.add(createScrewPresenter(materials));
  return { gantry };
}
