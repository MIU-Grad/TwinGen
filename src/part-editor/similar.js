/*
 * Which parts of a line can be chosen together (D48): only similar ones, so that one request makes
 * sense for all of them.
 *
 *   similarKeys(path, index = last)   → the kinds a level of a partPath() is; [] when it has none
 *   findSimilar(key, { root, stations, shown })  → Map(object → its path), every part of that kind
 *   partOf(object, found)             → the object of `found` that `object` is or belongs to, or null
 *   groupAlike(found)                 → [{ path, all }], parts side by side as one choice
 *
 * Machines are similar when the same kit builder draws them, tools when the spec says they are of
 * one kind, and smaller pieces when they have the same name in similar machines. What the spec
 * doesn't say is only similar to its own name: better to miss one than to offer a wrong one. The
 * product and whole stations have no kind.
 */
import { partPath } from './partPath.js';

const BELT = 'createLineConveyor'; // what draws the belts between the stations (kit/Line.js)
const SURFACES = ['Belt', 'Curved belt'];

export function similarKeys({ place, product, station, levels }, index = levels.length - 1) {
  if (product) return [];
  // A belt between stations is chosen whole, so it also goes with the surface of another belt.
  if (place === 'line') return [`machine ${BELT}`, ...SURFACES.map((name) => `part ${BELT}//${name}`)];
  const level = levels[index];
  if (!level || level.kind === 'station') return [];
  const up = levels.slice(0, index + 1);
  const machine = up.findLast((item) => item.kind === 'equipment') ?? up.find((item) => item.kind !== 'station');
  const entry = station.spec.equipment.find((item) => item.id === machine.id);
  const custom = (item) => !item?.kind || item.kind === 'custom';
  const machineKind = entry?.kit ?? (custom(entry) ? `“${machine.id}”` : entry.kind);
  if (level === machine) return [`machine ${machineKind}`];
  const toolLevel = up.findLast((item) => item.kind === 'tool');
  const tool = toolLevel && entry?.tools?.find((item) => item.id === toolLevel.id);
  const toolKind = toolLevel ? (custom(tool) ? `“${toolLevel.id}”` : tool.kind) : '';
  if (level === toolLevel) return [`tool ${toolKind}`];
  // A tool's pieces go with those of the same tool on any machine.
  return [`part ${toolKind ? '' : machineKind}/${toolKind}/${level.id}`];
}

export function findSimilar(key, { root, stations, shown = () => true }) {
  const found = new Map();
  if (!key) return found;
  root.traverse((object) => {
    if (object === root || !object.name || object.userData.helper) return;
    const path = partPath(object, { root, stations });
    if (path?.levels.at(-1)?.object === object && similarKeys(path).includes(key) && shown(object)) found.set(object, path);
  });
  return found;
}

export function partOf(object, found) {
  for (let node = object; node; node = node.parent) if (found.has(node)) return node;
  return null;
}

export function groupAlike(found) {
  const groups = [];
  const done = new Set();
  found.forEach((path, object) => {
    if (done.has(object)) return;
    const { alike } = path.levels.at(-1);
    const all = alike.length > 1 && alike.every((item) => found.has(item));
    (all ? alike : [object]).forEach((item) => done.add(item));
    groups.push({ path, all });
  });
  return groups;
}
