/*
 * What an edit changed in the 3D line, mesh by mesh, and whether it may (D46, section 27): plain
 * functions on two built lines, the one before the edit and the one after it.
 *
 *   snapshot(root, { stationRoots, folders, products })  → Map(key → { where, shape, material, pose })
 *   compare(before, after)      → [{ key, where, what: ['shape', 'material', 'position', 'added', 'removed'] }]
 *   scopeOf(where, target)      → 'part' | 'machine' | 'also' | 'outside'
 *   targetOf(request)           → the target, with its parts ready to compare
 *
 * `where` is { station, path: [{ name, index }], product }: the station's folder, the named
 * objects from the station down to the mesh (index counts objects of one name side by side, as
 * the page does), and whether it is part of what the line makes.
 */
import * as THREE from 'three';

const round = (value, digits) => Number(value.toFixed(digits)) || 0;
const shapes = new WeakMap();

/** A geometry's shape as a short text: the same for two builds of the same thing. */
function shapeOf(geometry) {
  if (!shapes.has(geometry)) {
    const { position } = geometry.attributes;
    let sum = 0;
    if (position) for (let i = 0; i < position.array.length; i += 1) sum = (sum * 31 + Math.round(position.array[i] * 1e5)) % 2147483647;
    shapes.set(geometry, `${position?.count ?? 0}/${geometry.index?.count ?? 0}/${sum}`);
  }
  return shapes.get(geometry);
}

const FINISH = ['metalness', 'roughness', 'opacity', 'emissiveIntensity', 'clearcoat', 'transmission'];

function finishOf(material) {
  return (Array.isArray(material) ? material : [material]).map((one) => [
    one.type,
    one.color?.getHexString(),
    one.emissive?.getHexString(),
    one.transparent,
    one.visible,
    one.wireframe,
    Boolean(one.map),
    ...FINISH.map((key) => (one[key] == null ? '' : round(one[key], 3))),
  ].join(',')).join('|');
}

function isShown(object, root) {
  for (let node = object; node && node !== root.parent; node = node.parent) if (!node.visible) return false;
  return true;
}

export function snapshot(root, { stationRoots, folders, products }) {
  root.updateMatrixWorld(true);
  const found = new Map();
  const toLine = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const matrix = new THREE.Matrix4();
  const visit = (object, where) => {
    if (object.isMesh && object.geometry) {
      const key = `${where.station ?? 'line'}/${where.path.map(({ name, index }) => `${name}#${index}`).join('/')}`;
      const pose = matrix.multiplyMatrices(toLine, object.matrixWorld).elements.map((value) => round(value, 4));
      found.set(key, { where, shape: shapeOf(object.geometry), material: `${finishOf(object.material)},${isShown(object, root)}`, pose });
    }
    const counts = {};
    object.children.forEach((child) => {
      counts[child.name] = (counts[child.name] ?? -1) + 1;
      const at = object === root ? stationRoots.indexOf(child) : -1;
      visit(child, at >= 0
        ? { station: folders[at], path: [], product: false }
        : { station: where.station, path: [...where.path, { name: child.name, index: counts[child.name] }], product: where.product || products.has(child.name) });
    });
  };
  visit(root, { station: null, path: [], product: false });
  return found;
}

const moved = (a, b) => a.some((value, index) => Math.abs(value - b[index]) > 0.0006);

export function compare(before, after) {
  const changes = [];
  before.forEach((old, key) => {
    const now = after.get(key);
    if (!now) {
      changes.push({ key, where: old.where, what: ['removed'] });
      return;
    }
    const what = [
      old.shape !== now.shape && 'shape',
      old.material !== now.material && 'material',
      moved(old.pose, now.pose) && 'position',
    ].filter(Boolean);
    if (what.length) changes.push({ key, where: now.where, what });
  });
  after.forEach((now, key) => { if (!before.has(key)) changes.push({ key, where: now.where, what: ['added'] }); });
  return changes;
}

/**
 * The target in a request. `machine` is the name of the machine the part belongs to (the part
 * itself when it is one), `also` other machines of the station the edit says it must change too.
 */
export const targetOf = ({ station = null, path = [], all = false, product = false, belt = false, machine = null, also = [] }) => ({ station, path, all, product, belt, machine, also });

export function scopeOf({ station, path, product }, target) {
  // Between the stations there are only their belts, and products riding on them.
  if (target.belt) return station === null && !product ? 'part' : 'outside';
  if (target.product) {
    // Only product files can change then, so anything else that did is drawn by them too (the
    // spare axles in a tray).
    if (!product) return 'also';
    const name = target.path.at(-1)?.name;
    return path.some((step) => step.name === name) ? 'part' : 'machine';
  }
  if (station !== target.station || product) return 'outside';
  const inPart = target.path.every((step, at) => path[at]?.name === step.name
    && (path[at].index === step.index || (target.all && at === target.path.length - 1)));
  if (inPart) return 'part';
  const under = (name) => path.some((step) => step.name === name);
  if (under(target.machine)) return 'machine';
  return target.also.some(under) ? 'also' : 'outside';
}
