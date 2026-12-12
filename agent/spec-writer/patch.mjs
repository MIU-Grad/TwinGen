/*
 * Spec patches and before/after (D12). The spec writer changes a spec with JSON Patch operations
 * (add, remove, replace; RFC 6902); plain code applies them and lists what changed in words.
 *
 *   applyPatch(document, operations) → { document, errors }   (the input is never modified)
 *   diffSpecs(before, after)         → [{ path, label, before, after, kind }]
 *   describeChanges(changes)         → ['Cycle time › Target: 12 → 10', …]
 */

/** '/a/b~1c' → ['a', 'b/c']. */
export function parsePointer(pointer) {
  if (pointer === '') return [];
  if (typeof pointer !== 'string' || !pointer.startsWith('/')) throw new Error(`'${pointer}' is not a JSON Pointer`);
  return pointer.slice(1).split('/').map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~'));
}

export function toPointer(keys) {
  return keys.map((key) => `/${String(key).replaceAll('~', '~0').replaceAll('/', '~1')}`).join('');
}

const isIndex = (key) => /^(0|[1-9][0-9]*)$/.test(key);

function applyOne(root, operation) {
  if (!operation || typeof operation !== 'object') throw new Error('an operation must be an object');
  const { op, path, value } = operation;
  if (!['add', 'remove', 'replace'].includes(op)) throw new Error(`op '${op}' is not one of add, remove, replace`);
  const keys = parsePointer(path);
  if (keys.length === 0) throw new Error('the whole spec cannot be replaced by a patch');
  if (op !== 'remove' && value === undefined) throw new Error(`${op} ${path} needs a value`);
  const last = keys.at(-1);
  let parent = root;
  for (const key of keys.slice(0, -1)) {
    const next = Array.isArray(parent) ? (isIndex(key) ? parent[Number(key)] : undefined) : parent?.[key];
    if (next === null || typeof next !== 'object') throw new Error(`${path}: '${key}' does not exist`);
    parent = next;
  }
  const copy = value === undefined ? undefined : structuredClone(value);
  if (Array.isArray(parent)) {
    if (op === 'add') {
      if (last === '-') parent.push(copy);
      else if (isIndex(last) && Number(last) <= parent.length) parent.splice(Number(last), 0, copy);
      else throw new Error(`${path}: index '${last}' is out of range`);
      return;
    }
    if (!isIndex(last) || Number(last) >= parent.length) throw new Error(`${path}: index '${last}' does not exist`);
    if (op === 'remove') parent.splice(Number(last), 1);
    else parent[Number(last)] = copy;
    return;
  }
  if (parent === null || typeof parent !== 'object') throw new Error(`${path}: the parent is not an object`);
  if (op !== 'add' && !Object.hasOwn(parent, last)) throw new Error(`${path} does not exist`);
  if (op === 'remove') delete parent[last];
  else parent[last] = copy;
}

/**
 * Applies the operations in order to a copy. Stops at the first one that fails: the result is
 * then the unchanged input, and `errors` says which operation failed and why.
 */
export function applyPatch(document, operations) {
  if (!Array.isArray(operations)) return { document, errors: ['the patch must be a list of operations'] };
  const result = structuredClone(document);
  for (const [i, operation] of operations.entries()) {
    try {
      applyOne(result, operation);
    } catch (error) {
      return { document, errors: [`operation ${i + 1} (${operation?.op} ${operation?.path}): ${error.message}`] };
    }
  }
  return { document: result, errors: [] };
}

// ---- Before / after ------------------------------------------------------------------------------

/** The field a list item is known by, so items are matched by identity, not position. */
function itemKey(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  for (const field of ['id', 'key', 'phase', 'label']) if (typeof item[field] === 'string') return `${field}:${item[field]}`;
  return null;
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Leaf-level differences. Lists of items with ids (equipment, parts, steps, criteria…) are matched
 * by id, so inserting one step shows as one added step, not as every later step changed. Lists of
 * plain values (a position, a size, a list of texts) count as one value.
 */
export function diffSpecs(before, after, keys = [], changes = []) {
  const path = () => toPointer(keys);
  if (Array.isArray(before) && Array.isArray(after) && [...before, ...after].every((item) => itemKey(item))) {
    const beforeByKey = new Map(before.map((item, i) => [itemKey(item), i]));
    const afterKeys = new Set(after.map(itemKey));
    after.forEach((item, i) => {
      const key = itemKey(item);
      if (!beforeByKey.has(key)) changes.push({ kind: 'added', path: toPointer([...keys, i]), keys: [...keys, i], before: undefined, after: item });
      else diffSpecs(before[beforeByKey.get(key)], item, [...keys, i], changes);
    });
    before.forEach((item, i) => {
      if (!afterKeys.has(itemKey(item))) changes.push({ kind: 'removed', path: toPointer([...keys, i]), keys: [...keys, i], before: item, after: undefined, inBefore: true });
    });
    return changes;
  }
  // Lists of objects without ids, and lists of texts (details, labels): entry by entry, so a
  // changed line shows as that line. Number lists (a position, a size) stay one value.
  const texts = (list) => list.length > 0 && list.every((item) => typeof item === 'string');
  if (Array.isArray(before) && Array.isArray(after) && (before.some(isObject) || (texts(before) && texts(after)))) {
    const length = Math.max(before.length, after.length);
    for (let i = 0; i < length; i += 1) {
      if (i >= after.length) changes.push({ kind: 'removed', path: toPointer([...keys, i]), keys: [...keys, i], before: before[i], after: undefined, inBefore: true });
      else if (i >= before.length) changes.push({ kind: 'added', path: toPointer([...keys, i]), keys: [...keys, i], before: undefined, after: after[i] });
      else diffSpecs(before[i], after[i], [...keys, i], changes);
    }
    return changes;
  }
  if (isObject(before) && isObject(after)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (!(key in after)) changes.push({ kind: 'removed', path: toPointer([...keys, key]), keys: [...keys, key], before: before[key], after: undefined });
      else if (!(key in before)) changes.push({ kind: 'added', path: toPointer([...keys, key]), keys: [...keys, key], before: undefined, after: after[key] });
      else diffSpecs(before[key], after[key], [...keys, key], changes);
    }
    return changes;
  }
  if (JSON.stringify(before) !== JSON.stringify(after)) changes.push({ kind: 'changed', path: path(), keys: [...keys], before, after });
  return changes;
}

const SECTION_NAMES = {
  meta: 'Station', layout: 'Layout', products: 'Products', equipment: 'Equipment', process: 'Process',
  states: 'States', connections: 'Connections', kpis: 'KPIs', acceptance: 'Acceptance',
  simulation: 'Simulation', assumptions: 'Assumptions', recipes: 'Recipes', steps: 'Steps',
};

/** 'gripWidth' → 'Grip width'. */
export function words(key) {
  const text = String(key).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A readable name for a path, using item names where they exist: 'Steps › Pick label › Duration'. */
export function labelFor(spec, keys) {
  const parts = [];
  let node = spec;
  keys.forEach((key) => {
    const next = node?.[key];
    if (Array.isArray(node)) {
      const name = next?.name ?? next?.id ?? next?.label ?? next?.key ?? next?.phase;
      parts.push(typeof name === 'string' ? name : `#${Number(key) + 1}`);
    } else {
      parts.push(SECTION_NAMES[key] ?? words(key));
    }
    node = next;
  });
  return parts.join(' › ');
}

function short(value) {
  if (value === undefined) return '—';
  if (typeof value === 'number') return String(Math.round(value * 10000) / 10000);
  if (typeof value === 'string') return value.length > 90 ? `"${value.slice(0, 87)}…"` : `"${value}"`;
  if (Array.isArray(value) && value.every((item) => typeof item === 'number')) return `[${value.map(short).join(', ')}]`;
  const text = JSON.stringify(value);
  return text.length > 90 ? `${text.slice(0, 87)}…` : text;
}

/** Before/after lines for the user, labelled from the spec each side was in. */
export function describeChanges(changes, before, after) {
  return changes.map((change) => {
    const label = labelFor(change.inBefore ? before : after, change.keys);
    if (change.kind === 'added') return `Added: ${label}${isObject(change.after) ? '' : ` = ${short(change.after)}`}`;
    if (change.kind === 'removed') return `Removed: ${label}${isObject(change.before) ? '' : ` (was ${short(change.before)})`}`;
    return `${label}: ${short(change.before)} → ${short(change.after)}`;
  });
}
