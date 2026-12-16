/*
 * The line spec writer (D40, step 1.3 of the line builder; docs/STATION_BUILDER_AGENT.md section 26).
 * One brief describes a line of one or more stations; this writes the line's documents:
 *
 *   1. the line spec (src/spec/line-spec.schema.json), from the whole brief, with its own system
 *      prompt (LINE_SPEC_WRITER.md, through `callLine`), checked by checkLine() and repaired;
 *   2. one station spec per station, in line order, each by a SpecWriter (writer.mjs, through
 *      `call`) from that station's 17-topic brief (brief.mjs stationBrief) with the line spec as
 *      context. The program fills the fields the line decides (lineFields(), D43), and the line's
 *      cross-checks that concern a station are part of that station's checks;
 *   3. a last look at the layout: with every footprint known, validateLineSpec() lays the line out,
 *      and what doesn't fit goes back to the line spec.
 *
 *   const writer = new LineSpecWriter({ call, callLine, brief, stations });
 *   await writer.write();                 → { message, problems, warnings, repairs }
 *   await writer.propose('make ST2 10 s');  → { kind, message, lines, problems, warnings }
 *   writer.accept();  writer.reject();    every document moves to the next revision together
 *   writer.revert(2);                     back to revision 2, as a new revision
 *   writer.approve();                     every document approved at once (one approval, D41)
 *   writer.toRecord() / LineSpecWriter.fromRecord(record, options)   for the build record
 *
 * While it writes, onEvent tells the page where it is (the Documents step's writing screen):
 *   { type: 'doc', doc: 'line' | <station id> | 'layout', code, status: 'writing' | 'done', spec?, problems? }
 *   { type: 'station', index, code, name }          a station's spec is started
 *   { type: 'call', purpose ('line write', 'ST2 repair', …), costUsd, ms }   a model call came back
 *   { type: 'repair', doc, code?, problems, warnings }   the checks sent a document back
 *
 * Every document of the line shares one revision number: a change to one of them is a new revision
 * of the line. Problems are listed per document ("Line: …", "ST2: …"); while any document has one,
 * nothing can be approved.
 */
import { validateLineSpec } from '../../src/spec/validateLineSpec.js';
import { stationBrief, upgradeBrief } from '../clarifier/brief.mjs';
import { LINE_CHECKLIST } from '../clarifier/checklist.mjs';
import { briefFloor, inTopicFields } from './checks.mjs';
import { applyPatch, describeChanges, diffSpecs } from './patch.mjs';
import { MAX_REPAIRS, SpecWriter, checkerMessage, readReply, wrap } from './writer.mjs';

/** Fields of a line spec only the program sets. Station ids are fixed once written. */
export const LINE_OWNED_PATHS = ['/format', '/formatVersion', '/meta/status', '/meta/revision', '/meta/units', '/meta/id'];

/** A station's place in its line, as its writer reads it (<line_station>). */
export function lineStation(line, index) {
  const entry = line.stations[index];
  const neighbour = (other, stage) => (other ? { id: other.id, code: other.code, name: other.name, stage } : null);
  return {
    id: entry.id,
    code: entry.code,
    name: entry.name,
    does: entry.does,
    place: `Station ${index + 1} of ${line.stations.length} of the line '${line.meta.name}' (${line.meta.id})`,
    takes: entry.takes,
    gives: entry.gives,
    product: line.product.id,
    beltHeight: line.belt.height,
    upstream: neighbour(line.stations[index - 1], entry.takes),
    downstream: neighbour(line.stations[index + 1], entry.gives),
  };
}

// ---- Fields the program owns ----------------------------------------------------------------------

/**
 * Sets what only the program decides in a line spec: the format, the status, the revision, the
 * units, whether each assumption is confirmed, and the stations' codes (the brief's: the sign says
 * what the user said). In a change, the line's and the stations' ids stay what they were.
 */
export function lineOwnFields(line, { revision = 1, status = 'draft', before = null, brief = null } = {}) {
  if (!line || typeof line !== 'object') return line;
  line.format = 'twingen-line-spec';
  line.formatVersion = 1;
  if (line.meta && typeof line.meta === 'object') {
    line.meta.status = status;
    line.meta.revision = revision;
    line.meta.units = { length: 'm', time: 's' };
    if (before?.meta?.id) line.meta.id = before.meta.id;
  }
  if (Array.isArray(line.stations)) {
    const codes = brief?.stations?.length === line.stations.length ? brief.stations.map((station) => station.code) : null;
    line.stations.forEach((station, i) => {
      if (!station || typeof station !== 'object') return;
      if (codes) station.code = codes[i];
      if (before?.stations?.[i]?.id) station.id = before.stations[i].id;
    });
  }
  if (Array.isArray(line.assumptions)) {
    const confirmed = new Map((before?.assumptions ?? []).map((assumption) => [assumption.id, assumption.confirmed === true]));
    for (const assumption of line.assumptions) {
      if (assumption && typeof assumption === 'object') assumption.confirmed = confirmed.get(assumption.id) ?? false;
    }
  }
  return line;
}

/**
 * Sets the fields of a station spec that the line decides (D43), so they can never disagree with
 * it: the station's id and code, its place in the line, its neighbours and the stages the product
 * crosses there, the belt height at its interface, and the line's product's arrive and leave stages.
 * The ports stay the writer's (they are geometry); the checks hold them to the belt height.
 */
export function lineFields(spec, line, index) {
  const entry = line?.stations?.[index];
  if (!spec?.meta || !entry) return spec;
  spec.meta.id = entry.id;
  spec.meta.code = entry.code;
  spec.meta.line = { id: line.meta.id, name: line.meta.name, order: index + 1 };
  const stage = (name) => ({ stage: name, description: line.product.stages.find((item) => item.stage === name)?.description ?? name });
  const product = (spec.products ?? []).find((candidate) => candidate?.id === line.product.id);
  if (product) {
    product.arrives = stage(entry.takes);
    product.leaves = stage(entry.gives);
    product.madeHere = false;
  }
  if (spec.connections && typeof spec.connections === 'object') {
    const neighbour = (other, name) => (other ? { station: other.id, name: `${other.code} · ${other.name}`.slice(0, 120), stage: name } : null);
    spec.connections.upstream = neighbour(line.stations[index - 1], entry.takes);
    spec.connections.downstream = neighbour(line.stations[index + 1], entry.gives);
    if (spec.connections.interface && typeof spec.connections.interface === 'object') spec.connections.interface.height = line.belt.height;
  }
  return spec;
}

// ---- Checks on the line spec ----------------------------------------------------------------------

const pointerText = (error) => `${error.path || '/'}: ${error.message}`;

/** A whole number in the brief's words ('20 cars per run' → 20), or null. */
const firstInteger = (value) => {
  const match = String(value ?? '').match(/\b(\d{1,3})\b/);
  return match ? Number(match[1]) : null;
};

/** The one layout template the brief's words name, or null when they name none or several. */
export function briefTemplate(value) {
  const text = String(value ?? '');
  const found = new Set();
  if (/\bstraight\b|\bin a row\b|\bone after (the )?other\b/i.test(text)) found.add('straight');
  if (/\bL[- ]?shape|\ban L\b|\bL\b(?= line| layout)/.test(text)) found.add('L');
  if (/\bU[- ]?shape|\ba U\b|\bU\b(?= line| layout)/.test(text)) found.add('U');
  return found.size === 1 ? [...found][0] : null;
}

/**
 * The checks on a line spec on its own: its shape, ids and chain (validateLineSpec), one entry
 * per station of the brief (never merged, D42), ids that are new and never change, the brief's
 * numbers kept, and an assumption for every line topic the clarifier assumed.
 *   mode 'write': the brief must be kept; 'change': the user's change may override it.
 */
export function checkLine(line, { brief = null, mode = 'write', before = null, stations = null } = {}) {
  const validation = validateLineSpec(line);
  const problems = validation.errors.map(pointerText);
  const warnings = validation.warnings.map(pointerText);
  const shapeOk = validation.errors.every((error) => !/^missing '|must be (object|array)/.test(error.message));
  if (!shapeOk || !line?.stations || !line?.meta) return { problems, warnings, validation };

  const listed = brief?.stations ?? [];
  if (listed.length && listed.length !== line.stations.length) {
    problems.push(`/stations: the brief lists ${listed.length} station${listed.length === 1 ? '' : 's'} (${listed.map((station) => `${station.code} ${station.name}`).join(', ')}); the line spec has ${line.stations.length}. Write exactly one entry per station of the brief, in its order: never merge two stations, split one or drop one.`);
  }

  // Ids: new when written, never changed after.
  const taken = stations?.ids ?? new Set();
  if (mode === 'write' && taken.has(line.meta.id)) problems.push(`/meta/id: '${line.meta.id}' is taken; choose a new id for the line.`);
  line.stations.forEach((station, i) => {
    if (mode === 'write' && taken.has(station.id)) problems.push(`/stations/${i}/id: '${station.id}' is taken; choose a new id.`);
    if (station.id === line.meta.id) problems.push(`/stations/${i}/id: '${station.id}' is the line's own id; a station needs its own.`);
  });
  if (before) {
    if (line.meta.id !== before.meta.id) problems.push(`/meta/id: the line id is never changed (it was '${before.meta.id}').`);
    before.stations.forEach((station, i) => {
      if (line.stations[i] && line.stations[i].id !== station.id) problems.push(`/stations/${i}/id: a station id is never changed (it was '${station.id}').`);
    });
  }

  if (brief) {
    const refs = (line.assumptions ?? []).flatMap((assumption) => assumption.refs ?? []);
    const explained = (pointer) => refs.some((ref) => ref === pointer || ref.startsWith(`${pointer}/`) || pointer.startsWith(`${ref}/`));
    const topic = (id) => (brief.topics ?? []).find((item) => item.id === id && !item.station);
    const settled = (id) => (topic(id) && topic(id).source !== 'open' ? topic(id).value : '');

    // The brief kept (a new line spec only): numbers and words the brief settled.
    if (mode === 'write') {
      const runSize = firstInteger(settled('runSize'));
      if (runSize && line.runSize !== runSize && !explained('/runSize')) {
        problems.push(`/runSize: the brief says ${runSize} per run ("${settled('runSize').slice(0, 80)}"), the spec ${line.runSize}. Use the brief's number, or add an assumption pointing at /runSize that says why not.`);
      }
      const template = briefTemplate(settled('layout'));
      if (template && line.layout.template !== template && line.stations.length > 1 && !explained('/layout/template')) {
        problems.push(`/layout/template: the brief asks for ${template === 'straight' ? 'a straight line' : `an ${template}`} ("${settled('layout').slice(0, 80)}"), the spec has '${line.layout.template}'. Use it, or add an assumption pointing at /layout/template that says why not.`);
      }
      const floor = briefFloor(settled('floor'));
      if (floor && !explained('/layout/floor')) {
        const given = line.layout.floor;
        const same = given && [[0, 1], [1, 0]].some(([a, b]) => Math.abs(given[0] - floor[a]) <= floor[a] * 0.05 && Math.abs(given[1] - floor[b]) <= floor[b] * 0.05);
        if (!same) problems.push(`/layout/floor: the brief gives ${floor[0]} × ${floor[1]} m for the line, the spec ${given ? `${given[0]} × ${given[1]} m` : 'no limit'}. Use the brief's floor, or add an assumption pointing at /layout/floor that says why not.`);
      }
    }

    // Honest guesses: every line topic the clarifier assumed has an assumption in the line spec.
    for (const entry of LINE_CHECKLIST) {
      const item = topic(entry.id);
      if (item?.source !== 'assumed' || entry.id === 'stations') continue;
      if (!refs.some((ref) => inTopicFields(entry, ref))) {
        problems.push(`/assumptions: the brief's '${entry.id}' topic (${entry.title}) was assumed by the clarifier ("${String(item.value).slice(0, 120)}"), so an assumption must point into its fields (${entry.fills.join(', ')}).`);
      }
    }
  }
  return { problems, warnings, validation };
}

/**
 * What validateLineSpec finds once the station specs are given, beyond the line spec's own
 * problems, sorted by where it is fixed: a station's spec (its place, product, neighbours, belt
 * height) or the line spec (the layout and the floor). Stations without a spec yet are skipped.
 */
export function crossProblems(line, specs) {
  const own = new Set(validateLineSpec(line).errors.map(pointerText));
  const result = { line: [], stations: new Map() };
  const full = validateLineSpec(line, { stations: specs });
  for (const error of full.errors) {
    if (own.has(pointerText(error)) || /has no station spec yet/.test(error.message)) continue;
    const at = error.path.match(/^\/stations\/(\d+)/);
    const entry = at ? line.stations[Number(at[1])] : null;
    if (entry) {
      if (!result.stations.has(entry.id)) result.stations.set(entry.id, []);
      result.stations.get(entry.id).push(`Line check: ${error.message}.`);
    } else {
      result.line.push(pointerText(error));
    }
  }
  return result;
}

/** Each station spec in a few numbers, for the line writer (it sees no machines). */
export function stationSummaries(line, specs) {
  return line.stations.map((entry) => {
    const spec = specs[entry.id];
    if (!spec) return { id: entry.id, code: entry.code, written: false };
    return { id: entry.id, code: entry.code, name: spec.meta?.name, footprint: spec.layout?.footprint, ports: spec.layout?.ports, interfaceHeight: spec.connections?.interface?.height };
  });
}

/** The line's documents' changes as before/after lines, each starting with its document. */
function linesFor(label, before, after) {
  return describeChanges(diffSpecs(before, after), before, after).map((line) => `${label} › ${line}`);
}

// ---- The writer -----------------------------------------------------------------------------------

export class LineSpecWriter {
  constructor({ call, callLine = call, brief, stations = null, onEvent = () => {}, maxRepairs = MAX_REPAIRS }) {
    this.call = call;
    this.callLine = callLine;
    this.brief = upgradeBrief(brief);
    this.stations = stations;
    this.onEvent = onEvent;
    this.maxRepairs = maxRepairs;
    this.line = null;
    this.lineProblems = [];
    this.lineWarnings = [];
    /** One SpecWriter per station of the line, in order (made once the line spec has them all). */
    this.writers = [];
    /** Accepted versions of the whole line: { revision, line, stations: { id: spec }, request, lines }. */
    this.history = [];
    this.proposal = null;
    /** Every model call of every document, in order: { purpose ('line write', 'ST2 repair'), costUsd, … }. */
    this.log = [];
    /** Station specs under consideration (a change), read by the cross-checks instead of the current ones. */
    this.pending = null;
  }

  get costUsd() {
    return this.log.reduce((sum, entry) => sum + (entry.costUsd ?? 0), 0);
  }

  /** Every station's current spec by id (the pending ones during a change). */
  specs() {
    return Object.fromEntries(this.writers.map((writer, i) => [this.line.stations[i].id, this.pending?.[i] ?? writer.spec]).filter(([, spec]) => spec));
  }

  /** Every problem, named by its document. */
  get problems() {
    return [...this.lineProblems.map((problem) => `Line: ${problem}`), ...this.writers.flatMap((writer, i) => writer.problems.map((problem) => `${this.line.stations[i].code}: ${problem}`))];
  }

  get warnings() {
    return [...this.lineWarnings.map((warning) => `Line: ${warning}`), ...this.writers.flatMap((writer, i) => writer.warnings.map((warning) => `${this.line.stations[i].code}: ${warning}`))];
  }

  /** Every document is written, and none has a problem. */
  get approvable() {
    return Boolean(this.line) && this.writers.length === this.line.stations.length && this.writers.every((writer) => writer.spec) && this.problems.length === 0;
  }

  /** The line's documents for the page: the line first, then each station. */
  documents() {
    if (!this.line) return [];
    return [
      { doc: 'line', code: 'Line', name: this.line.meta.name, spec: this.line, problems: this.lineProblems, warnings: this.lineWarnings },
      ...this.writers.map((writer, i) => ({ doc: this.line.stations[i].id, code: this.line.stations[i].code, name: this.line.stations[i].name, spec: writer.spec, problems: writer.problems, warnings: writer.warnings })),
    ];
  }

  async sendLine(purpose, text) {
    const result = await this.callLine(text);
    const { value: reply, error } = readReply(result.output);
    this.lastParseError = error;
    this.log.push({ purpose: `line ${purpose}`, costUsd: result.costUsd ?? 0, ms: result.ms ?? 0, usage: result.usage ?? null, chars: String(result.output ?? '').length, reply, parseError: error, raw: reply ? null : String(result.output ?? '') });
    this.onEvent({ type: 'call', purpose: `line ${purpose}`, costUsd: result.costUsd ?? 0, ms: result.ms ?? 0 });
    return reply;
  }

  /** The data blocks of a message to the line writer: the brief, and the station specs once written. */
  lineHead() {
    const specs = this.line && this.writers.length ? this.specs() : null;
    return `${wrap('brief', this.brief)}${specs && Object.keys(specs).length ? `\n\n${wrap('station_specs', stationSummaries(this.line, specs))}` : ''}`;
  }

  /** The line spec's checks: on its own, and against the station specs once they are all there. */
  checkLineSpec(line, { mode, before = null }) {
    const checked = checkLine(line, { brief: this.brief, mode, before, stations: this.stations });
    const specs = this.writers.length === line.stations.length ? this.specs() : {};
    if (checked.problems.length || Object.keys(specs).length < line.stations.length) return checked;
    return { ...checked, problems: crossProblems(line, specs).line };
  }

  /** Like SpecWriter.repair, for the line spec. */
  async repairLine(line, { mode, before = null, doc = 'line' }) {
    let current = line;
    let checked = this.checkLineSpec(current, { mode, before });
    const repairs = [];
    let warningsSent = false;
    while (repairs.length < this.maxRepairs && (checked.problems.length || (!warningsSent && checked.warnings.length))) {
      const warnings = warningsSent ? [] : checked.warnings;
      warningsSent = true;
      repairs.push({ problems: checked.problems, warnings });
      this.onEvent({ type: 'repair', doc, problems: checked.problems, warnings });
      const reply = await this.sendLine('repair', `${this.lineHead()}\n\n${wrap('current_spec', current)}\n\n${checkerMessage(checked.problems, warnings)}`);
      const patch = Array.isArray(reply?.patch) ? reply.patch : null;
      if (!patch) {
        checked = { ...checked, problems: [...checked.problems.filter((problem) => !problem.startsWith('reply:')), 'reply: your reply was not one JSON object with a "patch" list.'] };
        continue;
      }
      const applied = applyPatch(current, patch);
      if (applied.errors.length) {
        checked = { ...checked, problems: [...applied.errors.map((error) => `patch: ${error}; nothing in that patch was applied`), ...checked.problems.filter((problem) => !problem.startsWith('patch:'))] };
        continue;
      }
      current = lineOwnFields(applied.document, { revision: current.meta.revision, status: current.meta.status, before: before ?? current, brief: this.brief });
      checked = this.checkLineSpec(current, { mode, before });
    }
    return { spec: current, problems: checked.problems, warnings: checked.warnings, repairs };
  }

  /** A SpecWriter for station `index`, joined to this line. */
  stationWriter(index) {
    const writer = new SpecWriter({
      call: this.call,
      brief: stationBrief(this.brief, this.brief.stations[index].id),
      stations: this.stations,
      maxRepairs: this.maxRepairs,
      onEvent: (event) => this.onEvent({ ...event, doc: this.line.stations[index].id, code: this.line.stations[index].code }),
      line: this.line,
      context: () => `${wrap('line_spec', writer.line)}\n\n${wrap('line_station', lineStation(writer.line, index))}`,
      fill: (spec) => lineFields(spec, writer.line, index),
      extraChecks: (spec) => crossProblems(writer.line, { ...this.specs(), [writer.line.stations[index].id]: spec }).stations.get(writer.line.stations[index].id) ?? [],
    });
    writer.log = this.log;
    writer.label = this.line.stations[index].code;
    return writer;
  }

  /** The line spec first, then each station's, then the layout with every footprint known. */
  async write() {
    let line = null;
    let message = '';
    this.onEvent({ type: 'doc', doc: 'line', code: 'Line', status: 'writing' });
    for (let attempt = 0; attempt <= 1 && !line; attempt += 1) {
      const retry = attempt ? ` Your last reply was not one valid JSON object of the form {"message": "…", "spec": {…}} (${this.lastParseError ?? 'it had no "spec"'}): send it again in exactly that form, strict JSON.` : '';
      const reply = await this.sendLine('write', `${wrap('brief', this.brief)}\n\nWrite the line spec for this brief: one entry in "stations" for each of the brief's ${this.brief.stations.length} station${this.brief.stations.length === 1 ? '' : 's'}, in its order.${retry}`);
      if (reply?.spec && typeof reply.spec === 'object') {
        line = lineOwnFields(reply.spec, { brief: this.brief });
        message = String(reply.message ?? '');
      }
    }
    if (!line) throw new Error('the line spec writer returned no line spec');
    const repaired = await this.repairLine(line, { mode: 'write' });
    let repairs = repaired.repairs.length;
    this.line = repaired.spec;
    this.lineProblems = repaired.problems;
    this.lineWarnings = repaired.warnings;
    this.onEvent({ type: 'doc', doc: 'line', code: 'Line', status: 'done', spec: this.line, problems: this.lineProblems.length });

    // The stations need a line spec with all of them, in order; without it there is nothing to join.
    const messages = [message];
    const joined = Array.isArray(this.line.stations) && this.line.stations.length === this.brief.stations.length && this.line.stations.every((station) => station?.id && station?.code);
    if (joined) {
      this.writers = [];
      for (let i = 0; i < this.brief.stations.length; i += 1) {
        this.onEvent({ type: 'station', index: i, code: this.line.stations[i].code, name: this.line.stations[i].name });
        const writer = this.stationWriter(i);
        this.writers.push(writer);
        const written = await writer.write();
        repairs += written.repairs.length;
        if (written.message) messages.push(`${this.line.stations[i].code}: ${written.message}`);
        this.onEvent({ type: 'doc', doc: this.line.stations[i].id, code: this.line.stations[i].code, status: 'done', spec: writer.spec, problems: writer.problems.length });
      }
      // With every footprint known, the layout is checked; what doesn't fit is the line spec's to fix.
      this.onEvent({ type: 'doc', doc: 'layout', code: 'Layout', status: 'writing' });
      const laidOut = await this.repairLine(this.line, { mode: 'write', doc: 'layout' });
      repairs += laidOut.repairs.length;
      this.setLine(laidOut.spec);
      this.lineProblems = laidOut.problems;
      this.lineWarnings = laidOut.warnings;
      // A layout fix that moved something the stations take from the line (the belt height) can
      // leave a station with a problem: its writer gets one more round of repairs.
      if (laidOut.repairs.length) {
        for (const writer of this.writers.filter((item) => item.problems.length)) {
          const again = await writer.repair(writer.spec, { mode: 'write' });
          Object.assign(writer, { spec: again.spec, problems: again.problems, warnings: again.warnings });
          repairs += again.repairs.length;
        }
      }
      this.onEvent({ type: 'doc', doc: 'layout', code: 'Layout', status: 'done', spec: this.line, problems: this.problems.length });
    }
    this.history = [{ revision: 1, ...this.snapshot(), request: null, lines: [] }];
    return { message: messages.filter(Boolean).join('\n\n'), problems: this.problems, warnings: this.warnings, repairs };
  }

  /** A new line spec reaches every station: the fields it decides are filled again, and checked. */
  setLine(line, { mode = 'write', befores = [] } = {}) {
    this.line = line;
    this.writers.forEach((writer, i) => {
      writer.line = line;
      if (!writer.spec) return;
      writer.spec = lineFields(writer.spec, line, i);
      const checked = writer.check(writer.spec, { mode, before: befores[i] ?? null });
      writer.problems = checked.problems;
      writer.warnings = checked.warnings;
    });
  }

  snapshot() {
    return { line: structuredClone(this.line), stations: Object.fromEntries(this.writers.map((writer, i) => [this.line.stations[i].id, structuredClone(writer.spec)])) };
  }

  /**
   * A change the user asks for (D12). The line writer reads it first: it patches the line spec and
   * passes what is about one station to that station's writer. Stations it doesn't name still get
   * the line's new values (lineFields). Nothing changes until accept().
   */
  async propose(request) {
    if (!this.line) throw new Error('write the line spec first');
    const before = this.line;
    const reply = await this.sendLine('change', `${this.lineHead()}\n\n${wrap('current_spec', before)}\n\n${wrap('user_message', request)}`);
    if (!reply) {
      this.proposal = null;
      return { kind: 'noChange', message: 'Sorry, something went wrong on my side. Please ask again.', lines: [], problems: [], warnings: [] };
    }
    const message = String(reply.message ?? '');
    const patch = (Array.isArray(reply.patch) ? reply.patch : []).filter((operation) => !LINE_OWNED_PATHS.some((field) => String(operation?.path ?? '') === field || String(operation?.path ?? '').startsWith(`${field}/`)));
    const asked = new Map((Array.isArray(reply.stations) ? reply.stations : []).filter((item) => item?.id && item?.request).map((item) => [item.id, String(item.request)]));
    if (reply.kind === 'noChange' || (patch.length === 0 && asked.size === 0)) {
      this.proposal = null;
      return { kind: 'noChange', message, lines: [], problems: [], warnings: [] };
    }

    // The line spec, patched and repaired.
    let line = before;
    let lineChecked = { problems: [], warnings: [] };
    if (patch.length) {
      const applied = applyPatch(before, patch);
      const start = lineOwnFields(applied.errors.length ? structuredClone(before) : applied.document, { revision: before.meta.revision, status: before.meta.status, before, brief: this.brief });
      if (applied.errors.length) lineChecked.problems.push(`patch: ${applied.errors[0]}; the line spec was left as it was`);
      if (!applied.errors.length) {
        const repaired = await this.repairLine(start, { mode: 'change', before });
        line = repaired.spec;
        lineChecked = { problems: repaired.problems, warnings: repaired.warnings };
      }
    }

    // Each station: its writer's change when the line writer passed one on, else the line's new values.
    const candidates = [];
    const results = [];
    this.pending = this.writers.map((writer) => writer.spec);
    try {
      for (const [i, writer] of this.writers.entries()) {
        writer.line = line;
        const id = this.line.stations[i].id;
        if (asked.has(id) || asked.has(this.line.stations[i].code)) {
          const result = await writer.propose(asked.get(id) ?? asked.get(this.line.stations[i].code));
          candidates[i] = writer.proposal?.spec ?? writer.spec;
          results[i] = { problems: result.problems ?? [], warnings: result.warnings ?? [], message: result.message };
          writer.proposal = null;
        } else {
          candidates[i] = lineFields(structuredClone(writer.spec), line, i);
          results[i] = null;
        }
        this.pending[i] = candidates[i];
      }
      // Checked again with every candidate in place: a change to one station can break a cross-check of another.
      this.writers.forEach((writer, i) => {
        const checked = writer.check(candidates[i], { mode: 'change', before: writer.spec });
        results[i] = { ...(results[i] ?? {}), problems: checked.problems, warnings: checked.warnings };
      });
      if (!lineChecked.problems.length) {
        const cross = crossProblems(line, Object.fromEntries(line.stations.map((station, i) => [station.id, candidates[i]])));
        lineChecked.problems.push(...cross.line);
      }
    } finally {
      this.pending = null;
      this.writers.forEach((writer) => { writer.line = this.line; });
    }

    const lines = [
      ...linesFor('Line', before, line),
      ...this.writers.flatMap((writer, i) => linesFor(this.line.stations[i].code, writer.spec, candidates[i])),
    ];
    const problems = [...lineChecked.problems.map((problem) => `Line: ${problem}`), ...results.flatMap((result, i) => result.problems.map((problem) => `${this.line.stations[i].code}: ${problem}`))];
    const warnings = [...(lineChecked.warnings ?? []).map((warning) => `Line: ${warning}`), ...results.flatMap((result, i) => (result.warnings ?? []).map((warning) => `${this.line.stations[i].code}: ${warning}`))];
    const stationMessages = results.map((result, i) => (result?.message ? `${this.line.stations[i].code}: ${result.message}` : null)).filter(Boolean);
    const fullMessage = [message, ...stationMessages].filter(Boolean).join('\n\n');
    if (!lines.length) {
      this.proposal = null;
      return { kind: 'noChange', message: fullMessage, lines: [], problems: [], warnings: [] };
    }
    this.proposal = { request, message: fullMessage, line, stations: candidates, lineProblems: lineChecked.problems, lineWarnings: lineChecked.warnings ?? [], results, problems, warnings, lines };
    return { kind: 'changes', message: fullMessage, lines, problems, warnings };
  }

  /** The proposal becomes the next revision of every document. */
  accept() {
    if (!this.proposal) throw new Error('no change to accept');
    const revision = this.line.meta.revision + 1;
    const p = this.proposal;
    const befores = this.writers.map((writer) => writer.spec);
    const line = lineOwnFields(structuredClone(p.line), { revision, status: 'draft', before: this.line, brief: this.brief });
    this.writers.forEach((writer, i) => {
      writer.line = line;
      writer.spec = writer.own(structuredClone(p.stations[i]), { revision, status: 'draft', before: befores[i] });
    });
    this.line = line;
    this.lineProblems = p.lineProblems;
    this.lineWarnings = p.lineWarnings;
    this.writers.forEach((writer, i) => {
      writer.problems = p.results[i].problems;
      writer.warnings = p.results[i].warnings ?? [];
    });
    this.history.push({ revision, ...this.snapshot(), request: p.request, lines: p.lines });
    this.proposal = null;
    return this.line;
  }

  reject() {
    this.proposal = null;
  }

  /** Back to an earlier revision, as a new revision (version history with undo, D12). */
  revert(revision) {
    const target = this.history.find((entry) => entry.revision === Number(revision));
    if (!target || target.revision === this.line.meta.revision) throw new Error('No such earlier revision.');
    const next = this.line.meta.revision + 1;
    const before = this.snapshot();
    const line = lineOwnFields(structuredClone(target.line), { revision: next, status: 'draft', before: this.line, brief: this.brief });
    const befores = this.writers.map((writer) => writer.spec);
    this.writers.forEach((writer, i) => {
      writer.line = line;
      writer.spec = writer.own(structuredClone(target.stations[line.stations[i].id] ?? befores[i]), { revision: next, status: 'draft', before: befores[i] });
    });
    const lineChecked = this.checkLineSpecWith(line, { mode: 'change', before: before.line });
    this.setLine(line, { mode: 'change', befores });
    this.lineProblems = lineChecked.problems;
    this.lineWarnings = lineChecked.warnings;
    const lines = [
      ...linesFor('Line', before.line, line),
      ...this.writers.flatMap((writer, i) => linesFor(line.stations[i].code, befores[i], writer.spec)),
    ];
    this.history.push({ revision: next, ...this.snapshot(), request: `Back to revision ${target.revision}`, lines });
    return this.line;
  }

  checkLineSpecWith(line, options) {
    const saved = this.writers.map((writer) => writer.line);
    this.writers.forEach((writer) => { writer.line = line; });
    try {
      return this.checkLineSpec(line, options);
    } finally {
      this.writers.forEach((writer, i) => { writer.line = saved[i]; });
    }
  }

  /** The user approves: every document of the line at once, every guess counted as checked. */
  approve() {
    if (!this.approvable) throw new Error(`the line still has ${this.problems.length} problem(s) and can't be approved`);
    this.writers.forEach((writer) => writer.approve());
    this.line = lineOwnFields(structuredClone(this.line), { revision: this.line.meta.revision, status: 'approved', brief: this.brief });
    for (const assumption of this.line.assumptions) assumption.confirmed = true;
    return this.line;
  }

  // ---- The build record ----------------------------------------------------------------------------

  /** What the pipeline stores between requests (build.spec, with kind 'line'). */
  toRecord() {
    return {
      kind: 'line',
      current: this.line,
      lineProblems: this.lineProblems,
      lineWarnings: this.lineWarnings,
      stations: this.writers.map((writer, i) => ({ id: this.line.stations[i].id, code: this.line.stations[i].code, current: writer.spec, problems: writer.problems, warnings: writer.warnings })),
      problems: this.problems,
      warnings: this.warnings,
      history: this.history,
      proposal: this.proposal,
    };
  }

  /** A writer that goes on from a stored record. */
  static fromRecord(record, options) {
    const writer = new LineSpecWriter(options);
    if (!record?.current) return writer;
    writer.line = record.current;
    writer.lineProblems = record.lineProblems ?? [];
    writer.lineWarnings = record.lineWarnings ?? [];
    writer.writers = (record.stations ?? []).map((stored, i) => {
      const station = writer.stationWriter(i);
      station.spec = stored.current;
      station.problems = stored.problems ?? [];
      station.warnings = stored.warnings ?? [];
      return station;
    });
    writer.history = record.history ?? [];
    writer.proposal = record.proposal ?? null;
    return writer;
  }
}
