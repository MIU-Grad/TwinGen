/*
 * What an edit is about, read from the line itself, so it works for every generated line: the
 * chosen part's place in the specs, and the files the model may read and change.
 *
 *   readLine(folder)          → { line, stations: [{ code, name, folder, spec }] }
 *   readTarget(body, line)    → the checked target of a request (throws on anything odd)
 *   buildContext(folder, line, target, { replace })  → { choice, specs, machines, files, kit } for the
 *                                         prompt. `replace`: another kind of part (D46), so the cycle
 *                                         is open too, and the product's code can be read
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stationFolder } from '../line-builder/line-files.mjs';
import { importsOf } from '../../src/station/importRules.js';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/station/kit');
const read = (...parts) => readFileSync(path.join(...parts), 'utf8').replace(/\r\n/g, '\n');
const json = (...parts) => JSON.parse(read(...parts));

export function readLine(folder) {
  const line = json(folder, 'line/line-spec.json');
  const stations = line.stations.map(({ code, name }) => {
    const own = stationFolder(code);
    return { code, name, folder: own, spec: json(folder, own, 'spec.json') };
  });
  return { line, stations };
}

/** The names of everything the line makes, in the scene: the product, and every station's parts of it. */
export function productNames({ line, stations }) {
  const names = new Set([line.product.id]);
  stations.forEach(({ spec }) => spec.products.forEach((product) => {
    names.add(product.id);
    (product.parts ?? []).forEach((part) => names.add(part.id));
  }));
  return [...names];
}

const shortText = (value, limit = 120) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').slice(0, limit) : null);
const numbers = (value, length) => (Array.isArray(value) && value.length === length && value.every(Number.isFinite) ? value.map((one) => Number(one.toFixed(4))) : null);

/** What the page says was clicked. Only its shape is trusted: what it means is looked up in the line. */
export function readTarget(body, { stations }) {
  const steps = body?.path;
  if (!Array.isArray(steps) || steps.length > 40 || !steps.every((step) => typeof step?.name === 'string' && step.name.length <= 120 && Number.isInteger(step.index) && step.index >= 0)) throw new Error('No part is chosen.');
  const station = stations.find((item) => item.folder === body.station) ?? null;
  const product = Boolean(body.product);
  if (!station && !product) throw new Error("The belts between stations are built by the program, so they can't be edited here.");
  if (product && !steps.length) throw new Error('No part is chosen.');
  const ids = new Set(station?.spec.equipment.map((equipment) => equipment.id));
  return {
    station: product ? null : station.folder,
    product,
    path: steps.map(({ name, index }) => ({ name, index })),
    all: Boolean(body.all),
    // The machine: the spec's, else the outermost object of the station the part belongs to.
    machine: product ? null : steps.findLast((step) => ids.has(step.name))?.name ?? steps[0]?.name ?? null,
    name: shortText(body.name) ?? steps.at(-1)?.name ?? station.name,
    size: numbers(body.size, 3),
    count: Number.isInteger(body.count) && body.count > 0 ? body.count : 1,
    meshes: (Array.isArray(body.meshes) ? body.meshes : []).slice(0, 24).map((mesh) => ({
      name: shortText(mesh?.name, 80),
      size: numbers(mesh?.size, 3),
      color: shortText(mesh?.color, 9),
      metalness: Number.isFinite(mesh?.metalness) ? mesh.metalness : undefined,
      roughness: Number.isFinite(mesh?.roughness) ? mesh.roughness : undefined,
    })),
  };
}

/** The kit files behind these builder names ('createTable' → 'Equipment.js'). */
function kitFiles(builders) {
  const wanted = new Set(['Geometry.js', 'Materials.js']);
  const sources = readdirSync(KIT).filter((file) => file.endsWith('.js') && !file.endsWith('.test.js')).map((file) => ({ file, source: read(KIT, file) }));
  builders.forEach((name) => sources.forEach(({ file, source }) => { if (new RegExp(`^export function ${name}\\b`, 'm').test(source)) wanted.add(file); }));
  return sources.filter(({ file }) => wanted.has(file)).map(({ file, source }) => ({ name: file, text: source }));
}

export function buildContext(folder, { line, stations }, target, { replace = false } = {}) {
  const station = stations.find((item) => item.folder === target.station) ?? null;
  const equipment = station?.spec.equipment ?? [];
  const own = target.product ? 'product' : target.station;
  const files = readdirSync(path.join(folder, own))
    .filter((name) => (name.endsWith('.js') && (replace || name !== 'manifest.js')) || name === 'PRODUCT.md')
    .map((name) => ({ name: `${own}/${name}`, text: read(folder, own, name), locked: !replace && /Cycle\.js$/.test(name) }));
  if (!target.product && existsSync(path.join(folder, 'product/PRODUCT.md'))) files.push({ name: 'product/PRODUCT.md', text: read(folder, 'product/PRODUCT.md'), locked: true });
  if (replace) files.push({ name: 'product/index.js', text: read(folder, 'product/index.js'), locked: true });

  const chosen = equipment.findIndex((item) => item.id === target.machine);
  const machines = target.path.length && chosen >= 0 ? [equipment[chosen]] : equipment;
  // A machine the spec doesn't name may be drawn by any kit file the station uses.
  const builders = chosen >= 0 || !target.path.length ? machines.map((item) => item.kit).filter(Boolean) : [];
  const kit = kitFiles(replace ? [...builders, 'queuePickPlace', 'queueToolMove'] : builders);
  if (!builders.length && chosen < 0 && !target.product) {
    const imported = new Set(files.filter((file) => !file.locked).flatMap((file) => importsOf(file.text)).filter((name) => name.includes('/kit/')).map((name) => path.basename(name)));
    [...imported].filter((name) => !kit.some((file) => file.name === name) && !/^(Station|Ports|StepSequencer|Motion|PickPlace)/.test(name)).forEach((name) => kit.push({ name, text: read(KIT, name) }));
  }

  const specs = target.product
    ? [
      { doc: 'line', path: '/product', value: line.product },
      ...stations.flatMap((item) => item.spec.products.map((product, index) => ({ doc: item.folder, path: `/products/${index}`, value: product }))),
    ]
    : chosen >= 0 && target.path.length
      ? [{ doc: target.station, path: `/equipment/${chosen}`, value: equipment[chosen] }]
      : [{ doc: target.station, path: '/equipment', value: equipment }];

  // Where the product's parts lie in this station, for a table or tray that moves.
  station?.spec.products.forEach((product, index) => specs.push({ doc: target.station, path: `/products/${index}/parts`, value: (product.parts ?? []).map(({ id, start, end }) => ({ id, start, end })) }));

  return {
    choice: {
      line: line.meta.name,
      station: station ? `${station.code} ${station.name}` : 'every station (the product)',
      machine: target.product ? `the product, ${line.product.name}` : equipment[chosen]?.name ?? target.machine ?? 'the whole station',
      chosen: target.all && target.count > 1 ? `all ${target.count} parts named "${target.path.at(-1).name}" side by side` : target.name,
      pathInScene: target.path.map((step) => step.name).join(' › ') || '(the whole station)',
      ...(target.all || target.count < 2 ? {} : { note: `there are ${target.count} parts of this name side by side; only number ${target.path.at(-1).index + 1} is meant` }),
      sizeNow: target.size ? `${target.size.join(' × ')} m (x × y × z, as it stands in the line)` : undefined,
      drawnAs: target.meshes,
    },
    specs,
    machines: equipment.map(({ id, name, position, size }, index) => ({ id, name, specPath: `/equipment/${index}`, position, size })),
    files,
    kit,
  };
}
