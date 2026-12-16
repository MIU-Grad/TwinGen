/*
 * The spec writer's system prompt (D16, D27): SPEC_WRITER.md with the format, the kit, a worked
 * example and the stations that exist filled in. Built from the repo's own files every time, so
 * it never goes stale when the schema, the handbook or the example spec changes.
 *
 *   specWriterPrompt({ root })       → the system prompt (same text for every model and provider)
 *   lineSpecWriterPrompt({ root })   → the line spec writer's (LINE_SPEC_WRITER.md, step 1.3): the
 *                                      line spec format, the example line and the line topics
 *   existingStations({ root })       → { ids: Set, withSpecs: [{ id, code, name, arrives, leaves }] }
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECKLIST, LINE_CHECKLIST } from '../clarifier/checklist.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const REPO = path.resolve(HERE, '../..');

/** The worked example: ST2, approved, rebuilt by the pilot from this spec alone (section 21). */
export const EXAMPLE_SPEC = 'src/station/printer-line/st2-frame/spec.json';

/**
 * Handbook sections the spec writer needs: what the kit can build, its sizes, reach and timings,
 * and how the builder reads a spec. Left out: the code-level sections (files, manifest, the
 * sequencer, the example station's code), which only the builder needs.
 */
export const HANDBOOK_SECTIONS = ['2', '3.5', '4', '5', '7', '8', '10', '11', '12'];

/** The handbook's sections by number ('2', '3.5', …): heading line plus body. */
export function handbookSections(text) {
  const sections = new Map();
  let current = null;
  for (const line of text.split('\n')) {
    const heading = line.match(/^(##|###) (\d+(?:\.\d+)?)\.? /);
    if (heading) {
      current = heading[2];
      sections.set(current, []);
    } else if (/^## /.test(line)) {
      current = null;
    }
    if (current) sections.get(current).push(line);
  }
  // A '## n' section holds its '### n.m' subsections too.
  const result = new Map();
  for (const [number, lines] of sections) {
    const children = [...sections.keys()].filter((key) => key.startsWith(`${number}.`));
    result.set(number, [...lines, ...children.flatMap((key) => sections.get(key))].join('\n').trim());
  }
  return result;
}

function walk(folder, found = []) {
  for (const name of readdirSync(folder)) {
    const file = path.join(folder, name);
    // drafts/: versions of a line being edited (agent/editor/versions.mjs), not stations of their own.
    if (name === 'drafts') continue;
    if (statSync(file).isDirectory()) walk(file, found);
    else found.push(file);
  }
  return found;
}

/** Every station id in use (manifests and specs), and the approved specs a new station may join. */
export function existingStations({ root = REPO } = {}) {
  const ids = new Set();
  const withSpecs = [];
  for (const file of walk(path.join(root, 'src/station'))) {
    const name = path.basename(file);
    if (name === 'manifest.js' || name === 'PrinterStationManifest.js') {
      for (const match of readFileSync(file, 'utf8').matchAll(/\bid:\s*'([a-z0-9][a-z0-9-]*)'/g)) ids.add(match[1]);
    }
    if (name !== 'spec.json') continue;
    let spec;
    try {
      spec = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    if (!spec?.meta?.id) continue;
    ids.add(spec.meta.id);
    if (spec.meta.status !== 'approved' || file.includes(`${path.sep}generated${path.sep}`)) continue;
    const product = spec.products?.[0];
    withSpecs.push({
      id: spec.meta.id,
      code: spec.meta.code,
      name: spec.meta.name,
      line: spec.meta.line?.name ?? null,
      product: product?.name,
      arrives: product?.arrives?.stage,
      leaves: product?.leaves?.stage,
      interface: spec.connections?.interface?.kind,
      height: spec.connections?.interface?.height,
    });
  }
  withSpecs.sort((a, b) => a.id.localeCompare(b.id));
  return { ids, withSpecs };
}

/** The example line spec (EX4, three puck presses in an L). */
export const EXAMPLE_LINE_SPEC = 'src/station/examples/line-demo/line/line-spec.json';

/** The checklist topics with the spec fields each fills, so the writer knows where each goes. */
export function topicFieldsText(checklist = CHECKLIST) {
  return checklist.map((topic) => `- \`${topic.id}\` (${topic.title}): ${topic.fills.map((field) => `\`${field}\``).join(', ')}`).join('\n');
}

export function stationsText(stations) {
  if (!stations.withSpecs.length) return '(none yet)';
  return stations.withSpecs.map((station) => `- \`${station.id}\` · ${station.code} ${station.name}${station.line ? ` (${station.line})` : ''}: ${station.product}; arrives as '${station.arrives}', leaves as '${station.leaves}'; ${station.interface} at ${station.height} m.`).join('\n');
}

export function specWriterPrompt({ root = REPO } = {}) {
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  const sections = handbookSections(read('src/station/kit/HANDBOOK.md'));
  const handbook = HANDBOOK_SECTIONS.map((number) => {
    const body = sections.get(number);
    if (!body) throw new Error(`the handbook has no section ${number}`);
    return body.replace(/^###? /, '### ');
  }).join('\n\n');
  const stations = existingStations({ root });
  return read('agent/spec-writer/SPEC_WRITER.md')
    .replaceAll('{{TOPIC_FIELDS}}', topicFieldsText())
    .replaceAll('{{STATIONS}}', stationsText(stations))
    .replaceAll('{{TAKEN_IDS}}', [...stations.ids].sort().map((id) => `\`${id}\``).join(', '))
    .replaceAll('{{HANDBOOK}}', handbook)
    .replaceAll('{{SCHEMA}}', JSON.stringify(JSON.parse(read('src/spec/station-spec.schema.json'))))
    .replaceAll('{{EXAMPLE}}', JSON.stringify(JSON.parse(read(EXAMPLE_SPEC))));
}

/**
 * The line spec writer's system prompt: LINE_SPEC_WRITER.md with the line topics' fields, the
 * taken ids, the line spec format and the example line filled in. Much shorter than the station
 * writer's: a line spec holds no machines, so it needs no kit handbook.
 */
export function lineSpecWriterPrompt({ root = REPO } = {}) {
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  const stations = existingStations({ root });
  return read('agent/spec-writer/LINE_SPEC_WRITER.md')
    .replaceAll('{{LINE_TOPIC_FIELDS}}', topicFieldsText(LINE_CHECKLIST))
    .replaceAll('{{TAKEN_IDS}}', [...stations.ids].sort().map((id) => `\`${id}\``).join(', '))
    .replaceAll('{{SCHEMA}}', JSON.stringify(JSON.parse(read('src/spec/line-spec.schema.json'))))
    .replaceAll('{{EXAMPLE}}', JSON.stringify(JSON.parse(read(EXAMPLE_LINE_SPEC))));
}
