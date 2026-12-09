// The library's geometry helpers are the kit's (src/station/kit/Geometry.js): one shared base.
// Kept as a module so the library's many imports stay short. Positions and sizes are [x, y, z]
// arrays in the caller's local frame (metres); every helper names its object and sets shadows.
import { addMesh, roundedBoxGeometry } from '../../kit/Geometry.js';

export {
  group,
  addMesh,
  roundedBoxGeometry,
  box,
  cylinderGeometry,
  cylinder,
  cylinderBetween,
  pipeRun,
  flange,
} from '../../kit/Geometry.js';

/**
 * Bevel segments of the library's rounded boxes. The kit's default (3) gives 588 triangles a box;
 * the library's bevels are millimetres wide and look the same with 2 (300), which keeps a compiled
 * station of 20+ machines within the station budget (HANDBOOK.md "Quality bar"; design notes D28).
 */
export const LIBRARY_BEVEL_SEGMENTS = 2;

/** The kit's roundedBox, with the library's bevel segments. */
export function roundedBox(parent, size, position, material, name, radius = 0.01) {
  return addMesh(parent, roundedBoxGeometry(size, radius, LIBRARY_BEVEL_SEGMENTS), material, name, position);
}
