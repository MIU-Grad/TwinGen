/*
 * Do two things in the 3D view touch, and does one cut into the other? Plain geometry on meshes,
 * for the checks of a replaced part (D47): points spread over both surfaces, measured against the
 * other's triangles. Exact to about a millimetre, which is what a gripper check needs.
 *
 *   const a = solid(mesh);                a mesh where it stands now (world space)
 *   between(a, b, near)  → { gap, depth, at }   metres: the gap between them (Infinity when it is
 *                          more than `near`), or how deep one is inside the other
 */
import * as THREE from 'three';

const MAX_POINTS = 1200;
const MAX_CLOSE = 250;
const shapes = new WeakMap();

/** A geometry's triangles, and points spread evenly over them, in its own space. */
function shapeOf(geometry) {
  if (shapes.has(geometry)) return shapes.get(geometry);
  const { position } = geometry.attributes;
  const index = geometry.index;
  const count = index ? index.count : position.count;
  const corners = new Float64Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const at = index ? index.getX(i) : i;
    corners[i * 3] = position.getX(at);
    corners[i * 3 + 1] = position.getY(at);
    corners[i * 3 + 2] = position.getZ(at);
  }
  const [a, b, c, side] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  const areas = [];
  let total = 0;
  for (let t = 0; t < corners.length; t += 9) {
    a.fromArray(corners, t); b.fromArray(corners, t + 3); c.fromArray(corners, t + 6);
    total += side.crossVectors(b.clone().sub(a), c.clone().sub(a)).length() / 2;
    areas.push(total);
  }
  const points = [];
  const wanted = Math.min(MAX_POINTS, Math.max(200, count));
  // Evenly by area, with a fixed low-discrepancy sequence: the same points every time.
  let t = 0;
  for (let i = 0; i < wanted && total > 0; i += 1) {
    const goal = ((i + 0.5) / wanted) * total;
    while (areas[t] < goal) t += 1;
    let u = ((i + 1) * 0.7548776662466927) % 1;
    let v = ((i + 1) * 0.5698402909980532) % 1;
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    a.fromArray(corners, t * 9); b.fromArray(corners, t * 9 + 3); c.fromArray(corners, t * 9 + 6);
    points.push(a.x + (b.x - a.x) * u + (c.x - a.x) * v, a.y + (b.y - a.y) * u + (c.y - a.y) * v, a.z + (b.z - a.z) * u + (c.z - a.z) * v);
  }
  // The corners too: an edge often is what touches.
  const every = Math.max(1, Math.floor(count / MAX_POINTS));
  for (let i = 0; i < count; i += every) points.push(corners[i * 3], corners[i * 3 + 1], corners[i * 3 + 2]);
  const shape = { corners, points: Float64Array.from(points) };
  shapes.set(geometry, shape);
  return shape;
}

function moved(values, matrix) {
  const e = matrix.elements;
  const out = new Float64Array(values.length);
  for (let i = 0; i < values.length; i += 3) {
    const [x, y, z] = [values[i], values[i + 1], values[i + 2]];
    out[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
    out[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    out[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  return out;
}

/** A mesh where it stands now. Its box is ready; the rest is worked out when it is needed. */
export function solid(mesh) {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
  const matrix = mesh.matrixWorld.clone();
  let corners = null;
  let points = null;
  return {
    mesh,
    box,
    get corners() { corners ??= moved(shapeOf(mesh.geometry).corners, matrix); return corners; },
    get points() { points ??= moved(shapeOf(mesh.geometry).points, matrix); return points; },
  };
}

const triangle = new THREE.Triangle();
const point = new THREE.Vector3();
const closest = new THREE.Vector3();
const hit = new THREE.Vector3();
const ray = new THREE.Ray();
// Not along an axis, so a ray never runs inside a face of a box.
const DIRECTIONS = [[0.8017, 0.2673, 0.5345], [-0.3235, 0.9059, 0.2733], [0.1741, -0.4352, 0.8833]].map((d) => new THREE.Vector3(...d).normalize());

function setTriangle(corners, t) {
  triangle.a.fromArray(corners, t);
  triangle.b.fromArray(corners, t + 3);
  triangle.c.fromArray(corners, t + 6);
}

function distanceTo(corners, limit) {
  let best = limit;
  for (let t = 0; t < corners.length; t += 9) {
    // Far triangles are skipped by their box, which is most of them.
    let apart = false;
    for (let axis = 0; axis < 3 && !apart; axis += 1) {
      const p = point.getComponent(axis);
      const [a, b, c] = [corners[t + axis], corners[t + 3 + axis], corners[t + 6 + axis]];
      apart = p < Math.min(a, b, c) - best || p > Math.max(a, b, c) + best;
    }
    if (apart) continue;
    setTriangle(corners, t);
    triangle.closestPointToPoint(point, closest);
    best = Math.min(best, closest.distanceTo(point));
  }
  return best;
}

/** Inside a closed shape: a ray out crosses its surface an odd number of times, whichever way it goes. */
function isInside(corners) {
  return DIRECTIONS.every((direction) => {
    ray.set(point, direction);
    const crossings = new Set();
    for (let t = 0; t < corners.length; t += 9) {
      setTriangle(corners, t);
      // One crossing on the edge of two triangles is found twice, at one distance.
      if (ray.intersectTriangle(triangle.a, triangle.b, triangle.c, false, hit)) crossings.add(Math.round(hit.distanceTo(point) * 1e6));
    }
    return crossings.size % 2 === 1;
  });
}

/** `near` 0 only asks how deep, which is quicker. */
export function between(a, b, near = 0.01) {
  const result = { gap: Infinity, depth: 0, at: null };
  if (!b.box.clone().expandByScalar(near).intersectsBox(a.box)) return result;
  [[a, b], [b, a]].forEach(([from, to]) => {
    const { corners } = to;
    const limits = to.box.clone().expandByScalar(near);
    // Only the points that can matter, and of those a spread when there are many.
    const close = [];
    for (let i = 0; i < from.points.length; i += 3) if (limits.containsPoint(point.fromArray(from.points, i))) close.push(i);
    const every = Math.max(1, close.length / (near ? MAX_CLOSE : MAX_CLOSE / 3));
    for (let n = 0; n < close.length; n += every) {
      point.fromArray(from.points, close[Math.floor(n)]);
      if (to.box.containsPoint(point) && isInside(corners)) {
        const depth = distanceTo(corners, 1);
        if (depth > result.depth) Object.assign(result, { depth, at: point.toArray() });
        result.gap = 0;
      } else if (near && result.gap > 0) result.gap = Math.min(result.gap, distanceTo(corners, Math.min(near, result.gap)));
    }
  });
  if (result.gap >= near && !result.depth) result.gap = Infinity;
  return result;
}
