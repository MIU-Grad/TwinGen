/*
 * The part editor (#50, D46, docs/STATION_BUILDER_AGENT.md section 27): a sentence about one
 * clicked part of a generated line, or several similar ones chosen together, becomes a checked candidate version of that line, for the user
 * to keep or not. Any generated line works: everything is read from the line's own folder.
 *
 *   const editor = new PartEditing({ crew: () => crew });
 *   editor.view(line)               what the page shows (GET /agent-api/lines/<line>)
 *   editor.edit(line, body)         starts an edit; the page follows it through view()
 *   editor.keep(line, n) · discard(line, n) · undo(line) · save(line) → { saved } · stop(line)
 *
 * One edit at a time on this machine. The model answers with text edits (no tools, D46 C); plain
 * code checks them (apply.mjs) and builds and runs the line with them (check-edit.mjs). A reply
 * that fails goes back with the reasons, at most twice.
 *
 * When the request turns the part into another kind of thing, the first call says so and a second
 * agent takes over (D47, section 28): it designs the new part itself on a workbench (bench.mjs),
 * where it can change the station's code, run and measure it and look at pictures of it. What it
 * ends with passes the same gate: a check by plain code (check-replace.mjs).
 */
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClaudeCliEngine } from '../clarifier/engine-claude-cli.mjs';
import { applyReply } from './apply.mjs';
import { Bench } from './bench.mjs';
import { BENCH, serveBench } from './bench-server.mjs';
import { runSceneCheck } from './check-run.mjs';
import { claudeEnv, findClaude } from './claude-command.mjs';
import { buildContext, productNames, readLine, readTargets } from './context.mjs';
import { mockEditEngine } from './mock.mjs';
import { findPictures } from './pictures.mjs';
import { REPLY_SCHEMA, SYSTEM, againMessage, firstMessage, repairMessage, untouchedMessage } from './prompt.mjs';
import { REPLACE_SCHEMA, REPLACE_SYSTEM, replaceAgainMessage, replaceMessage, replaceRepairMessage } from './replace-prompt.mjs';
import { LineVersions } from './versions.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RECORDS = path.join(REPO, 'agent/edits');
const REPAIRS = 2;
// Answers take seconds, a long one a minute and a half: after this the call hangs, and a first one is made again.
const CALL_TIMEOUT_MS = 150_000;
// Several parts at once: the same change written in the files of several stations.
const SEVERAL_TIMEOUT_MS = 300_000;
const NO_ANSWER = /timed out after/;
// A replacement is one long call: the model designs, tests and looks until it is satisfied.
const REPLACE_TIMEOUT_MS = 45 * 60_000;
const REPLACE_BUDGET_USD = 8;
const LONGEST_REQUEST = 1000;

export class EditError extends Error {}
class Stopped extends Error {}

/** Every edit asked for, one line each, with what it cost (spent.mjs adds it up). */
export const editLog = (records = RECORDS) => path.join(records, 'log.jsonl');
export function readEditLog(records = RECORDS) {
  const file = editLog(records);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
}

/**
 * The model on the user's own Claude Code, or the Mock editor (D18, D52: a saved edit, else plain rules). `replace`: the agent that
 * replaces a part, which works with the tools of its bench. `several`: more than one part is chosen.
 */
export function engineFor(choice, { replace = false, several = false } = {}) {
  if (choice.runsOn === 'mock') return mockEditEngine({ setId: choice.mock });
  const command = findClaude();
  if (!command) throw new EditError('Claude Code was not found on this computer. Install it and sign in (run claude once), or set TWINGEN_CLAUDE to where it is.');
  return createClaudeCliEngine({
    model: choice.model,
    effort: choice.effort,
    system: replace ? REPLACE_SYSTEM : SYSTEM,
    schema: replace ? REPLACE_SCHEMA : REPLY_SCHEMA,
    timeoutMs: replace ? REPLACE_TIMEOUT_MS : several ? SEVERAL_TIMEOUT_MS : CALL_TIMEOUT_MS,
    ...(replace ? { budgetUsd: REPLACE_BUDGET_USD } : {}),
    cwd: mkdtempSync(path.join(os.tmpdir(), 'twingen-edit-')),
    command,
    // Its own tools are listed from the start, and a test of the line may take minutes.
    env: { ...claudeEnv(), ...(replace ? { ENABLE_TOOL_SEARCH: 'false', MCP_TOOL_TIMEOUT: '600000', MAX_MCP_OUTPUT_TOKENS: '60000' } : {}) },
  });
}

/** What went wrong with the call, in words the user can act on. */
function callProblem(error) {
  const { message } = error;
  if (/not logged in|\/login|authentication|401|invalid api key/i.test(message)) return 'Claude Code is not signed in on this computer. Run claude once, sign in with your Claude plan, and try again.';
  if (NO_ANSWER.test(message)) return 'Claude gave no answer in time, so nothing was changed. Try again in a moment.';
  if (/limit|429|overloaded|529/i.test(message) && !/budget/i.test(message)) return `Claude can't take the request now: ${message.replace(/^claude:\s*(success|error)?\s*/i, '')}`;
  return message;
}

/** The chosen parts in a few words, for the log. */
const partName = ([first, ...more]) => (more.length ? `${first.name} and ${more.length} more` : first.name);

const REFUSED = { edits: [], spec: [], also: [] };

export class PartEditing {
  constructor({ crew, station, records = RECORDS, engine = engineFor, check = runSceneCheck, pictures = findPictures }) {
    this.crew = crew;
    this.options = { ...(station ? { station } : {}), records };
    this.records = records;
    this.engine = engine;
    this.check = check;
    this.pictures = pictures;
    this.jobs = new Map(); // line → the edit being made, or its result
    this.sessions = new Map(); // line → the model's conversation about one part
  }

  get choice() {
    return this.crew().roles.partEditor;
  }

  versions(line) {
    return new LineVersions(line, this.options);
  }

  view(line) {
    const versions = this.versions(line);
    const { current, versions: list } = versions.state;
    const kept = [];
    for (let n = current; n != null; n = versions.entry(n).parent) kept.push(n);
    const job = this.jobs.get(line);
    return {
      line,
      current,
      // Where the page loads the version from; null is the line as it was built.
      folder: current == null ? null : path.basename(versions.folder()),
      edits: kept.map((n) => list.find((entry) => entry.n === n)).map(({ n, request, message, at }) => ({ n, request, message, at })),
      ...readLine(versions.folder()),
      // A candidate brings its own specs: a replaced part has another name there.
      job: job ? { ...job, folder: job.n ? path.basename(versions.folder(job.n)) : null, stations: job.n ? readLine(versions.folder(job.n)).stations : null } : null,
      crew: { runsOn: this.choice.runsOn, model: this.choice.model },
    };
  }

  get running() {
    return [...this.jobs.values()].find((job) => job.status === 'running') ?? null;
  }

  edit(line, body) {
    if (this.running) throw new EditError('An edit is already being made. Wait for it, or stop it.');
    const request = String(body?.request ?? '').trim();
    if (!request) throw new EditError('Say what should change.');
    if (request.length > LONGEST_REQUEST) throw new EditError(`Keep the request under ${LONGEST_REQUEST} characters.`);
    const versions = this.versions(line);
    const folder = versions.folder();
    const read = readLine(folder);
    const targets = readTargets(body, read);
    // A candidate that was not kept makes room for the next try.
    const last = this.jobs.get(line);
    if (last?.n && !versions.entry(last.n).kept) versions.discard(last.n);
    const job = { status: 'running', stage: 'asking', request, part: partName(targets), choice: targets.map(({ station, path: steps, all }) => ({ station, path: steps, all })), startedAt: new Date().toISOString(), costUsd: 0, n: null, message: null, advice: null, suggestions: [], times: null, lines: [], also: [], untouched: [], error: null };
    this.jobs.set(line, job);
    this.active = { job, stop: () => {} };
    const done = this.make({ line, job, versions, folder, read, targets, request })
      .catch((error) => {
        job.status = error instanceof Stopped ? 'stopped' : 'failed';
        job.error = error instanceof Stopped ? null : callProblem(error);
        this.endSession(line);
      })
      .finally(() => {
        job.stage = null;
        job.doing = null;
        this.active = null;
        this.log(line, job);
      });
    this.done = done;
    return this.view(line);
  }

  async make({ line, job, versions, folder, read, targets, request }) {
    const [target] = targets;
    const several = targets.length > 1;
    const { active } = this;
    const alive = () => { if (active.stopped) throw new Stopped('stopped'); };
    const context = buildContext(folder, read, targets);
    // "No, darker than that": the same choice of the same version goes on in the same conversation.
    const about = JSON.stringify([folder, job.choice, this.choice]);
    let session = this.sessions.get(line);
    const again = session?.about === about;
    if (!again) {
      this.endSession(line);
      session = { about, engine: this.engine(this.choice, { several }) };
    }
    this.sessions.set(line, session);
    if (session.bench) {
      session.bench.versions = versions;
      await this.replace({ line, job, versions, session, request, text: replaceAgainMessage(request), active, alive });
      return;
    }

    let text = again ? againMessage(request) : firstMessage(context, request);
    let reminded = false;
    for (let attempt = 0; ; attempt += 1) {
      job.stage = attempt ? 'repairing' : 'asking';
      active.stop = () => session.engine.stop?.();
      // The Mock editor (D52) writes its edit from the context itself; a model ignores these.
      const ask = () => session.engine.send(text, { line, target, targets, request, context, read });
      const { output, costUsd = 0 } = await ask().catch((error) => {
        alive();
        if (again || attempt || !NO_ANSWER.test(error.message)) throw error;
        session.engine = this.engine(this.choice, { several });
        return ask();
      }).catch((error) => { alive(); throw error; });
      job.costUsd += costUsd;
      alive();
      const reply = { ...REFUSED, ...output };
      if (reply.kind === 'replace' && (several || target.belt)) {
        Object.assign(job, { status: 'refused', message: several ? 'Another kind of part is designed and tested for one place at a time. Choose one of them, keep the result, and then do the next.' : 'The belts between the stations can be wider, narrower or another colour, but not another kind of thing.' });
        return;
      }
      if (reply.kind === 'replace') {
        if (target.product || !target.machine) {
          Object.assign(job, { status: 'refused', message: target.product ? 'That would change what the line makes, not how. Only parts of machines can be replaced by another kind.' : 'The whole station is chosen. Choose the machine or the part you want replaced, and ask again.' });
          return;
        }
        const more = buildContext(folder, read, target, { replace: true });
        const bench = new Bench({ versions, folder, read, target, context: more, request, check: this.check, pictures: this.choice.runsOn === 'mock' ? null : await this.pictures() });
        Object.assign(session, { engine: this.engine(this.choice, { replace: true }), bench });
        await this.replace({ line, job, versions, session, request, text: replaceMessage(more, request), active, alive });
        return;
      }
      if (reply.kind === 'refuse') {
        Object.assign(job, { status: 'refused', message: reply.message });
        return;
      }
      job.stage = 'checking';
      targets.forEach((one) => { one.also = reply.also; });
      const { files, specs, lines, problems } = applyReply(folder, read, targets, context, reply);
      let checked = { also: [] };
      let entry = null;
      if (!problems.length) {
        entry = versions.propose({ files, specs, request, lines });
        try {
          checked = await this.check({
            before: folder,
            after: versions.folder(entry.n),
            target: targets,
            stations: read.stations.map((station) => ({ folder: station.folder, code: station.code, machines: station.spec.equipment.map((item) => item.id) })),
            products: productNames(read),
            product: target.product ? { id: read.line.product.id, stages: read.line.product.stages.map(({ stage }) => stage) } : null,
          }, { onStart: (child) => { active.stop = () => child.kill(); } });
          alive();
          problems.push(...checked.problems);
        } catch (error) {
          versions.discard(entry.n);
          alive();
          throw error;
        }
      }
      const untouched = checked.untouched ?? [];
      const namesOf = (list) => list.map((index) => [read.stations.find((item) => item.folder === targets[index].station)?.code, targets[index].name].filter(Boolean).join(' '));
      // Forgotten, or already as asked: the model is asked once, then the user is told.
      if (!problems.length && untouched.length && !reminded && attempt < REPAIRS) {
        reminded = true;
        versions.discard(entry.n);
        text = untouchedMessage(namesOf(untouched));
        continue;
      }
      if (!problems.length) {
        versions.describe(entry.n, { message: reply.message });
        job.checkSeconds = Math.round((checked.ms ?? 0) / 100) / 10;
        Object.assign(job, { status: 'ready', n: entry.n, message: reply.message, advice: reply.advice || null, lines, untouched: namesOf(untouched), also: [...new Set(checked.also.map((id) => read.stations.filter((item) => targets.some((one) => one.station === item.folder)).flatMap((item) => item.spec.equipment).find((item) => item.id === id)?.name ?? id))] });
        return;
      }
      if (entry) versions.discard(entry.n);
      job.problems = [...(job.problems ?? []), problems];
      if (attempt === REPAIRS) {
        this.endSession(line);
        Object.assign(job, { status: 'failed', error: `The editor could not make this change without breaking something else, so nothing was changed. The last check said: ${problems[0]}.` });
        return;
      }
      text = repairMessage(problems);
    }
  }

  /** The agent at its bench, until what lies there passes the check or it says that it can't be done. */
  async replace({ line, job, versions, session, request, text, active, alive }) {
    const { bench, engine } = session;
    Object.assign(job, { stage: 'replacing', kind: 'replace' });
    bench.request = request;
    bench.onDoing = (doing) => { job.doing = doing; };
    bench.onStart = (child) => { active.child = child; };
    active.stop = () => {
      bench.closed = true;
      active.child?.kill();
      engine.stop?.();
    };
    bench.pictures?.warm?.();
    const server = await serveBench(bench);
    try {
      for (let attempt = 0; ; attempt += 1) {
        const { output, costUsd = 0 } = await engine.send(text, { mcp: { name: BENCH, config: server.config }, bench, line, request }).catch((error) => { alive(); throw error; });
        job.costUsd += costUsd;
        alive();
        const { kind, message, advice = '', suggestions = [] } = output;
        Object.assign(job, { suggestions, tried: { ...bench.counts } });
        if (kind === 'impossible') {
          bench.drop();
          Object.assign(job, { status: 'refused', message, advice: advice || null });
          return;
        }
        job.doing = 'Testing it on the running line';
        const { problems, facts, also, ms } = await bench.verdict();
        alive();
        if (!problems.length) {
          // The version on the bench is the candidate; the bench keeps the design, to go on from.
          const { lines } = bench.write();
          const entry = bench.take();
          versions.describe(entry.n, { message });
          const named = (id) => bench.station.spec.equipment.find((item) => item.id === id)?.name ?? id;
          Object.assign(job, { status: 'ready', n: entry.n, message, advice: advice || null, times: facts && { station: facts.station, unit: facts.unitSeconds, line: facts.lineSeconds }, lines, also: also.map(named), checkSeconds: Math.round((ms ?? 0) / 100) / 10 });
          return;
        }
        job.problems = [...(job.problems ?? []), problems];
        if (attempt === REPAIRS) {
          this.endSession(line);
          Object.assign(job, { status: 'failed', error: `The new part could not be made to work here, so nothing was changed. The last check said: ${problems[0]}.` });
          return;
        }
        text = replaceRepairMessage(problems);
      }
    } finally {
      server.close();
    }
  }

  endSession(line) {
    this.sessions.get(line)?.bench?.clear();
    this.sessions.delete(line);
  }

  stop(line) {
    if (this.jobs.get(line)?.status !== 'running' || !this.active) return this.view(line);
    this.active.stopped = true;
    this.active.stop();
    return this.view(line);
  }

  idle(line) {
    if (this.jobs.get(line)?.status === 'running') throw new EditError('An edit is being made. Wait for it, or stop it.');
    return this.versions(line);
  }

  keep(line, n) {
    this.idle(line).keep(n);
    this.close(line);
    return this.view(line);
  }

  discard(line, n) {
    const versions = this.idle(line);
    if (versions.state.versions.some((entry) => entry.n === n)) versions.discard(n);
    this.close(line);
    return this.view(line);
  }

  undo(line) {
    this.idle(line).undo();
    this.close(line);
    return this.view(line);
  }

  save(line) {
    const saved = this.idle(line).save();
    this.close(line);
    return { saved };
  }

  close(line) {
    this.jobs.delete(line);
    this.endSession(line);
  }

  log(line, { startedAt, request, part, kind = 'look', status, costUsd, error, message, advice, checkSeconds, times, tried, problems = [] }) {
    mkdirSync(this.records, { recursive: true });
    const { model, runsOn } = this.choice;
    const seconds = Math.round((Date.now() - new Date(startedAt)) / 1000);
    appendFileSync(editLog(this.records), `${JSON.stringify({ at: startedAt, line, part, request, kind, status, model, runsOn, costUsd, seconds, checkSeconds, error, problems, ...(kind === 'replace' ? { message, advice, times, tried } : {}) })}\n`);
  }
}
