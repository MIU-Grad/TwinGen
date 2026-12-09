// Stock of identical items (a rack of empty containers, a stack of flat cases) drawn with one
// InstancedMesh per template mesh, so a rack of 100+ items costs a dozen draw calls. Taking an item
// hides the last instance (order the slots so the last is the most accessible one). Port of the
// reference factory/SupplyRack.js (createInstancedStock). Used for supply stock that units are
// drawn from as a line releases them.
import * as THREE from 'three';

/**
 * A lower-detail copy of a template geometry for stock (spare items in a rack, seen from a distance):
 * fewer segments around curves, plain boxes for rounded ones, the same size and place; DROP for a
 * hairline detail (a thread) stock leaves out. The unit being worked on keeps its full
 * detail; only stock uses this, so a rack of 100+ items stays within TwinGen's station triangle
 * budget (src/verify/StationChecks.js). Geometries it can't rebuild are shared as they are.
 */
export function stockGeometry(geometry) {
  const low = rebuild(geometry);
  if (!low || low === DROP) return low;
  // A geometry turned or moved after it was made (a thread laid flat with rotateX, a body lifted onto
  // the floor) no longer matches its parameters: the copy is tried in the quarter turns and, in the
  // one where it has the original's size, moved to the original's place. A geometry changed some
  // other way (scaled, sheared, edited) is shared as it is.
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const target = geometry.boundingBox;
  const size = target.getSize(new THREE.Vector3());
  const centre = target.getCenter(new THREE.Vector3());
  for (const [axis, angle] of TURNS) {
    const turned = angle ? low.clone()[`rotate${axis}`](angle) : low;
    turned.computeBoundingBox();
    // Same size in this turn: moved into place like the original (geometries are often lifted or offset).
    if (turned.boundingBox.getSize(new THREE.Vector3()).distanceTo(size) < 2e-3) {
      const shift = centre.clone().sub(turned.boundingBox.getCenter(new THREE.Vector3()));
      turned.translate(shift.x, shift.y, shift.z);
      if (turned !== low) low.dispose();
      return turned;
    }
    if (turned !== low) turned.dispose();
  }
  low.dispose();
  return null;
}

/** Stock leaves out hairline details (a thread on a neck): tubes thinner than this (m). */
const HAIRLINE = 0.003;
/** stockGeometry's answer for a part stock leaves out. */
export const DROP = Symbol('drop');

const TURNS = [['X', 0], ['X', Math.PI / 2], ['X', -Math.PI / 2], ['Z', Math.PI / 2], ['Z', -Math.PI / 2], ['Y', Math.PI / 2]];

// Fewer segments around a curve, kept a multiple of 4 so the outline still reaches the same extremes.
const fewer = (n, min) => Math.max(min, 4 * Math.round(n / 12));

function rebuild(geometry) {
  const p = geometry.parameters;
  switch (p && geometry.type) {
    case 'RoundedBoxGeometry':
      return new THREE.BoxGeometry(p.width, p.height, p.depth); // millimetre bevels: invisible at rack distance
    case 'CylinderGeometry':
      return new THREE.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, fewer(p.radialSegments, 8), 1, p.openEnded, p.thetaStart, p.thetaLength);
    case 'SphereGeometry':
      return new THREE.SphereGeometry(p.radius, fewer(p.widthSegments, 8), fewer(p.heightSegments, 4), p.phiStart, p.phiLength, p.thetaStart, p.thetaLength);
    case 'TorusGeometry':
      if (p.tube < HAIRLINE) return DROP;
      return new THREE.TorusGeometry(p.radius, p.tube, fewer(p.radialSegments, 4), fewer(p.tubularSegments, 8), p.arc);
    case 'LatheGeometry':
      return new THREE.LatheGeometry(p.points, fewer(p.segments, 8), p.phiStart, p.phiLength);
    case 'ExtrudeGeometry':
      return new THREE.ExtrudeGeometry(p.shapes, { ...p.options, curveSegments: fewer(p.options.curveSegments ?? 12, 4), bevelSegments: Math.min(p.options.bevelSegments ?? 3, 1) });
    default:
      return null;
  }
}

function isRendered(object, root) {
  for (let node = object; node && node !== root; node = node.parent) if (!node.visible) return false;
  return true;
}

/**
 * @param {object} o
 * @param {string} o.name
 * @param {THREE.Object3D} o.template  an item (e.g. a built product); only its visible meshes are used
 * @param {THREE.Matrix4[]} o.slots    item poses in the stock's frame (origin of the template)
 * @returns {{ root, capacity, remaining, take(): boolean, refill(), dispose() }}
 */
export function createInstancedStock({ name, template, slots }) {
  const root = new THREE.Group();
  root.name = name;
  template.updateMatrixWorld(true);
  const inverse = template.matrixWorld.clone().invert();
  const parts = [];
  template.traverse((object) => {
    if (!object.isMesh || !isRendered(object, template)) return;
    const local = inverse.clone().multiply(object.matrixWorld);
    const low = stockGeometry(object.geometry);
    if (low === DROP) return;
    const mesh = new THREE.InstancedMesh(low ?? object.geometry, object.material, Math.max(1, slots.length));
    if (low) mesh.userData.ownGeometry = true;
    mesh.name = `${name} · ${object.name || 'part'}`;
    mesh.castShadow = object.castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = object.renderOrder;
    slots.forEach((slot, index) => mesh.setMatrixAt(index, slot.clone().multiply(local)));
    mesh.instanceMatrix.needsUpdate = true;
    root.add(mesh);
    parts.push(mesh);
  });
  if (!parts.length) throw new Error(`stock "${name}": the template has no visible meshes`);
  let remaining = slots.length;
  const apply = () => parts.forEach((mesh) => { mesh.count = remaining; });
  apply();
  return {
    root,
    capacity: slots.length,
    get remaining() { return remaining; },
    take() {
      if (remaining === 0) return false;
      remaining -= 1;
      apply();
      return true;
    },
    refill() {
      remaining = slots.length;
      apply();
    },
    /** Frees the instance buffers and the stock's own low-detail geometries (the rest belong to the template). */
    dispose() {
      root.removeFromParent();
      parts.forEach((mesh) => {
        if (mesh.userData.ownGeometry) mesh.geometry.dispose();
        mesh.dispose();
      });
    },
  };
}
