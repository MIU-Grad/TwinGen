/*
 * The workbench of the agent that replaces a part (D46, section 28). It has no files, no commands
 * and no network: these tools are all it can do, and plain code decides what each may touch.
 *
 *   const bench = new Bench({ versions, folder, read, target, context, request, check, pictures });
 *   bench.tools                        their descriptions, for the model (bench-server.mjs serves them)
 *   await bench.use(name, input)       → [{ type: 'text' | 'image', … }]   never throws
 *   await bench.verdict()              → { problems, facts, also }  of what lies on the bench now
 *   bench.take()                       the candidate version, now the caller's; bench.clear() drops it
 *
 * What lies on the bench are the station's files and its spec as changed so far, in memory. A test
 * or a look writes them as a new version first, so no module is ever loaded in two states.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPatch } from '../spec-writer/patch.mjs';
import { codeProblems, editText, packStationSpec } from './apply.mjs';
import { productNames } from './context.mjs';
import { replaceFieldAllowed, replaceSpecProblems } from './replace-rules.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/station/kit');
const MAX_SHOTS = 4;
const MAX_LINES = 900;
const VIEWS = ['iso', 'iso-left', 'iso-back', 'front', 'back', 'left', 'right', 'top', 'below'];

const text = { type: 'string' };
const number = { type: 'number' };
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });
const moment = {
  step: { ...text, description: 'A step as the station shows it, e.g. "Gripping Axle assembly 1" (the test lists them all). Leave out for the station at rest, or give time.' },
  at: { ...number, description: 'How far through that step, 0 to 1. Default 0.5.' },
  nth: { type: 'integer', description: 'Which time the step comes. Default 1.' },
  time: { ...number, description: 'Instead of a step: seconds since the station started.' },
};
const which = { enum: ['new', 'old'], description: 'The bench as it is now (default), or the line before your changes.' };

const TOOLS = [
  {
    name: 'read',
    description: 'A file as it is on the bench now: one of the station\'s files, product/index.js, a kit file (kit/PickPlace.js…), kit/HANDBOOK.md, or spec for the station\'s whole spec. Without a file: the list of files. At most 900 lines at a time; find gives only the lines around a text.',
    inputSchema: object({ file: text, from: { type: 'integer', description: 'First line, from 1.' }, find: text }),
    doing: 'Reading how the station works',
  },
  {
    name: 'measure',
    description: 'Runs the station alone to a moment and measures it, in metres in the station\'s own frame: where the named objects are (origin, box from/to, size, shown or hidden), the gap or overlap between pairs of them, and the robot\'s tool point. Without objects it lists the names of everything in the machine.',
    inputSchema: object({ ...moment, objects: { type: 'array', items: text }, pairs: { type: 'array', items: { type: 'array', items: text, minItems: 2, maxItems: 2 } }, version: which }),
    doing: 'Measuring',
  },
  {
    name: 'look',
    description: `Pictures of the station at up to ${MAX_SHOTS} moments. Each is aimed at the objects in focus (all of them fit in it), from one of the views; zoom below 1 steps back to show what is around, above 1 goes closer.`,
    inputSchema: object({ shots: { type: 'array', minItems: 1, maxItems: MAX_SHOTS, items: object({ ...moment, focus: { type: 'array', items: text, minItems: 1 }, view: { enum: VIEWS }, zoom: number, version: which }, ['focus', 'view']) } }, ['shots']),
    doing: 'Looking at it',
  },
  {
    name: 'change',
    description: 'Changes the files on the bench, on top of your earlier changes. Each edit replaces "old" (copied exactly from the file as it is now, occurring once in it) by "new"; edits apply in order. spec holds JSON Patch operations on the station\'s spec as it is now. also lists the ids of other machines this replacement must change. All of it applies, or nothing does and you get the reasons.',
    inputSchema: object({
      edits: { type: 'array', items: object({ file: text, old: text, new: text }, ['file', 'old', 'new']) },
      spec: { type: 'array', items: object({ op: { enum: ['add', 'remove', 'replace'] }, path: text, value: {} }, ['op', 'path']) },
      also: { type: 'array', items: text },
    }),
    doing: 'Building the new part',
  },
  {
    name: 'test',
    description: 'The full check, the same one that decides in the end: builds and runs the station and the whole line, and says what is wrong, what is carried and how it is touched, the steps with their times, and the time per unit before and after. Takes about 20 seconds.',
    inputSchema: object({}),
    doing: 'Testing it on the running line',
  },
];

const say = (value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }];

export class Bench {
  constructor({ versions, folder, read, target, context, request, check, pictures = null, onDoing = () => {}, onStart = () => {} }) {
    Object.assign(this, { versions, folder, line: read, target, context, request, check, pictures, onDoing, onStart });
    this.station = read.stations.find((station) => station.folder === target.station);
    this.files = new Map(context.files.filter((file) => !file.locked).map(({ name, text: source }) => [name, source]));
    this.original = new Map(this.files);
    this.spec = structuredClone(this.station.spec);
    this.also = [];
    this.entry = null; // the version written from the bench as it is now
    this.result = null; // its test
    this.known = null; // what the check found out about the old line
    this.queue = Promise.resolve();
    this.counts = {};
  }

  get tools() {
    return TOOLS.filter((tool) => tool.name !== 'look' || this.pictures).map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
  }

  /** One at a time: the model may ask for several things at once. */
  use(name, input = {}) {
    const work = this.queue.then(() => this.run(name, input ?? {}));
    this.queue = work.catch(() => {});
    return work;
  }

  async run(name, input) {
    const tool = TOOLS.find((item) => item.name === name);
    if (!tool) return say(`There is no tool "${name}".`);
    if (this.closed) return say('The user has stopped this.');
    this.counts[name] = (this.counts[name] ?? 0) + 1;
    this.onDoing(tool.doing);
    try {
      return await this[name](input);
    } catch (error) {
      return say(`That didn't work: ${error.message}`);
    } finally {
      this.onDoing(null);
    }
  }

  get changed() {
    return [...this.files].filter(([name, source]) => source !== this.original.get(name));
  }

  // ---- The tools -----------------------------------------------------------------------------

  read({ file, from = 1, find }) {
    const locked = this.context.files.filter((item) => item.locked).map((item) => item.name);
    const kit = readdirSync(KIT).filter((name) => /\.(js|md)$/.test(name) && !name.endsWith('.test.js')).map((name) => `kit/${name}`);
    if (!file) return say({ yours: [...this.files.keys()], spec: 'spec', readOnly: [...locked, ...kit] });
    const name = file.replace(/^(\.\.\/)+/, '');
    const source = this.sourceOf(name, kit);
    if (source == null) return say(`There is no file "${file}" here. Ask without a file for the list.`);
    const lines = source.split('\n');
    if (find) {
      const near = new Set(lines.flatMap((line, i) => (line.includes(find) ? [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map((step) => i + step) : [])));
      const found = lines.map((line, i) => (near.has(i) ? `${i + 1}: ${line}` : null)).filter((line) => line != null);
      return say(found.length ? found.slice(0, 200).join('\n') : `"${find}" doesn't occur in ${file}.`);
    }
    const start = Math.max(0, from - 1);
    const part = lines.slice(start, start + MAX_LINES).join('\n');
    return say(start + MAX_LINES < lines.length ? `${part}\n[lines ${start + 1}–${start + MAX_LINES} of ${lines.length}]` : part);
  }

  sourceOf(name, kit) {
    if (name === 'spec' || name === `${this.target.station}/spec.json`) return JSON.stringify(this.spec, null, 1);
    if (kit.includes(name)) return readFileSync(path.join(KIT, name.slice('kit/'.length)), 'utf8').replace(/\r\n/g, '\n');
    return this.files.get(name) ?? this.context.files.find((item) => item.name === name)?.text ?? null;
  }

  change({ edits = [], spec = [], also = [] }) {
    const problems = [];
    const files = new Map(this.files);
    edits.forEach((edit) => {
      if (!files.has(edit.file)) problems.push(`${edit.file} is not yours to change. Yours are: ${[...files.keys()].join(', ')}`);
      else {
        const edited = editText(edit.file, files.get(edit.file), edit, problems);
        if (edited != null) files.set(edit.file, edited);
      }
    });
    files.forEach((source, name) => {
      if (source !== this.original.get(name)) problems.push(...codeProblems(name, this.original.get(name), source));
    });

    const ids = this.station.spec.equipment.map((item) => item.id);
    const allAlso = [...new Set([...this.also, ...also])].filter((id) => id !== this.target.machine);
    const unknown = allAlso.filter((id) => !ids.includes(id));
    if (unknown.length) problems.push(`"also" names ${unknown.join(', ')}, which is not a machine of this station (${ids.join(', ')})`);
    let patched = this.spec;
    let lines = [];
    const refused = spec.filter((operation) => !replaceFieldAllowed(operation.path, this.spec, [this.target.machine, ...allAlso]));
    if (refused.length) problems.push(`The spec patch may not change ${refused.map((operation) => operation.path).join(', ')}: only this machine (and those in "also"), the process, states, acceptance, kpis, simulation and assumptions, /meta/summary, and where a part starts`);
    else if (spec.length) {
      const { document, errors } = applyPatch(this.spec, spec);
      if (errors.length) problems.push(...errors.map((error) => `The spec patch doesn't apply: ${error}`));
      else {
        patched = document;
        problems.push(...replaceSpecProblems(this.station.spec, patched));
        ({ lines } = packStationSpec(this.folder, this.target.station, this.spec, patched, problems));
      }
    }
    if (problems.length) return say(`Nothing was changed:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
    this.files = files;
    this.spec = patched;
    this.also = allAlso;
    this.drop();
    return say(`Changed: ${[...new Set(edits.map((edit) => edit.file)), ...(spec.length ? ['spec'] : [])].join(', ') || 'nothing'}.${lines.length ? `\nIn the spec this changed (check that each is what you meant: list positions are easily one off):\n${lines.map((line) => `- ${line}`).join('\n')}` : ''}`);
  }

  async test() {
    const { problems, facts } = await this.verdict();
    return say({ result: problems.length ? 'Not right yet' : 'Everything passes', problems, ...facts });
  }

  async measure({ version = 'new', objects = [], pairs = [], ...when }) {
    const found = await this.check({ mode: 'measure', folder: this.folderOf(version), target: this.aim, moment: when, objects, pairs }, { onStart: this.onStart });
    return say(found.problems ? found.problems.join('\n') : found);
  }

  async look({ shots }) {
    const result = [];
    for (const { version = 'new', ...shot } of shots.slice(0, MAX_SHOTS)) {
      try {
        const { jpeg, at } = await this.pictures.shoot({ folder: this.folderOf(version), station: this.target.station, ...shot });
        result.push(...say(`${version === 'old' ? 'Before your changes' : 'Now'}, ${at.step ? `"${at.step}", ` : ''}${at.time} s, ${shot.view}, ${shot.focus.join(' + ')}:`), { type: 'image', data: jpeg, mimeType: 'image/jpeg' });
      } catch (error) {
        result.push(...say(`No picture of ${shot.focus.join(' + ')}: ${error.message}`));
      }
    }
    return result;
  }

  // ---- The version on disk -------------------------------------------------------------------

  get aim() {
    return { ...this.target, also: this.also };
  }

  drop() {
    if (this.entry) this.versions.discard(this.entry.n);
    this.entry = null;
    this.result = null;
  }

  /** Writes the bench as a version of the line, unless it already is one. */
  write() {
    if (this.entry) return this.entry;
    if (!this.changed.length) throw new Error('Nothing has been changed yet.');
    const packed = packStationSpec(this.folder, this.target.station, this.station.spec, this.spec, []);
    this.entry = this.versions.propose({ files: { ...Object.fromEntries(this.changed), ...packed.files }, specs: packed.specs, request: this.request, lines: packed.lines });
    return this.entry;
  }

  folderOf(version) {
    return version === 'old' ? this.folder : this.versions.folder(this.write().n);
  }

  async verdict() {
    if (this.result) return this.result;
    if (!this.changed.length) return { problems: ['Nothing has been changed yet'], facts: null, also: [] };
    const { known, ...result } = await this.check({
      mode: 'replace',
      before: this.folder,
      after: this.folderOf('new'),
      target: this.aim,
      stations: this.line.stations.map((station) => ({ folder: station.folder, code: station.code, machines: station.spec.equipment.map((item) => item.id) })),
      products: productNames(this.line),
      known: this.known,
    }, { onStart: this.onStart });
    this.known = known ?? this.known;
    if (!this.closed) this.result = result;
    return result;
  }

  take() {
    const { entry } = this;
    this.entry = null;
    this.result = null;
    return entry;
  }

  clear() {
    this.closed = true;
    this.drop();
  }
}
