// The library's geometry helpers are the kit's (src/station/kit/Geometry.js): one shared base.
// Kept as a module so the library's many imports stay short. Positions and sizes are [x, y, z]
// arrays in the caller's local frame (metres); every helper names its object and sets shadows.
export {
  group,
  addMesh,
  roundedBoxGeometry,
  roundedBox,
  box,
  cylinderGeometry,
  cylinder,
  cylinderBetween,
  pipeRun,
  flange,
} from '../../kit/Geometry.js';
