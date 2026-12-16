/*
 * The spec writer's loop (D35), independent of the model and the provider. Every call is
 * stateless: the system prompt (prompt.mjs) plus one message holding the brief, the current spec
 * and the request, so nothing depends on a chat history, and the step-12 LangGraph node can do
 * the same. `call(text)` is anything that sends one message to a fresh conversation and returns
 * `{ output, costUsd, ms, usage }` with the model's plain-text reply:
 *   engine-claude-cli.mjs (the clarifier's)   Claude Code with no tools (until step 12)
 *   (step 12)                                 a LangChain chat model through OpenRouter (D30)
 *
 *   const writer = new SpecWriter({ call, brief, stations });
 *   await writer.write();                     → { spec, message, problems, warnings, repairs }
 *   await writer.propose('make it 10 s');     → { kind, message, changes, lines, problems }
 *   writer.accept();  writer.reject();        the proposal becomes revision n + 1, or is dropped
 *   writer.approve();                         status 'approved', every assumption confirmed
 *
 * After every reply, plain code checks the spec (checks.mjs). Problems go back to the writer as a
 * <checker> message, at most MAX_REPAIRS times; the validator's warnings go back once with them.
 * A spec that still has problems is kept but can't be approved.
 *
 * A station of a line (D40, step 1.3) is written by the same class, driven by LineSpecWriter
 * (line-writer.mjs) with four more options:
 *   line          the line spec, passed to checkSpec (same-line neighbours count)
 *   context()     more data blocks for every message (the line spec, this station's place)
 *   fill(spec)    sets the fields the line decides, after ownFields, on every spec (D43)
 *   extraChecks(spec) → [problem]   the line's cross-checks that concern this station
 */
import { applyPatch, describeChanges, diffSpecs } from './patch.mjs';
import { checkSpec, OWNED_PATHS } from './checks.mjs';

export const MAX_REPAIRS = 3;

/** Keys of the reply itself; any other key a reply carries at its top belongs in the spec. */
const REPLY_KEYS = new Set(['message', 'spec', 'kind', 'patch']);

/**
 * The model's reply as an object: the JSON, with any stray text or code fence around it removed.
 * `{ value, error, recovered }`: `value` is null and `error` says why when the reply holds no
 * valid JSON. `recovered` lists the spec sections put back after a brace closed the spec too early.
 */
export function readReply(text) {
  if (text && typeof text === 'object') return { value: text, error: null, recovered: [] };
  const raw = String(text ?? '').trim();
  const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  const body = fenced ? fenced[1] : raw;
  let error;
  try {
    return { value: JSON.parse(body), error: null, recovered: [] };
  } catch (caught) {
    error = caught.message;
  }
  const span = firstObjectSpan(body);
  if (!span) return { value: null, error, recovered: [] };
  let value;
  try {
    value = JSON.parse(body.slice(span.start, span.end));
  } catch (caught) {
    return { value: null, error: caught.message, recovered: [] };
  }
  // A long reply sometimes closes the spec one brace too early: `…"acceptance":[…]}},
  // "simulation":{…},"assumptions":[…]}}`. The rest is then more keys; put them back.
  const rest = body.slice(span.end).trim();
  const recovered = [];
  if (rest.startsWith(',')) {
    let tail = `{${rest.slice(1)}`;
    for (let attempt = 0; attempt < 4 && tail.endsWith('}'); attempt += 1) {
      try {
        const extra = JSON.parse(tail);
        for (const [key, item] of Object.entries(extra)) {
          const target = REPLY_KEYS.has(key) || !value.spec || typeof value.spec !== 'object' ? value : value.spec;
          if (!(key in target)) {
            target[key] = item;
            recovered.push(key);
          }
        }
        break;
      } catch {
        tail = tail.slice(0, -1).trimEnd();
      }
    }
  }
  return { value, error: null, recovered };
}

export const parseReply = (text) => readReply(text).value;

/** Where the first balanced {…} in a text starts and ends (braces inside strings ignored). */
export function firstObjectSpan(text) {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === '{' || char === '[') {
      depth += 1;
    } else if (char === '}' || char === ']') {
      depth -= 1;
      if (depth === 0) return { start, end: i + 1 };
    }
  }
  return null;
}

/** Data blocks for a message. Tags a user types inside their text are defused. */
export function wrap(tag, content) {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  const defused = text.replace(/<(\/?)\s*(brief|current_spec|user_message|checker|line_spec|line_station|station_specs)\b/gi, '‹$1$2');
  return `<${tag}>\n${defused}\n</${tag}>`;
}

export function checkerMessage(problems, warnings = []) {
  const lines = ['Your last reply has these problems. Reply "changes" with a patch on the current spec that fixes all of them:'];
  lines.push(...problems.map((problem) => `- ${problem}`));
  if (warnings.length) {
    lines.push('', 'Warnings (fix them if they point at a real mistake; leave them if the value is intended):');
    lines.push(...warnings.map((warning) => `- ${warning}`));
  }
  return wrap('checker', lines.join('\n'));
}

/**
 * Sets the fields the program owns, whatever the model wrote: the format, the status, the
 * revision, the units, and whether each assumption is confirmed (only the user confirms a guess,
 * by approving; a change keeps the flags it found, a new guess starts unconfirmed).
 */
export function ownFields(spec, { revision = 1, status = 'draft', before = null } = {}) {
  if (!spec || typeof spec !== 'object') return spec;
  spec.format = 'twingen-station-spec';
  spec.formatVersion = 1;
  if (spec.meta && typeof spec.meta === 'object') {
    spec.meta.status = status;
    spec.meta.revision = revision;
    spec.meta.units = { length: 'm', time: 's', angle: 'deg' };
  }
  if (Array.isArray(spec.assumptions)) {
    const confirmed = new Map((before?.assumptions ?? []).map((assumption) => [assumption.id, assumption.confirmed === true]));
    for (const assumption of spec.assumptions) {
      if (assumption && typeof assumption === 'object') assumption.confirmed = confirmed.get(assumption.id) ?? false;
    }
  }
  return spec;
}

export class SpecWriter {
  constructor({ call, brief, stations = null, onEvent = () => {}, maxRepairs = MAX_REPAIRS, line = null, context = null, fill = null, extraChecks = null }) {
    this.call = call;
    this.brief = brief;
    this.stations = stations;
    this.line = line;
    this.context = context;
    this.fill = fill;
    this.extraChecks = extraChecks;
    /** Put before every call's purpose in the log ('ST2 write'), when several writers share one log. */
    this.label = null;
    this.onEvent = onEvent;
    this.maxRepairs = maxRepairs;
    this.spec = null;
    this.problems = [];
    this.warnings = [];
    /** Accepted versions: { revision, spec, request, lines }. */
    this.history = [];
    this.proposal = null;
    /** Every model call, for the record: { purpose, costUsd, ms, usage, reply, parseError }. */
    this.log = [];
  }

  get costUsd() {
    return this.log.reduce((sum, entry) => sum + (entry.costUsd ?? 0), 0);
  }

  get approvable() {
    return Boolean(this.spec) && this.problems.length === 0;
  }

  /** ownFields, then the fields the line decides (when this station belongs to a line). */
  own(spec, options) {
    const owned = ownFields(spec, options);
    return this.fill && owned && typeof owned === 'object' ? this.fill(owned) : owned;
  }

  /** The data blocks every message starts with: the brief, and the line's when there is one. */
  head() {
    const extra = this.context?.();
    return `${wrap('brief', this.brief)}${extra ? `\n\n${extra}` : ''}`;
  }

  /** checkSpec, plus the line's cross-checks for this station. */
  check(spec, { mode, before = null }) {
    const checked = checkSpec(spec, { brief: this.brief, mode, before, stations: this.stations, line: this.line });
    let extra;
    try {
      extra = this.extraChecks?.(spec) ?? [];
    } catch (error) {
      extra = [`/: the line checks could not read this spec (${error.message}); check its structure against the schema.`];
    }
    return extra.length ? { ...checked, problems: [...checked.problems, ...extra] } : checked;
  }

  async send(purpose, text) {
    const result = await this.call(text);
    const { value: reply, error, recovered } = readReply(result.output);
    this.lastParseError = error;
    purpose = this.label ? `${this.label} ${purpose}` : purpose;
    this.log.push({ purpose, costUsd: result.costUsd ?? 0, ms: result.ms ?? 0, usage: result.usage ?? null, chars: String(result.output ?? '').length, reply, parseError: error, recovered, raw: reply && !recovered.length ? null : String(result.output ?? '') });
    this.onEvent({ type: 'call', purpose, costUsd: result.costUsd ?? 0, ms: result.ms ?? 0 });
    return reply;
  }

  /** Writes the first spec from the brief, then repairs it until the checks pass (or give up). */
  async write() {
    let spec = null;
    let message = '';
    for (let attempt = 0; attempt <= 1 && !spec; attempt += 1) {
      const retry = attempt ? ` Your last reply was not one valid JSON object of the form {"message": "…", "spec": {…}} (${this.lastParseError ?? 'it had no "spec"'}): send it again in exactly that form, strict JSON (double quotes, no comments, no trailing commas, no text around it).` : '';
      const ask = this.line ? 'Write the station spec for this station of the line.' : 'Write the station spec for this brief.';
      const reply = await this.send('write', `${this.head()}\n\n${ask}${retry}`);
      if (reply?.spec && typeof reply.spec === 'object') {
        spec = this.own(reply.spec);
        message = String(reply.message ?? '');
      }
    }
    if (!spec) throw new Error('the spec writer returned no spec');
    const repaired = await this.repair(spec, { mode: 'write' });
    this.spec = repaired.spec;
    this.problems = repaired.problems;
    this.warnings = repaired.warnings;
    this.history = [{ revision: 1, spec: structuredClone(this.spec), request: null, lines: [] }];
    return { spec: this.spec, message, problems: this.problems, warnings: this.warnings, repairs: repaired.repairs };
  }

  /**
   * Checks a spec and sends its problems back as patches until it passes or MAX_REPAIRS rounds
   * are used. Warnings go back once, with the first round (or alone, if there are no problems).
   */
  async repair(spec, { mode, before = null }) {
    let current = spec;
    let checked = this.check(current, { mode, before });
    const repairs = [];
    let warningsSent = false;
    while (repairs.length < this.maxRepairs && (checked.problems.length || (!warningsSent && checked.warnings.length))) {
      const warnings = warningsSent ? [] : checked.warnings;
      warningsSent = true;
      repairs.push({ problems: checked.problems, warnings });
      this.onEvent({ type: 'repair', problems: checked.problems, warnings });
      const reply = await this.send('repair', `${this.head()}\n\n${wrap('current_spec', current)}\n\n${checkerMessage(checked.problems, warnings)}`);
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
      // The fields the program owns are reset, not argued about.
      current = this.own(applied.document, { revision: current.meta.revision, status: current.meta.status, before: before ?? current });
      if (before) current.meta.id = before.meta.id;
      checked = this.check(current, { mode, before });
    }
    return { spec: current, problems: checked.problems, warnings: checked.warnings, repairs };
  }

  /** A change the user asks for in chat (D12): the writer's patch, checked, as before/after lines. */
  async propose(request) {
    if (!this.spec) throw new Error('write the spec first');
    const before = this.spec;
    const reply = await this.send('change', `${this.head()}\n\n${wrap('current_spec', before)}\n\n${wrap('user_message', request)}`);
    if (!reply) {
      this.proposal = null;
      return { kind: 'noChange', message: 'Sorry, something went wrong on my side. Please ask again.', changes: [], lines: [], problems: [] };
    }
    const message = String(reply.message ?? '');
    const patch = Array.isArray(reply.patch) ? reply.patch : [];
    if (reply.kind === 'noChange' || patch.length === 0) {
      this.proposal = null;
      return { kind: 'noChange', message, changes: [], lines: [], problems: [] };
    }
    // Operations on the fields the program owns (and on the station id, fixed once a spec exists) are dropped.
    const ownedPaths = [...OWNED_PATHS, '/meta/id'];
    const owned = patch.filter((operation) => ownedPaths.some((field) => String(operation?.path ?? '') === field || String(operation?.path ?? '').startsWith(`${field}/`)));
    const allowed = patch.filter((operation) => !owned.includes(operation));
    let applied = applyPatch(before, allowed);
    let start = applied.document;
    if (applied.errors.length) {
      // Let the writer fix its own patch: the checker lists the failed operation.
      const retry = await this.send('change-repair', `${this.head()}\n\n${wrap('current_spec', before)}\n\n${wrap('user_message', request)}\n\n${checkerMessage([`patch: ${applied.errors[0]}; nothing was applied. Send the whole patch again, fixed.`])}`);
      applied = applyPatch(before, Array.isArray(retry?.patch) ? retry.patch : []);
      start = applied.errors.length ? before : applied.document;
    }
    const candidate = this.own(start, { revision: before.meta.revision, status: before.meta.status, before });
    candidate.meta.id = before.meta.id;
    const repaired = await this.repair(candidate, { mode: 'change', before });
    const changes = diffSpecs(before, repaired.spec);
    this.proposal = { request, spec: repaired.spec, problems: repaired.problems, warnings: repaired.warnings, changes, message };
    return {
      kind: changes.length ? 'changes' : 'noChange',
      message,
      changes,
      lines: describeChanges(changes, before, repaired.spec),
      problems: repaired.problems,
      warnings: repaired.warnings,
      repairs: repaired.repairs,
      ignoredOwned: owned.map((operation) => operation.path),
    };
  }

  /** The proposal becomes the next revision. */
  accept() {
    if (!this.proposal) throw new Error('no change to accept');
    const revision = this.spec.meta.revision + 1;
    this.spec = ownFields(this.proposal.spec, { revision, status: 'draft', before: this.spec });
    this.problems = this.proposal.problems;
    this.warnings = this.proposal.warnings;
    this.history.push({ revision, spec: structuredClone(this.spec), request: this.proposal.request, lines: describeChanges(this.proposal.changes, this.history.at(-1).spec, this.spec) });
    this.proposal = null;
    return this.spec;
  }

  reject() {
    this.proposal = null;
  }

  /** The user approves: the spec is final and every guess counts as checked. */
  approve() {
    if (!this.approvable) throw new Error(`the spec still has ${this.problems.length} problem(s) and can't be approved`);
    this.spec = ownFields(structuredClone(this.spec), { revision: this.spec.meta.revision, status: 'approved' });
    for (const assumption of this.spec.assumptions) assumption.confirmed = true;
    return this.spec;
  }
}
