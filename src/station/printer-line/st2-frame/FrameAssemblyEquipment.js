import { box, cylinder, group, hose, roundedBox } from '../../kit/Geometry.js';
import { createCartesianGantry } from '../../kit/Robots.js';
import { createTable } from '../../kit/Equipment.js';
import { FRAME_DEFINITION } from './FrameAssemblyDefinition.js';

// Presenter space (the presenter stands at station [1.72, 0, −1.05]): the hose junction sits on the
// gantry's right rear post, at station [1.135, 1.9, −0.77].
const JUNCTION = [1.135 - 1.72, 1.9, -0.77 + 1.05];

/**
 * Screw presenter: vibratory feeder bowls with feed hoses up to the gantry (one per size).
 * Beside the gantry's right rear post, clear of it, of the sign's post and of the rear fence. The
 * feed hoses run to a junction on that post, where the screws enter the gantry's feed route.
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
    // From the escapement up and over to the junction on the gantry's post (entering its underside).
    const end = [JUNCTION[0], JUNCTION[1] - 0.06, JUNCTION[2] + (index - 1) * 0.025];
    hose(root, [
      [x + 0.12, 0.92, 0.08], [x + 0.12, 1.25, 0.1],
      [(x + 0.12) * 0.4 + end[0] * 0.6, 1.62, 0.22], [end[0], end[1] - 0.08, end[2]], end,
    ], 0.006, materials.guide, `Feed hose ${size}`);
  });
  // The three hoses meet in a junction on the +X face of the gantry's right rear post (station
  // x 1.11, z −0.77); one bundle runs on up the post into the end of the rear rail beam.
  box(root, [0.05, 0.12, 0.1], JUNCTION, materials.machineGrey, 'Feed hose junction');
  hose(root, [
    [JUNCTION[0], JUNCTION[1] + 0.06, JUNCTION[2]], [JUNCTION[0], 2.26, JUNCTION[2]], [JUNCTION[0] - 0.023, 2.37, JUNCTION[2]],
  ], 0.012, materials.guide, 'Feed hose bundle', { segments: 12, radialSegments: 8 });
  return root;
}

export function addFrameEquipment(parts, definition = FRAME_DEFINITION) {
  const { root, materials } = parts;
  const gantry = createCartesianGantry({ materials, ...definition.gantry, name: 'AssemblyGantry', screwdriver: true });
  root.add(gantry.root);
  root.add(createScrewPresenter(materials));
  return { gantry };
}
