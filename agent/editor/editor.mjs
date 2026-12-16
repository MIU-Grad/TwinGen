/*
 * The part editor (#50, D45, docs/STATION_BUILDER_AGENT.md section 27): a sentence about one
 * clicked part of a generated line becomes a checked candidate version of that line, for the user
 * to keep or not. Any generated line works: everything is read from the line's own folder.
 *
 *   const editor = new PartEditing({ crew: () => crew });
 *   editor.view(line)               what the page shows (GET /agent-api/lines/<line>)
 *   editor.edit(line, body)         starts an edit; the page follows it through view()
 *   editor.keep(line, n) · discard(line, n) · undo(line) · save(line) → { saved } · stop(line)
 *
 * One edit at a time on this machine. The model answers with text edits (no tools, D45 C); plain
 * code checks them (apply.mjs) and builds and runs the line with them (check-edit.mjs). A reply
 * that fails goes back with the reasons, at most twice.
 */
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClaudeCliEngine } from '../clarifier/engine-claude-cli.mjs';
import { applyReply } from './apply.mjs';
import { runSceneCheck } from './check-run.mjs';
import { claudeEnv, findClaude } from './claude-command.mjs';
import { buildContext, productNames, readLine, readTarget } from './context.mjs';
import { mockEditEngine } from './mock.mjs';
import { REPLY_SCHEMA, SYSTEM, againMessage, firstMessage, repairMessage } from './prompt.mjs';
import { LineVersions } from './versions.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RECORDS = path.join(REPO, 'agent/edits');
const REPAIRS = 2;
const CALL_TIMEOUT_MS = 300_000;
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

/** The model on the user's own Claude Code, or a saved edit on Mock (D18). */
export function engineFor(choice) {
  if (choice.runsOn === 'mock') return mockEditEngine({ setId: choice.mock });
  const command = findClaude();
  if (!command) throw new EditError('Claude Code was not found on this computer. Install it and sign in (run claude once), or set TWINGEN_CLAUDE to where it is.');
  return createClaudeCliEngine({
    model: choice.model,
    effort: choice.effort,
    system: SYSTEM,
    schema: REPLY_SCHEMA,
    timeoutMs: CALL_TIMEOUT_MS,
    cwd: mkdtempSync(path.join(os.tmpdir(), 'twingen-edit-')),
    command,
    env: claudeEnv(),
  });
}

/** What went wrong with the call, in words the user can act on. */
function callProblem(error) {
  const { message } = error;
  if (/not logged in|\/login|authentication|401|invalid api key/i.test(message)) return 'Claude Code is not signed in on this computer. Run claude once, sign in with your Claude plan, and try again.';
  if (/limit|429|overloaded|529/i.test(message) && !/budget/i.test(message)) return `Claude can't take the request now: ${message.replace(/^claude:\s*(success|error)?\s*/i, '')}`;
  return message;
}

const REFUSED = { edits: [], spec: [], also: [] };

export class PartEditing {
  constructor({ crew, station, records = RECORDS, engine = engineFor, check = runSceneCheck }) {
    this.crew = crew;
    this.options = { ...(station ? { station } : {}), records };
    this.records = records;
    this.engine = engine;
    this.check = check;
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
      job: job ? { ...job, folder: job.n ? path.basename(versions.folder(job.n)) : null } : null,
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
    const target = readTarget(body, read);
    // A candidate that was not kept makes room for the next try.
    const last = this.jobs.get(line);
    if (last?.n && !versions.entry(last.n).kept) versions.discard(last.n);
    const job = { status: 'running', stage: 'asking', request, part: target.name, choice: { station: target.station, path: target.path, all: target.all }, startedAt: new Date().toISOString(), costUsd: 0, n: null, message: null, lines: [], also: [], error: null };
    this.jobs.set(line, job);
    this.active = { job, stop: () => {} };
    const done = this.make({ line, job, versions, folder, read, target, request })
      .catch((error) => {
        job.status = error instanceof Stopped ? 'stopped' : 'failed';
        job.error = error instanceof Stopped ? null : callProblem(error);
        this.sessions.delete(line);
      })
      .finally(() => {
        job.stage = null;
        this.active = null;
        this.log(line, job);
      });
    this.done = done;
    return this.view(line);
  }

  async make({ line, job, versions, folder, read, target, request }) {
    const { active } = this;
    const alive = () => { if (active.stopped) throw new Stopped('stopped'); };
    const context = buildContext(folder, read, target);
    // "No, darker than that": the same part of the same version goes on in the same conversation.
    const about = JSON.stringify([folder, target.station, target.path, target.all, this.choice]);
    let session = this.sessions.get(line);
    const again = session?.about === about;
    if (!again) session = { about, engine: this.engine(this.choice) };
    this.sessions.set(line, session);

    let text = again ? againMessage(request) : firstMessage(context, request);
    for (let attempt = 0; ; attempt += 1) {
      job.stage = attempt ? 'repairing' : 'asking';
      active.stop = () => session.engine.stop?.();
      const { output, costUsd = 0 } = await session.engine.send(text, { line, target, request }).catch((error) => { alive(); throw error; });
      job.costUsd += costUsd;
      alive();
      const reply = { ...REFUSED, ...output };
      if (reply.kind === 'refuse') {
        Object.assign(job, { status: 'refused', message: reply.message });
        return;
      }
      job.stage = 'checking';
      target.also = reply.also;
      const { files, specs, lines, problems } = applyReply(folder, read, target, context, reply);
      let checked = { also: [] };
      let entry = null;
      if (!problems.length) {
        entry = versions.propose({ files, specs, request, lines });
        try {
          checked = await this.check({
            before: folder,
            after: versions.folder(entry.n),
            target,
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
      if (!problems.length) {
        versions.describe(entry.n, { message: reply.message });
        job.checkSeconds = Math.round((checked.ms ?? 0) / 100) / 10;
        Object.assign(job, { status: 'ready', n: entry.n, message: reply.message, lines, also: checked.also.map((id) => read.stations.find((item) => item.folder === target.station)?.spec.equipment.find((item) => item.id === id)?.name ?? id) });
        return;
      }
      if (entry) versions.discard(entry.n);
      job.problems = [...(job.problems ?? []), problems];
      if (attempt === REPAIRS) {
        this.sessions.delete(line);
        Object.assign(job, { status: 'failed', error: `The editor could not make this change without breaking something else, so nothing was changed. The last check said: ${problems[0]}.` });
        return;
      }
      text = repairMessage(problems);
    }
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
    this.sessions.delete(line);
  }

  log(line, { startedAt, request, part, status, costUsd, error, checkSeconds, problems = [] }) {
    mkdirSync(this.records, { recursive: true });
    const { model, runsOn } = this.choice;
    const seconds = Math.round((Date.now() - new Date(startedAt)) / 1000);
    appendFileSync(editLog(this.records), `${JSON.stringify({ at: startedAt, line, part, request, status, model, runsOn, costUsd, seconds, checkSeconds, error, problems })}\n`);
  }
}
