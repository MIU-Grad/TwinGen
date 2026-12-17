/*
 * A reply of the model turned into files, and everything about it that can be checked without
 * building the line (D46, section 27): which files and spec fields it may touch, that each edit
 * fits its file, the import rules, code an edit has no use for, and the spec's own checks.
 *
 *   applyReply(folder, line, targets, context, reply) → { files, specs, lines, problems }
 *
 * `targets`: the chosen part, or a list of them.
 * `files` and `specs` go to LineVersions.propose; `lines` say what changed in the spec, in words.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { applyPatch, describeChanges, diffSpecs } from '../spec-writer/patch.mjs';
import { validateSpec } from '../../src/spec/validateSpec.js';
import { validateLineSpec } from '../../src/spec/validateLineSpec.js';
import { changedBelt } from '../line-builder/line-files.mjs';
import { importProblems } from '../../src/station/importRules.js';
import { productDocProblems } from '../../src/station/productRules.js';

// The fields of a spec that say how something looks or where it stands. The rest is behaviour.
const MACHINE_FIELDS = /^\/equipment\/(\d+)\/((size|position|yaw|options|envelopeCenter|details)(\/|$)|tools\/\d+\/details(\/|$))/;
const PRODUCT_FIELDS = /^\/products\/\d+\/((size|description)(\/|$)|parts\/\d+\/(size|looks|details)(\/|$))/;
// Where a part of the product lies: it follows the table or tray it lies on. Whether the process
// still does the same is checked on the running line.
const PART_PLACE = /^\/products\/\d+\/parts\/\d+\/(start|end)\/at(\/|$)/;
const LINE_FIELDS = /^\/product\/(size|looks|description)(\/|$)/;
// The belts between the stations. Their speed and pitch are the pace of the line.
const BELT_FIELDS = /^\/belt\/(width|looks)(\/|$)/;
const BELT_RAIL = 0.03; // LineConveyor.js: the side rails outside the belt

/** What an edit that changes looks never needs: the page, the network, timers, code made of text. */
const NO_USE = /\b(process|globalThis|window|document|self|eval|Function|fetch|XMLHttpRequest|WebSocket|EventSource|Worker|localStorage|sessionStorage|indexedDB|navigator|location|postMessage|setTimeout|setInterval|requestAnimationFrame|Date|performance|__proto__|constructor\s*\[|\w*Loader)\b|\bimport\s*\(|\bMath\.random\b/g;
const withoutComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const uses = (source) => (withoutComments(source).match(NO_USE) ?? []).reduce((counts, word) => counts.set(word, (counts.get(word) ?? 0) + 1), new Map());

const problemKey = ({ path: at, message }) => `${at}: ${message}`;
const newProblems = (before, after) => {
  const known = new Set(before.map(problemKey));
  return after.map(problemKey).filter((problem) => !known.has(problem));
};
const asText = (value) => `${JSON.stringify(value, null, 2)}\n`;
const occurrences = (source, part) => source.split(part).length - 1;

/** What is wrong with a changed code file, by its text alone. */
export function codeProblems(file, before, source) {
  const had = uses(before);
  const extra = [...uses(source)].filter(([word, count]) => count > (had.get(word) ?? 0)).map(([word]) => word);
  return [
    ...importProblems(`src/station/generated/line/${file}`, source).map((problem) => `${file} ${problem}`),
    ...(extra.length ? [`${file}: a part of a machine has no use for ${extra.join(', ')}`] : []),
  ];
}

/** One text edit on a file: the new text, or null with the reason in `problems`. */
export function editText(file, source, { old, new: text }, problems) {
  const found = old ? occurrences(source, old) : 0;
  if (found === 1) return source.replace(old, () => text);
  problems.push(`${file}: the "old" text ${found ? `occurs ${found} times` : "doesn't occur in the file"} (it must be copied exactly and occur once): ${JSON.stringify(old.slice(0, 120))}`);
  return null;
}

/** A changed station spec as the files it is kept in, with what changed in words. */
export function packStationSpec(folder, doc, before, changed, problems) {
  const changes = diffSpecs(before, changed);
  if (!changes.length) return { files: {}, specs: {}, lines: [] };
  problems.push(...newProblems(validateSpec(before).errors, validateSpec(changed).errors).map((problem) => `The spec of ${doc} is no longer right: ${problem}`));
  const after = structuredClone(changed);
  const lines = describeChanges(changes, before, after);
  after.meta.revision += 1;
  // The line keeps its own copy of each station's spec, under the id it was approved with.
  const copy = `line/stations/${doc}.json`;
  const kept = JSON.parse(readFileSync(path.join(folder, copy), 'utf8'));
  return {
    files: { [`${doc}/spec.json`]: asText(after) },
    specs: { [copy]: asText({ ...after, meta: { ...after.meta, id: kept.meta.id, notes: kept.meta.notes } }) },
    lines,
  };
}

/** What is wrong with the size of the belts between the stations, for this line. */
function beltProblems({ belt, layout, product }) {
  const widest = layout.template === 'straight' ? Infinity : 2 * (layout.radius - BELT_RAIL);
  return [
    ...(belt.width >= widest ? [`The belts between the stations can't be ${belt.width} m wide: they would close up in the curves (less than ${widest.toFixed(2)} m)`] : []),
    ...(belt.width < product.size[2] ? [`The belts between the stations can't be ${belt.width} m wide: the product is ${product.size[2]} m wide`] : []),
  ];
}

const readText = (...parts) => readFileSync(path.join(...parts), 'utf8').replace(/\r\n/g, '\n');

function applyEdits(targets, context, edits, problems) {
  const files = new Map();
  edits.forEach(({ file, old, new: text }) => {
    const known = context.files.find((item) => item.name === file);
    if (!known) problems.push(`"${file}" is not one of the files you were given`);
    else if (known.locked) problems.push(`${file} is read-only: it runs the process`);
    else {
      const edited = editText(file, files.get(file) ?? known.text, { old, new: text }, problems);
      if (edited != null) files.set(file, edited);
    }
  });
  files.forEach((source, file) => {
    const before = context.files.find((item) => item.name === file).text;
    if (source === before) files.delete(file);
    if (!file.endsWith('.js')) return;
    problems.push(...codeProblems(file, before, source));
  });
  if (targets.some((target) => target.product)) {
    const text = (name) => files.get(name) ?? context.files.find((item) => item.name === name)?.text ?? null;
    const before = context.files.find((item) => item.name === 'product/PRODUCT.md')?.text ?? null;
    const was = productDocProblems(before, context.files.find((item) => item.name === 'product/index.js')?.text ?? '');
    problems.push(...productDocProblems(text('product/PRODUCT.md'), text('product/index.js') ?? '').filter((problem) => !was.includes(problem)));
  }
  return Object.fromEntries(files);
}

/** Is this spec field one this edit may change? */
function mayChange(target, station, doc, pointer) {
  if (target.belt) return doc === 'line' && BELT_FIELDS.test(pointer);
  if (target.product) return doc === 'line' ? LINE_FIELDS.test(pointer) : PRODUCT_FIELDS.test(pointer);
  if (doc !== target.station) return false;
  if (PART_PLACE.test(pointer)) return true;
  const match = pointer.match(MACHINE_FIELDS);
  const id = match && station.spec.equipment[Number(match[1])]?.id;
  return Boolean(id) && (!target.path.length || id === target.machine || target.also.includes(id));
}

export function applyReply(folder, line, chosen, context, reply) {
  const problems = [];
  const targets = [chosen].flat();
  const stationOf = (target) => line.stations.find((item) => item.folder === target.station) ?? null;
  const unknown = targets.some((target) => target.product) ? [] : reply.also.filter((id) => !targets.some((target) => stationOf(target)?.spec.equipment.some((item) => item.id === id)));
  if (unknown.length) problems.push(`"also" names ${unknown.join(', ')}, which is not a machine of this station`);
  const files = applyEdits(targets, context, reply.edits, problems);
  const specs = {};
  const lines = [];

  new Set(reply.spec.map((operation) => operation.doc)).forEach((doc) => {
    const operations = reply.spec.filter((operation) => operation.doc === doc);
    const refused = operations.filter((operation) => !targets.some((target) => mayChange(target, stationOf(target), doc, operation.path)));
    if (refused.length) {
      problems.push(`The spec patch may not change ${refused.map((operation) => `${doc}${operation.path}`).join(', ')} (only fields about looks and place, of the chosen machine and of the machines whose id is in "also"; of the belts between stations only /belt/width and /belt/looks)`);
      return;
    }
    const owner = line.stations.find((item) => item.folder === doc);
    const before = doc === 'line' ? line.line : owner.spec;
    const { document: after, errors } = applyPatch(before, operations.map(({ op, path: at, value }) => ({ op, path: at, value })));
    if (errors.length) {
      problems.push(...errors.map((error) => `The spec patch on ${doc} doesn't apply: ${error}`));
      return;
    }
    if (doc !== 'line') {
      const packed = packStationSpec(folder, doc, before, after, problems);
      Object.assign(files, packed.files);
      Object.assign(specs, packed.specs);
      lines.push(...packed.lines.map((text) => (targets.length > 1 ? `${owner.code}: ${text}` : text)));
      return;
    }
    const changes = diffSpecs(before, after);
    if (!changes.length) return;
    problems.push(...newProblems(validateLineSpec(before).errors, validateLineSpec(after).errors).map((problem) => `The spec of ${doc} is no longer right: ${problem}`));
    lines.push(...describeChanges(changes, before, after));
    after.meta.revision += 1;
    specs['line/line-spec.json'] = asText(after);
    if (JSON.stringify(after.belt) === JSON.stringify(before.belt)) return;
    problems.push(...beltProblems(after));
    const { manifest, data } = changedBelt({ manifest: readText(folder, 'line/manifest.js'), data: readText(folder, 'line/line.json') }, after.belt);
    specs['line/manifest.js'] = manifest;
    specs['line/line.json'] = data;
  });
  if (!problems.length && !specs['line/manifest.js'] && !Object.keys(files).some((name) => name.endsWith('.js'))) problems.push('No code changed, so the 3D view would look the same');
  return { files, specs, lines, problems };
}
