/*
 * The part editor on Mock (D18, D52): no call to Claude. A saved edit is given back when the user
 * asks for exactly what was recorded on that part; any other request about how a part looks is
 * read by plain rules here (looks.mjs) and written as a small edit of the station's own code, so
 * it works on every generated line. Either way the reply goes through the same checks as a live
 * one: the edit is applied, the line is built and run beside the old one, and only the chosen part
 * may change.
 *
 * On Mock the editor understands colours ("paint it blue", "#ff8800", "from purple to pink"),
 * darker and lighter, a finish (shiny, matte), sizes ("20 % bigger", "half as tall", "5 cm wider")
 * and hiding a part. The belts between the stations take a colour or a width. The product and
 * another kind of part need a model (Subscription).
 */
import { mockSet, wait } from '../server/mock.mjs';
import { readLooks } from './looks.mjs';

const THINKING_MS = 1500;
const STATION_BUILD = /^([ \t]*)buildParts: \(\) => (build\w*\([^)]*\)),[ \t]*$/m;
const BEHAVIOUR = /\b(faster|slower|speed|quicker|cycle|time|seconds?|pick|count|capacity|order|steps?)\b/i;

const refuse = (message) => ({ output: { kind: 'refuse', message, advice: '', edits: [], spec: [], also: [] }, costUsd: 0 });
const hex = (value) => `0x${value.toString(16).padStart(6, '0')}`;
const css = (value) => `#${value.toString(16).padStart(6, '0')}`;
const round = (value) => Math.round(value * 1000) / 1000;
/** 'PlacingRobot' → 'placing robot', 'Sign panel' → 'sign panel'. */
const words = (name) => name.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
const same = (a, b) => a.trim().toLowerCase().replace(/[.!]+$/, '') === b.trim().toLowerCase().replace(/[.!]+$/, '');

const HELP = 'On Mock the editor changes how a part looks: a colour ("paint it blue", "#ff8800"), darker or lighter, shiny or matte, a size ("20 % bigger", "half as tall", "5 cm wider"), or hiding it.';
const LIVE = 'For anything else, put the part editor on Subscription on the Crew page.';

/** The look change as code that runs on the station's root, right after it is built. */
function lookCode(looks, chosen, indent) {
  const pad = (n) => `${indent}${'  '.repeat(n)}`;
  const lines = [];
  if (looks.scale) lines.push(`${pad(3)}part.scale.multiply(new THREE.Vector3(${looks.scale.join(', ')}));`);
  if (looks.hide) lines.push(`${pad(3)}part.visible = false;`);
  const material = [
    looks.colour != null && `material.color?.set(${hex(looks.colour)});`,
    looks.shade && `material.color?.offsetHSL(0, 0, ${looks.shade});`,
    looks.finish && `if ('metalness' in material) Object.assign(material, ${JSON.stringify(looks.finish).replace(/"(\w+)":/g, '$1: ')});`,
  ].filter(Boolean);
  if (material.length) {
    lines.push(
      `${pad(3)}part.traverse((mesh) => {`,
      `${pad(4)}if (!mesh.isMesh) return;`,
      `${pad(4)}mesh.material = Array.isArray(mesh.material) ? mesh.material.map((one) => one.clone()) : mesh.material.clone();`,
      `${pad(4)}[mesh.material].flat().forEach((material) => {`,
      ...material.map((line) => `${pad(5)}${line}`),
      `${pad(4)}});`,
      `${pad(3)}});`,
    );
  }
  return [
    `${pad(1)}const chosen = ${JSON.stringify(chosen)};`,
    `${pad(1)}chosen.forEach(({ steps, all }) => {`,
    `${pad(2)}const found = steps.reduce((nodes, [name, index], at) => nodes.flatMap((node) => node.children.filter((child) => child.name === name).filter((_, i) => i === index || (all && at === steps.length - 1))), [parts.root]);`,
    `${pad(2)}found.forEach((part) => {`,
    ...lines,
    `${pad(2)}});`,
    `${pad(1)}});`,
  ];
}

/** The edit of one station's controller file: its parts, changed right after they are built. */
function stationEdit(file, targets, looks) {
  const match = file.text.match(STATION_BUILD);
  if (!match) return null;
  const [old, indent, call] = match;
  const chosen = targets.map((target) => ({ steps: target.path.map(({ name, index }) => [name, index]), all: target.all }));
  const fresh = [
    `${indent}buildParts: () => {`,
    `${indent}  const parts = ${call};`,
    ...lookCode(looks, chosen, indent),
    `${indent}  return parts;`,
    `${indent}},`,
  ].join('\n');
  // The station file imports only the kit and its own files: THREE comes in when a size changes.
  const edits = [{ file: file.name, old, new: fresh }];
  if (looks.scale && !/import \* as THREE from 'three';/.test(file.text)) {
    const first = file.text.match(/^import .*;$/m)[0];
    edits.push({ file: file.name, old: first, new: `import * as THREE from 'three';\n${first}` });
  }
  return edits;
}

/** A machine whose whole self is chosen: its size in the spec follows the new scale. */
function sizePatches(target, station, looks) {
  if (!looks.scale || target.path.length !== 1) return [];
  const index = station.spec.equipment.findIndex((item) => item.id === target.path[0].name);
  const size = station.spec.equipment[index]?.size;
  if (!Array.isArray(size) || size.length !== 3) return [];
  return [{ doc: target.station, op: 'replace', path: `/equipment/${index}/size`, value: size.map((value, axis) => round(value * looks.scale[axis])) }];
}

/** The belts between the stations: a colour or a width, in the line spec. */
function beltReply(line, looks, request) {
  const { belt } = line;
  const spec = [];
  const said = [];
  if (looks.colour != null) {
    const part = /\b(frame|rails?|legs?|sides?)\b/i.test(request) ? 'frame' : 'belt';
    spec.push({ doc: 'line', op: belt.looks ? 'replace' : 'add', path: '/belt/looks', value: { ...(belt.looks ?? {}), [part]: css(looks.colour) } });
    said.push(`${part === 'frame' ? 'the frames of the belts between the stations' : 'the belts between the stations'} are now ${looks.colourName}`);
  }
  if (looks.scale && looks.scale[2] !== 1) {
    const width = round(belt.width * looks.scale[2]);
    spec.push({ doc: 'line', op: 'replace', path: '/belt/width', value: width });
    said.push(`the belts between the stations are ${width} m wide (they were ${belt.width} m)`);
  }
  if (!spec.length) return refuse(`The belts between the stations take a colour or a width on Mock: try "paint them dark blue" or "20 % wider". ${LIVE}`);
  const message = said.join(', and ');
  return { output: { kind: 'change', message: `${message[0].toUpperCase()}${message.slice(1)}.`, advice: '', edits: [], spec, also: [] }, costUsd: 0 };
}

export function mockEditEngine({ setId, delayMs = THINKING_MS }) {
  let saved = null;
  try { ({ data: saved } = mockSet('partEditor', setId)); } catch { /* no saved edits: the rules alone */ }
  return {
    async send(_text, { line, target, targets = [target], request = '', context, read }) {
      await wait(delayMs);
      const base = line.replace(/-edited(-\d+)?$/, '');
      const recorded = saved && base === saved.line && targets.length === 1
        && saved.edits.find((edit) => edit.station === target.station && edit.machine === target.machine && same(edit.request, request));
      if (recorded) return { output: structuredClone(recorded.reply), costUsd: 0 };

      if (targets.some((one) => one.product)) return refuse(`On Mock the editor changes the machines and the belts, not the product the line makes. ${LIVE}`);
      const looks = readLooks(request, target.size);
      if (!looks) {
        const hint = saved && base === saved.line && saved.edits.find((edit) => edit.station === target.station && edit.machine === target.machine);
        const what = BEHAVIOUR.test(request) ? 'An edit may change how the line looks, never what it does (its steps, times or counts). ' : '';
        return refuse(`${what}${HELP}${hint ? ` A recorded edit of this part also works: "${hint.request}".` : ''} ${LIVE}`);
      }
      if (targets.length === 1 && target.belt) return beltReply(read.line, looks, request);

      const parts = targets.filter((one) => !one.belt);
      const edits = [];
      const spec = [];
      const stations = [...new Set(parts.map((one) => one.station))];
      for (const folder of stations) {
        const file = context.files.find((item) => item.name.startsWith(`${folder}/`) && !item.locked && STATION_BUILD.test(item.text));
        const made = file && stationEdit(file, parts.filter((one) => one.station === folder), looks);
        if (!made) return refuse(`This station's code isn't in the shape the Mock editor knows, so it can't change it. ${LIVE}`);
        edits.push(...made);
        const station = read.stations.find((item) => item.folder === folder);
        parts.filter((one) => one.station === folder).forEach((one) => spec.push(...sizePatches(one, station, looks)));
      }
      const name = parts.length > 1 ? `The ${parts.length} chosen parts` : `The ${words(target.name)}`;
      return { output: { kind: 'change', message: `${name} ${parts.length > 1 ? 'are' : 'is'} now ${looks.words}.`, advice: '', edits, spec, also: [] }, costUsd: 0 };
    },
  };
}
