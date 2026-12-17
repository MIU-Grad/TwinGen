/*
 * What a clicked object is, in the words of the line: the levels from its station down to the
 * part itself, and the spec entry it belongs to. The handbook's naming rule makes this possible:
 * every mesh is named, and the spec's ids are the names of its equipment, tools and products.
 *
 *   partPath(object, { root, stations }) → null when the object isn't in `root`, else
 *   {
 *     place      'station' | 'line' (a belt between stations, built by the program)
 *     station    the entry of `stations` it is in, or null
 *                such a belt has one level: it can only be chosen whole
 *     levels     [{ object, id, name, kind, alike }], outermost first. kind: station, equipment,
 *                tool, product or part; alike: the objects beside it with the same name, itself
 *                included (the six legs of a belt)
 *     entry      the spec entry of the innermost level that has one, or null
 *     product    true when it belongs to what the line makes (every station shares it)
 *   }
 *
 *   stepsTo(object, { root, stations }) and objectAt(top, path): the same part in another version
 *
 * `stations`: [{ root, code, name, spec }], in line order. Plain code, tested in Node.
 */

/** Names the program or a builder gave to code, as words: 'StackLight' → 'Stack light'. */
function inWords(name) {
  const spaced = name.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z][a-z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`);
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Every id of a station's spec that names an object in its scene → { kind, entry }. */
export function specObjects(spec) {
  const found = new Map();
  (spec?.equipment ?? []).forEach((equipment) => {
    found.set(equipment.id, { kind: 'equipment', entry: equipment });
    (equipment.tools ?? []).forEach((tool) => found.set(tool.id, { kind: 'tool', entry: tool }));
  });
  (spec?.products ?? []).forEach((product) => {
    found.set(product.id, { kind: 'product', entry: product });
    (product.parts ?? []).forEach((part) => found.set(part.id, { kind: 'product', entry: part }));
  });
  return found;
}

/**
 * Where an object is, by names: the station it is in (its root, or null) and the steps down to it,
 * [{ name, index }], index counting the objects of one name beside each other. The same steps lead
 * to the same part in another version of the line; objectAt() follows them.
 */
export function stepsTo(object, { root, stations }) {
  const path = [];
  let node = object;
  while (node && node !== root && !stations.some((station) => station.root === node)) {
    path.unshift({ name: node.name, index: node.parent.children.filter((other) => other.name === node.name).indexOf(node) });
    node = node.parent;
  }
  return { station: stations.find((station) => station.root === node) ?? null, path };
}

export function objectAt(top, path) {
  return path.reduce((node, { name, index }) => node?.children.filter((child) => child.name === name)[index] ?? null, top);
}

export function partPath(object, { root, stations }) {
  const chain = [];
  let node = object;
  while (node && node !== root) {
    chain.unshift(node);
    node = node.parent;
  }
  if (!node || !chain.length) return null;

  const station = stations.find((item) => item.root === chain[0]) ?? null;
  // On a belt between stations a product hangs from the line itself: any station's spec names it.
  const specs = station ? [specObjects(station.spec)] : stations.map((item) => specObjects(item.spec));
  const lookUp = (name) => specs.map((ids) => ids.get(name)).find((found) => found && (station || found.kind === 'product'));

  let entry = null;
  let product = false;
  const levels = chain.filter((item) => item.name).map((item) => {
    if (station && item === station.root) return { object: item, id: item.name, name: `${station.code} ${station.name}`, kind: 'station', alike: [item] };
    const known = lookUp(item.name);
    if (known) entry = known.entry;
    if (known?.kind === 'product') product = true;
    return {
      object: item,
      id: item.name,
      name: known?.entry.name ?? inWords(item.name),
      kind: known?.kind ?? 'part',
      alike: item.parent.children.filter((other) => other.name === item.name),
    };
  });
  // A belt between stations is one thing: the program builds all of it from the line spec.
  if (!station && !product) return { place: 'line', station, levels: [{ ...levels[0], name: 'Belt between stations', kind: 'equipment' }], entry, product };
  // A robot's joint groups between the machine and its tool (J1 › J2 › … › Tool) say nothing to a
  // user pointing at the tool, so they are left out. Clicking an arm link still shows its joint.
  const lastKnown = levels.findLastIndex((level) => level.kind !== 'part');
  const told = levels.filter((level, index) => level.kind !== 'part' || index > lastKnown);
  return { place: 'station', station, levels: told, entry, product };
}
