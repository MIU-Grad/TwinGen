/*
 * The pipeline behind the Station Builder page (agent.html): clarify → spec → approve → build → review, one station build
 * at a time per build record, each step on the model and "runs on" the crew settings give it
 * when the step starts (D17, D18). The order is decided by the orchestrator's LangGraph graph
 * (graph.mjs, D22, D51): it calls these methods as its steps; this file does each step's work.
 *
 *   clarifier: agent/clarifier (Conversation + the checklist rules) on the chat sandbox or a mock
 *   spec:      agent/spec-writer (SpecWriter + the five check layers) on the sandbox or a mock;
 *              a line of several stations: LineSpecWriter (line-writer.mjs), a line spec plus one
 *              station spec per station, approved together (step 1.3, D43)
 *   build:     agent/pilot/run-pilot.sh --spec (the builder in its sandbox, D28) or a replay;
 *              a line: the product, each station and the program-written line, one after
 *              another (line-build.mjs, step 1.4, D44)
 *   review:    agent/review/run-loop.sh (screens, visual review, fixes; D32) or a replay
 *   sim:       a line that passed: the simulation crew models it (Sim modeller → Sim validator →
 *              Sim fixer, agent/sim/modeller.mjs, inside line-build.mjs; batch 5, D46)
 *   simulation the Simulation step on the accepted model: settings, the overview experiment,
 *              what-ifs, the Analyst's plan → run → report, a run to play in 3D (simulation.mjs;
 *              batches 6 and 7, D48)
 *
 * Every agent call goes into the build's ledger (who, which model and effort, runs on, cost).
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Conversation, clarifierPrompt, turnSchema } from '../clarifier/conversation.mjs';
import { TOPIC_TITLES, stationBrief, upgradeBrief, upgradeTurn } from '../clarifier/brief.mjs';
import { maxQuestions } from '../clarifier/checklist.mjs';
import { checkSpec } from '../spec-writer/checks.mjs';
import { describeChanges, diffSpecs, labelFor, parsePointer } from '../spec-writer/patch.mjs';
import { LineSpecWriter } from '../spec-writer/line-writer.mjs';
import { existingStations, lineSpecWriterPrompt, specWriterPrompt } from '../spec-writer/prompt.mjs';
import { SpecWriter, ownFields } from '../spec-writer/writer.mjs';
import { MODEL_IDS } from './crew.mjs';
import { LineBuild, reviewSettings, simSettings } from './line-build.mjs';
import { MockSpecWriter, mockClarifierEngine, mockClarifierSuggestion, mockLineCalls, mockSet, mockSpecSuggestion, wait } from './mock.mjs';
import { readLoopLine, readSummary } from './records.mjs';
import { REPO, sandboxCall, sandboxChatEngine } from './sandbox.mjs';
import { Simulation, settleSimulation, simulationRefusal, simulationView } from './simulation.mjs';
import { readLine } from './transcript.mjs';

const rel = (file) => path.relative(REPO, file);
const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
};
const readText = (file) => {
  try { return readFileSync(file, 'utf8'); } catch { return null; }
};
const MAX_EVENTS = 240;

export class BusyError extends Error {}

export class Pipeline {
  constructor({ store, hub, pool, crew }) {
    this.store = store;
    this.hub = hub;
    this.pool = pool;
    this.crew = crew;
    this.children = new Map();
  }

  // ---- Shared ------------------------------------------------------------------------------

  publish(build) {
    this.store.save(build);
    this.hub.emit({ type: 'build', id: build.id, build: view(build) });
  }

  progress(build, text) {
    this.hub.emit({ type: 'progress', id: build.id, text, at: new Date().toISOString() });
  }

  config(role) {
    const choice = this.crew().roles[role];
    return { runsOn: choice.runsOn, model: choice.model, effort: choice.effort, mock: choice.mock };
  }

  /** For the sandbox: marks the step as waiting for the sandbox image (busy.preparing), so the page can say so. */
  preparing(build) {
    return (on) => {
      if (!build.busy) return;
      build.busy.preparing = on || undefined;
      this.publish(build);
    };
  }

  ledger(build, entry) {
    build.ledger.push({ at: new Date().toISOString(), ...entry, costUsd: Math.round((entry.costUsd ?? 0) * 1e6) / 1e6 });
  }

  /** Runs one step of a build in the background; the page follows it through the events. */
  job(build, role, label, task) {
    if (build.busy) throw new BusyError(`${build.busy.label}: wait for it to finish.`);
    build.busy = { role, label, startedAt: new Date().toISOString() };
    build.error = null;
    this.publish(build);
    const run = (async () => {
      try {
        await task();
      } catch (error) {
        build.error = String(error?.message ?? error);
        for (const stage of ['build', 'review']) {
          if (build[stage]?.status === 'running') {
            build[stage].status = 'failed';
            build[stage].finishedAt = new Date().toISOString();
          }
        }
        // A line build: the step that was running failed with it, and so did its simulation.
        build.build?.steps?.forEach((step) => {
          if (step.status === 'running') Object.assign(step, { status: 'failed', finishedAt: new Date().toISOString(), result: step.result ?? { why: build.error } });
        });
        const sim = build.build?.sim;
        if (sim?.status === 'running') Object.assign(sim, { status: 'failed', phase: null, why: build.error, finishedAt: new Date().toISOString() });
        settleSimulation(build, build.error);
      } finally {
        build.busy = null;
        this.publish(build);
      }
    })();
    return run;
  }

  // ---- Clarifier (D33) ---------------------------------------------------------------------

  conversation(build) {
    const record = build.clarifier;
    if (!record.runsOn) Object.assign(record, this.config('clarifier'), { generation: 1 });
    const onSnapshot = (snapshot) => { record.engine = snapshot; };
    const engine = record.runsOn === 'mock'
      ? mockClarifierEngine({ setId: record.mock, cursor: record.engine?.cursor ?? 0, onSnapshot })
      : sandboxChatEngine({ pool: this.pool, buildId: build.id, key: `clarifier-${record.generation}`, model: record.model, system: clarifierPrompt(), schema: turnSchema(), effort: record.effort, resume: record.engine, onSnapshot, onPreparing: this.preparing(build) });
    if (record.runsOn === 'mock') record.mock = engine.setId;
    const conversation = new Conversation({
      engine,
      onEvent: (event) => {
        if (event.type === 'repair') this.progress(build, `The checker sent the reply back (${event.problems.length} problem${event.problems.length === 1 ? '' : 's'}); asking again.`);
      },
    });
    if (record.state) conversation.state = record.state;
    return conversation;
  }

  clarifierSend(build, text) {
    const message = String(text ?? '').trim();
    if (!message) throw new Error('Write a message first.');
    if (message.length > 8000) throw new Error('That message is too long (8,000 characters at most).');
    if (build.clarifier.done) throw new Error('The brief is confirmed. Change the spec instead.');
    return this.job(build, 'clarifier', 'The clarifier is replying', async () => {
      const conversation = this.conversation(build);
      const entry = await conversation.send(message);
      const record = build.clarifier;
      record.log.push({ at: new Date().toISOString(), user: entry.user, turn: entry.turn, problems: entry.problems, repairs: entry.repairs.length, costUsd: entry.costUsd, ms: entry.ms });
      record.state = conversation.state;
      record.done = conversation.done;
      record.costUsd += entry.costUsd;
      this.ledger(build, { role: 'clarifier', what: `turn ${record.log.length} (${entry.turn.kind})`, model: record.runsOn === 'mock' ? `mock:${record.mock}` : record.model, effort: record.effort, runsOn: record.runsOn, costUsd: entry.costUsd, ms: entry.ms });
      const station = conversation.brief?.station;
      if (station && (build.title === 'New station' || build.titleFromBrief)) {
        build.title = station.charAt(0).toUpperCase() + station.slice(1);
        build.titleFromBrief = true;
      }
    });
  }

  clarifierRestart(build) {
    if (build.spec) throw new Error('A spec is already written from this brief.');
    if (build.busy) throw new BusyError(`${build.busy.label}: wait for it to finish.`);
    const generation = (build.clarifier.generation ?? 1) + 1;
    build.clarifier = { runsOn: null, model: null, effort: null, mock: null, log: [], state: null, done: false, engine: null, costUsd: 0 };
    // A new session key, so the sandbox starts a fresh conversation.
    Object.assign(build.clarifier, this.config('clarifier'), { generation });
    this.publish(build);
  }

  // ---- Spec writer (D35) -------------------------------------------------------------------

  /**
   * Is this brief a line of several stations? Those go to the line spec writer (step 1.3): a line
   * spec plus one station spec per station. A line of one stays on the station path until the
   * builder builds lines (step 1.4), so its Mock recordings and its build keep working.
   */
  isLine(build) {
    return (upgradeBrief(build.clarifier.state?.brief)?.stations?.length ?? 0) > 1;
  }

  /** The brief the station spec writer reads for a line of one: its 17-topic station brief (brief.mjs stationBrief). */
  specBrief(build) {
    const brief = upgradeBrief(build.clarifier.state?.brief);
    if (!brief) return null;
    if (brief.stations.length !== 1) throw new Error(`This brief describes a line of ${brief.stations.length} stations; the line spec writer writes it.`);
    return stationBrief(brief, brief.stations[0].id);
  }

  /** The line spec writer for a line of several stations, going on from the build record. */
  lineWriter(build) {
    const record = build.spec;
    const brief = upgradeBrief(build.clarifier.state?.brief);
    const call = (system) => sandboxCall({ pool: this.pool, buildId: build.id, model: record.model, system, effort: record.effort, onPreparing: this.preparing(build) });
    // On Mock: the saved line run answers the model's calls (mock.mjs mockLineCalls); the rest is real.
    const mock = record.runsOn === 'mock' ? mockLineCalls({ setId: record.mock }) : null;
    if (mock) record.mock = mock.setId;
    return LineSpecWriter.fromRecord(record.kind === 'line' ? record : null, {
      call: mock?.call ?? call(specWriterPrompt()),
      callLine: mock?.callLine ?? call(lineSpecWriterPrompt()),
      brief,
      stations: existingStations(),
      onEvent: (event) => {
        if (event.type === 'station') this.progress(build, `Writing ${event.code} ${event.name}'s spec (${event.index + 1} of ${brief.stations.length}).`);
        if (event.type === 'repair') this.progress(build, `The checks found ${event.problems.length} problem${event.problems.length === 1 ? '' : 's'} in ${event.doc === 'line' ? 'the line spec' : `${event.code}'s spec`}; fixing ${event.problems.length === 1 ? 'it' : 'them'}.`);
        this.writingProgress(build, event);
      },
    });
  }

  writer(build) {
    const record = build.spec;
    if (this.isLine(build)) return this.lineWriter(build);
    const brief = this.specBrief(build);
    const options = { brief, stations: existingStations(), onEvent: (event) => {
      if (event.type === 'repair') this.progress(build, `The checks found ${event.problems.length} problem${event.problems.length === 1 ? '' : 's'}; the spec writer is fixing ${event.problems.length === 1 ? 'it' : 'them'}.`);
      this.writingProgress(build, { ...event, code: event.code ?? 'station' });
    } };
    const writer = record.runsOn === 'mock'
      ? new MockSpecWriter({ ...options, setId: record.mock, cursor: record.mockCursor ?? 0 })
      : new SpecWriter({ ...options, call: sandboxCall({ pool: this.pool, buildId: build.id, model: record.model, system: specWriterPrompt(), effort: record.effort, onPreparing: this.preparing(build) }) });
    if (record.runsOn === 'mock') record.mock = writer.setId;
    if (record.current) {
      writer.spec = record.current;
      writer.problems = record.problems ?? [];
      writer.warnings = record.warnings ?? [];
      writer.history = record.history ?? [];
      writer.proposal = record.proposal ?? null;
    }
    return writer;
  }

  /** The calls a writer made since `from`, into the ledger. */
  ledgerCalls(build, writer, from) {
    const record = build.spec;
    writer.log.slice(from).forEach((call) => {
      record.costUsd += call.costUsd ?? 0;
      this.ledger(build, { role: 'specWriter', what: call.purpose, model: record.runsOn === 'mock' ? `mock:${record.mock}` : record.model, effort: record.effort, runsOn: record.runsOn, costUsd: call.costUsd ?? 0, ms: call.ms ?? 0 });
    });
  }

  saveWriter(build, writer) {
    const record = build.spec;
    if (writer instanceof LineSpecWriter) {
      Object.assign(record, writer.toRecord());
      return;
    }
    record.current = writer.spec;
    record.problems = writer.problems;
    record.warnings = writer.warnings;
    record.history = writer.history.map((entry) => ({ at: entry.at ?? new Date().toISOString(), ...entry }));
    record.proposal = writer.proposal;
    if (writer.cursor != null) record.mockCursor = writer.cursor;
  }

  assertIdle(build) {
    if (build.busy) throw new BusyError(`${build.busy.label}: wait for it to finish.`);
  }

  specWrite(build) {
    this.assertIdle(build);
    if (!build.clarifier.done) throw new Error('Confirm the brief with the clarifier first.');
    if (build.spec?.current) throw new Error('The spec is already written.');
    build.spec = { ...this.config('specWriter'), current: null, problems: [], warnings: [], history: [], proposal: null, thread: [], message: null, costUsd: 0, approvedAt: null, progress: writingPlan(build, this.isLine(build)), partial: null };
    return this.job(build, 'specWriter', 'The spec writer is writing the spec', async () => {
      const writer = this.writer(build);
      if (!this.isLine(build)) this.writingProgress(build, { type: 'doc', code: 'station', status: 'writing' });
      const written = await writer.write();
      this.saveWriter(build, writer);
      this.writingProgress(build, { type: 'finished' });
      build.spec.message = written.message;
      build.spec.repairs = typeof written.repairs === 'number' ? written.repairs : written.repairs.length;
      this.ledgerCalls(build, writer, 0);
    });
  }

  /**
   * The writing screen's progress (real, from the writers' events): which document is being
   * written, checked or fixed, since when, with which problems, and the documents already done,
   * which the page shows while the others are written. Each event publishes the build.
   */
  writingProgress(build, event) {
    const record = build.spec;
    const progress = record?.progress;
    if (!progress || record.current) return;
    const now = new Date().toISOString();
    const item = progress.items.find((entry) => entry.key === (event.doc === 'layout' ? 'Layout' : event.doc === 'line' ? 'Line' : event.code));
    const begin = (entry, status) => {
      if (!entry.startedAt) entry.startedAt = now;
      entry.status = status;
      progress.now = entry.key;
    };
    if (event.type === 'call') {
      progress.calls += 1;
      progress.spentUsd += event.costUsd ?? 0;
      const [code, purpose] = event.purpose.startsWith('line ') ? [progress.now === 'Layout' ? 'Layout' : 'Line', event.purpose.slice(5)] : event.purpose.includes(' ') ? event.purpose.split(' ') : ['station', event.purpose];
      const called = progress.items.find((entry) => entry.key === code);
      // The model's reply is in: plain code checks it now.
      if (called && called.status !== 'done' && ['write', 'repair'].includes(purpose)) called.status = 'checking';
    } else if (event.type === 'station' && item) {
      begin(item, 'writing');
    } else if (event.type === 'repair' && item) {
      begin(item, 'repairing');
      item.rounds += 1;
      item.problems = event.problems.length;
      item.found = event.problems.slice(0, 3);
    } else if (event.type === 'doc' && item) {
      if (event.status === 'writing') begin(item, 'writing');
      if (event.status === 'done') {
        Object.assign(item, { status: 'done', endedAt: now, problems: event.problems ?? 0, found: [] });
        if (event.spec && event.doc === 'line') record.partial = { ...(record.partial ?? { stations: [] }), line: structuredClone(event.spec) };
        else if (event.spec && event.doc !== 'layout') record.partial = { line: record.partial?.line ?? null, stations: [...(record.partial?.stations ?? []), { id: event.doc, code: event.code, spec: structuredClone(event.spec) }] };
      }
    } else if (event.type === 'finished') {
      for (const entry of progress.items) if (entry.status !== 'done') Object.assign(entry, { status: 'done', startedAt: entry.startedAt ?? now, endedAt: now });
      progress.now = null;
    }
    this.publish(build);
  }

  specChange(build, request) {
    const text = String(request ?? '').trim();
    if (!text) throw new Error('Say what to change.');
    if (text.length > 4000) throw new Error('That request is too long (4,000 characters at most).');
    const record = build.spec;
    if (!record?.current) throw new Error('There is no spec yet.');
    if (record.current.meta.status === 'approved') throw new Error('The spec is approved; it can no longer change here.');
    if (record.proposal) throw new Error('Accept or reject the change shown first.');
    return this.job(build, 'specWriter', 'The spec writer is working on your change', async () => {
      const writer = this.writer(build);
      const from = writer.log.length;
      const result = await writer.propose(text);
      this.saveWriter(build, writer);
      record.thread.push({ at: new Date().toISOString(), request: text, kind: result.kind, message: result.message, lines: result.lines, problems: result.problems, warnings: result.warnings ?? [], ignoredOwned: result.ignoredOwned ?? [], outcome: result.kind === 'changes' ? 'pending' : 'none', mockRequest: result.mockRequest ?? null });
      this.ledgerCalls(build, writer, from);
    });
  }

  specDecide(build, accept) {
    const record = build.spec;
    if (!record?.proposal) throw new Error('There is no change waiting.');
    if (build.busy) throw new BusyError(`${build.busy.label}: wait for it to finish.`);
    const writer = this.writer(build);
    if (accept) writer.accept();
    else writer.reject();
    this.saveWriter(build, writer);
    const last = record.thread.findLast((entry) => entry.outcome === 'pending');
    if (last) {
      last.outcome = accept ? 'accepted' : 'rejected';
      if (accept) last.revision = record.current.meta.revision;
    }
    this.publish(build);
  }

  /** Back to an earlier revision, as a new revision (version history with undo, D12). */
  specRevert(build, revision) {
    const record = build.spec;
    if (!record?.current) throw new Error('There is no spec yet.');
    if (record.current.meta.status === 'approved') throw new Error('The spec is approved.');
    if (record.proposal) throw new Error('Accept or reject the change shown first.');
    if (build.busy) throw new BusyError(`${build.busy.label}: wait for it to finish.`);
    if (record.kind === 'line') {
      const writer = this.writer(build);
      writer.revert(revision);
      this.saveWriter(build, writer);
      this.publish(build);
      return;
    }
    const target = record.history.find((entry) => entry.revision === Number(revision));
    if (!target || target.revision === record.current.meta.revision) throw new Error('No such earlier revision.');
    const before = record.current;
    const next = ownFields(structuredClone(target.spec), { revision: before.meta.revision + 1, status: 'draft', before });
    next.meta.id = before.meta.id;
    const checked = checkSpec(next, { brief: this.specBrief(build), mode: 'change', before, stations: existingStations() });
    const lines = describeChanges(diffSpecs(before, next), before, next);
    record.current = next;
    record.problems = checked.problems;
    record.warnings = checked.warnings;
    record.history.push({ at: new Date().toISOString(), revision: next.meta.revision, spec: structuredClone(next), request: `Back to revision ${target.revision}`, lines });
    this.publish(build);
  }

  specApprove(build) {
    const record = build.spec;
    if (build.busy) throw new BusyError(`${build.busy.label}: wait for it to finish.`);
    if (record?.proposal) throw new Error('Accept or reject the change shown first.');
    const writer = this.writer(build);
    writer.approve(); // refuses while the checks still list problems
    this.saveWriter(build, writer);
    record.approvedAt = new Date().toISOString();
    if (record.kind === 'line') {
      // The line spec, and each station's spec by its id: what the line builder (step 1.4) starts from.
      writeFileSync(path.join(this.store.folder(build.id), 'line-spec.approved.json'), `${JSON.stringify(record.current, null, 2)}\n`);
      record.stations.forEach((station) => writeFileSync(path.join(this.store.folder(build.id), `spec.${station.id}.approved.json`), `${JSON.stringify(station.current, null, 2)}\n`));
    } else {
      writeFileSync(path.join(this.store.folder(build.id), 'spec.approved.json'), `${JSON.stringify(record.current, null, 2)}\n`);
    }
    this.ledger(build, { role: 'you', what: `approved revision ${record.current.meta.revision}`, runsOn: 'local', costUsd: 0 });
    this.publish(build);
  }

  // ---- Builder (the pilot, D28) ------------------------------------------------------------

  liveSandboxBusy() {
    const running = this.store.list().find((other) => (other.build?.status === 'running' && other.build.runsOn !== 'mock') || (other.review?.status === 'running' && other.review.runsOn !== 'mock'));
    if (running) return `“${running.title}” is using the build sandbox. One build or review runs at a time.`;
    return null;
  }

  buildStart(build) {
    this.assertIdle(build);
    const spec = build.spec?.current;
    if (spec?.meta?.status !== 'approved') throw new Error('Approve the spec first.');
    if (build.build?.status === 'running') throw new Error('The build is already running.');
    const config = this.config('builder');
    if (config.runsOn !== 'mock') {
      const busy = this.liveSandboxBusy();
      if (busy) throw new BusyError(busy);
    }
    if (build.spec.kind === 'line') {
      // A line: the product, then each station, then the line the program joins (line-build.mjs).
      // Each station is reviewed after its build, the whole line after its check (step 1.6).
      // Then the simulation crew models the line that passed (batch 5).
      build.build = LineBuild.start(build, config, { reviewer: this.config('reviewer'), fixer: this.config('fixer'), ...this.simCrew() });
      build.review = null;
      const line = new LineBuild(this, build);
      return this.job(build, 'builder', 'The builder is building the line', () => (config.runsOn === 'mock' ? line.replay() : line.live()));
    }
    build.build = { ...config, status: 'running', startedAt: new Date().toISOString(), finishedAt: null, events: [], lines: [], station: null, run: null, costUsd: 0, result: null };
    build.review = null;
    return this.job(build, 'builder', 'The builder is writing the station', () => (config.runsOn === 'mock' ? this.buildReplay(build) : this.buildLive(build)));
  }

  /**
   * A failed or stopped step of a line build, again (line-build.mjs retry): that step, the later
   * ones that never ran because of it, then the line check. The product or a station is a new
   * Builder run in the sandbox (one at a time); the line step alone runs on this computer, free.
   */
  stepRetry(build, key, { review = false } = {}) {
    this.assertIdle(build);
    if (review) return this.stepReviewAgain(build, key);
    const refusal = LineBuild.retryRefusal(build, key);
    if (refusal) throw new Error(refusal);
    const plan = LineBuild.retryPlan(build.build, key);
    const settings = this.lineReviewSettings(build);
    // The line check runs on this computer; a build or a review needs the sandbox.
    const needsSandbox = settings.on || plan.some((i) => build.build.steps[i].key !== 'line');
    if (needsSandbox) {
      const busy = this.liveSandboxBusy();
      if (busy) throw new BusyError(busy);
    }
    LineBuild.retryStart(build, key, { settings });
    // The line runs again, so it is modelled again, on the Sim modeller and fixer chosen now.
    build.build.sim = { ...(build.build.sim ?? {}), ...this.lineSimSettings() };
    build.review = null;
    const line = new LineBuild(this, build);
    const step = build.build.steps.find((item) => item.key === key);
    return this.job(build, 'builder', key === 'line' ? 'Checking the line again' : `Building ${step.code} again`, () => line.retry());
  }

  /** The crew's Sim modeller and Sim fixer, for LineBuild.start. */
  simCrew() {
    return { simModeller: this.config('simModeller'), simFixer: this.config('simFixer') };
  }

  /** What a line's simulation runs on now. */
  lineSimSettings() {
    const { simModeller, simFixer } = this.simCrew();
    return simSettings(simModeller, simFixer);
  }

  /**
   * Model again: the simulation crew models a line that passed, once more (a new model, the 3D
   * line recorded again). Live, the Sim modeller and fixer run in the chat sandbox and the model
   * in the no-network one.
   */
  simAgain(build) {
    this.assertIdle(build);
    const settings = this.lineSimSettings();
    const refusal = LineBuild.simRefusal(build, settings);
    if (refusal) throw new Error(refusal);
    LineBuild.simStart(build, settings);
    const line = new LineBuild(this, build);
    return this.job(build, 'simModeller', 'The simulation crew is modelling the line', () => line.simAgain());
  }

  // ---- The Simulation step (batches 6 and 7, simulation.mjs) ---------------------------------

  simulation(build) {
    return new Simulation(this, build, { pace: this.simPace ?? 1 });
  }

  /** The settings form (shift, target, money): checked by code, then saved. Quick, so no job. */
  simSettingsSave(build, body) {
    this.assertIdle(build);
    this.simulation(build).saveSettings(body);
  }

  /** The KPI cards and charts: the base case, each investment and the run without breakdowns. */
  simExperiment(build) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.ready();
    return this.job(build, 'experiment', 'Running the shifts', () => sim.overview());
  }

  simWhatIf(build, body) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.ready();
    return this.job(build, 'experiment', 'Running a what-if', () => sim.whatIf(body));
  }

  simAnalystMessage(build, body) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.ready();
    const refusal = sim.analystRefusal('message');
    if (refusal) throw new Error(refusal);
    if (!String(body?.text ?? '').trim()) throw new Error('Write a question first.');
    return this.job(build, 'analyst', 'The Analyst is planning', () => sim.analystMessage(body.text));
  }

  simAnalystRun(build) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.ready();
    const refusal = sim.analystRefusal('run');
    if (refusal) throw new Error(refusal);
    return this.job(build, 'analyst', 'Running the Analyst\'s plan', () => sim.analystRun());
  }

  simAnalystRestart(build) {
    this.assertIdle(build);
    this.simulation(build).analystRestart();
  }

  /** A run of a scenario as a twinlog, for "Play in 3D" (GET, not a job: the page waits for it). */
  simLog(build, query) {
    return this.simulation(build).log(query);
  }

  /** One whole shift with its KPI timeline, for watching it in the step (batch 8; GET, not a job). */
  simShift(build, query) {
    return this.simulation(build).shift(query);
  }

  /** Saved scenarios (batch 8): quick, so no job. */
  simSave(build, body) {
    this.assertIdle(build);
    this.simulation(build).saveScenario(body);
  }

  simForget(build, body) {
    this.assertIdle(build);
    this.simulation(build).forgetScenario(body);
  }

  /**
   * The twin's line scene plays SimPy by default (batch 8, 8d): the newest build of this line with
   * an accepted model gives the base case's run (seed 1), or null when there is none.
   */
  async lineSimLog(line) {
    const build = this.store.list().find((candidate) => candidate.build?.line === line && !simulationRefusal(candidate));
    if (!build) return null;
    return { build: build.id, log: await this.simulation(build).log({ scenario: 'base', seed: 1 }) };
  }

  /** What a line's reviews run on now: the crew's reviewer and fixer (they may have changed since the build). */
  lineReviewSettings(build) {
    return reviewSettings(build.build, this.config('reviewer'), this.config('fixer'));
  }

  /** Review again: the review → fix loop on one built station of a line, or on the whole line. */
  stepReviewAgain(build, key) {
    const settings = this.lineReviewSettings(build);
    const refusal = LineBuild.reviewRefusal(build, key, settings);
    if (refusal) throw new Error(refusal);
    const busy = this.liveSandboxBusy();
    if (busy) throw new BusyError(busy);
    LineBuild.retryStart(build, key, { review: true, settings });
    const line = new LineBuild(this, build);
    const step = build.build.steps.find((item) => item.key === key);
    return this.job(build, 'reviewer', key === 'line' ? 'Reviewing the whole line again' : `Reviewing ${step.code} again`, () => line.retry());
  }

  pushEvent(build, record, event) {
    record.events.push(event);
    if (record.events.length > MAX_EVENTS) record.events.splice(0, record.events.length - MAX_EVENTS);
    this.hub.emit({ type: 'event', id: build.id, stage: record === build.build ? 'build' : 'review', event });
  }

  async buildReplay(build) {
    const record = build.build;
    const { entry, data } = mockSet('builder', record.mock, (set) => set.kind !== 'line');
    record.mock = entry.id;
    record.station = data.station;
    record.model = data.model;
    const last = Math.max(1, ...data.events.map((event) => event.t ?? 0));
    const span = 40_000;
    let clock = 0;
    for (const event of data.events) {
      const due = ((event.t ?? 0) / last) * span;
      await wait(Math.max(0, due - clock));
      clock = Math.max(clock, due);
      if (record.status !== 'running') return;
      this.pushEvent(build, record, { ...event, replayAt: new Date().toISOString() });
    }
    record.result = { summary: data.summary, report: data.report, notes: data.notes, shots: data.shots, recordedCostUsd: data.summary.costUsd };
    record.status = data.report.passed ? 'passed' : 'failed';
    record.finishedAt = new Date().toISOString();
    this.ledger(build, { role: 'builder', what: 'build (replay)', model: `mock:${entry.id}`, runsOn: 'mock', costUsd: 0 });
  }

  buildSlug(spec, model) {
    const base = `${spec.meta.id}-${model}`;
    if (!existsSync(path.join(REPO, 'src/station/generated', base))) return { slug: base, tag: '' };
    for (let tag = 2; tag < 100; tag += 1) {
      if (!existsSync(path.join(REPO, 'src/station/generated', `${base}-${tag}`))) return { slug: `${base}-${tag}`, tag: String(tag) };
    }
    throw new Error('Too many builds of this station already exist in src/station/generated/.');
  }

  async buildLive(build) {
    const record = build.build;
    const spec = build.spec.current;
    const specFile = path.join(this.store.folder(build.id), 'spec.approved.json');
    const { slug, tag } = this.buildSlug(spec, record.model);
    record.station = slug;
    const args = ['agent/pilot/run-pilot.sh', record.model, ...(tag ? [tag] : []), '--spec', specFile];
    const env = { ...process.env, PILOT_EFFORT: record.effort ?? '' };
    let tail = null;
    const code = await this.spawnScript(build, 'build', args, env, (line) => {
      const match = line.match(/Record: (.+)$/); // the path may hold spaces
      if (match && !record.run) {
        record.run = rel(match[1]);
        tail = this.tailTranscript(build, record, path.join(match[1], 'transcript.jsonl'));
      }
    });
    tail?.stop();
    record.finishedAt = new Date().toISOString();
    const runDir = record.run ? path.join(REPO, record.run) : null;
    const summary = runDir ? readSummary(readText(path.join(runDir, 'summary.txt'))) : null;
    const report = runDir ? readJson(path.join(runDir, 'verify-out', slug, 'report.json')) : null;
    if (record.status === 'stopped') return;
    if (!summary?.model) {
      record.status = 'failed';
      throw new Error(`The builder didn't start: ${record.lines.at(-1) ?? `run-pilot.sh exited ${code}`}`);
    }
    record.costUsd = summary.costUsd ?? 0;
    record.result = { summary, report: report ? compactReport(report) : null, notes: readText(path.join(REPO, 'src/station/generated', slug, 'NOTES.md')), shots: report ? reportShots(report, runDir, slug) : [] };
    const criteria = record.result.report?.criteria ?? [];
    record.status = summary.exitStatus === 0 && report?.passed && criteria.every((criterion) => criterion.result !== 'fail') ? 'passed' : 'failed';
    this.ledger(build, { role: 'builder', what: `build ${slug}`, model: record.model, effort: record.effort, runsOn: record.runsOn, costUsd: record.costUsd, ms: (summary.minutes ?? 0) * 60_000 });
  }

  /** Follows a stream-json transcript while the sandbox writes it. */
  tailTranscript(build, record, file) {
    let offset = 0;
    let rest = '';
    const read = () => {
      if (!existsSync(file)) return;
      const size = statSync(file).size;
      if (size <= offset) return;
      const handle = openSync(file, 'r');
      const buffer = Buffer.alloc(size - offset);
      readSync(handle, buffer, 0, buffer.length, offset);
      closeSync(handle);
      offset = size;
      const lines = `${rest}${buffer.toString('utf8')}`.split('\n');
      rest = lines.pop();
      const started = Date.parse(record.startedAt);
      for (const line of lines) {
        const event = readLine(line);
        if (!event) continue;
        if (event.kind === 'result' && event.costUsd != null) record.costUsd = event.costUsd;
        this.pushEvent(build, record, { ...event, t: event.at ? Math.round((Date.parse(event.at) - started) / 1000) : null });
      }
    };
    const timer = setInterval(() => {
      read();
      this.store.save(build);
    }, 2000);
    return { stop: () => { clearInterval(timer); read(); } };
  }

  /** The page's short form of a verify report, and its screenshots (for line-build.mjs too). */
  compactReport(report) {
    return compactReport(report);
  }

  reportShots(report, runDir, slug, verifyDir) {
    return reportShots(report, runDir, slug, verifyDir);
  }

  /** Runs a script with bash from the repo root, its output lines into the record. */
  spawnScript(build, stage, args, env, onLine) {
    const record = build[stage];
    return new Promise((resolve) => {
      const child = spawn('bash', args, { cwd: REPO, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
      this.children.set(`${build.id}:${stage}`, child);
      const take = (chunk) => String(chunk).split('\n').map((line) => line.trim()).filter(Boolean).forEach((line) => {
        record.lines.push(line);
        if (record.lines.length > 80) record.lines.splice(0, record.lines.length - 80);
        this.hub.emit({ type: 'line', id: build.id, stage, line });
        onLine(line);
      });
      child.stdout.on('data', take);
      child.stderr.on('data', take);
      child.on('close', (code) => {
        this.children.delete(`${build.id}:${stage}`);
        resolve(code);
      });
    });
  }

  stop(build, stage) {
    const record = build[stage];
    if (record?.status !== 'running') throw new Error('Nothing is running.');
    record.status = 'stopped';
    record.finishedAt = new Date().toISOString();
    const child = this.children.get(`${build.id}:${stage}`);
    if (child) {
      try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
      for (const name of stage === 'build' ? ['twingen-pilot', 'twingen-pilot-check', 'twingen-fix'] : ['twingen-fix']) spawnSync('docker', ['stop', '-t', '20', name], { stdio: 'ignore' });
    }
    this.publish(build);
  }

  // ---- Review loop (D32) -------------------------------------------------------------------

  reviewStart(build) {
    this.assertIdle(build);
    if (!['passed', 'failed'].includes(build.build?.status)) throw new Error('Build the station first.');
    if (build.build.kind === 'line') throw new Error('A line is reviewed inside its Build step: each station after its build, then the whole line. Use Review again on a step whose review wasn\'t accepted.');
    if (build.review?.status === 'running') throw new Error('The review is already running.');
    const reviewer = this.config('reviewer');
    const fixer = this.config('fixer');
    const mock = reviewer.runsOn === 'mock' || fixer.runsOn === 'mock';
    if (!mock && build.build.runsOn === 'mock') throw new Error('The build was a replay, so there is no station of this build to review. Put the reviewer on Mock, or build it for real.');
    if (!mock) {
      const busy = this.liveSandboxBusy();
      if (busy) throw new BusyError(busy);
    }
    build.review = { runsOn: mock ? 'mock' : reviewer.runsOn, reviewer: reviewer.model, reviewerEffort: reviewer.effort, fixer: fixer.model, fixerEffort: fixer.effort, mock: reviewer.mock ?? fixer.mock, status: 'running', startedAt: new Date().toISOString(), finishedAt: null, station: mock ? null : build.build.station, loop: null, lines: [], events: [], rounds: [], end: null, costUsd: 0 };
    return this.job(build, 'reviewer', 'The visual review loop is running', () => (mock ? this.reviewReplay(build) : this.reviewLive(build)));
  }

  async reviewReplay(build) {
    const record = build.review;
    const { entry, data } = mockSet('reviewer', record.mock);
    record.mock = entry.id;
    record.station = data.station;
    record.reviewer = data.reviewer;
    record.fixer = data.builder;
    for (const line of data.lines) {
      await wait(2200);
      if (record.status !== 'running') return;
      record.lines.push(line);
      this.hub.emit({ type: 'line', id: build.id, stage: 'review', line });
      const event = readLoopLine(line);
      if (event?.kind === 'review') {
        const round = data.rounds.find((item) => item.round === event.round);
        record.rounds.push({ ...event, costUsd: 0, recordedCostUsd: event.costUsd, review: round.review, shots: round.shots, fix: null });
      }
      if (event?.kind === 'fix') {
        const round = record.rounds.find((item) => item.round === event.round - 1);
        if (round) round.fix = { ...event, costUsd: 0, recordedCostUsd: event.costUsd };
      }
      if (event?.kind === 'end') record.end = event;
      this.publish(build);
    }
    record.status = record.end?.accepted ? 'accepted' : 'handedOver';
    record.finishedAt = new Date().toISOString();
    this.ledger(build, { role: 'reviewer', what: 'review loop (replay)', model: `mock:${entry.id}`, runsOn: 'mock', costUsd: 0 });
  }

  /**
   * One run-loop.sh run (the review → fix loop) for `slug`, its rounds into `record` (a station
   * build's review, or a step's review in a line build: reviewer, fixer, their efforts, runsOn,
   * loop, rounds, end, costUsd). Its output lines go to build[stage]. Resolves to the exit code.
   */
  runReviewLoop(build, stage, record, slug, env, what = '') {
    const startedMs = Date.now();
    const loopsDir = path.join(REPO, 'agent/review/runs/loop');
    const findLoop = (line) => {
      if (record.loop) return;
      const named = line.match(/^loop record: (.+)$/); // the path may hold spaces
      if (named) {
        record.loop = rel(named[1]);
        return;
      }
      if (!existsSync(loopsDir)) return;
      const found = readdirSync(loopsDir).filter((name) => name.startsWith(`${slug}-`) && statSync(path.join(loopsDir, name)).mtimeMs >= startedMs - 60_000).sort().at(-1);
      if (found) record.loop = rel(path.join(loopsDir, found));
    };
    const label = what ? `${what} ` : '';
    return this.spawnScript(build, stage, ['agent/review/run-loop.sh', slug, record.fixer, record.reviewer], env, (line) => {
      findLoop(line);
      const event = readLoopLine(line);
      if (!event) return;
      if (event.kind === 'review') {
        const dir = path.join(REPO, record.loop ?? '', `round${event.round}`);
        const review = readJson(path.join(dir, 'packet/reviews', record.reviewer, 'review.json'));
        record.rounds.push({ ...event, review, shots: review ? roundShots(review, dir) : {}, fix: null });
        record.costUsd += event.costUsd ?? 0;
        this.ledger(build, { role: 'reviewer', what: `${label}review ${event.round}`, model: record.reviewer, effort: record.reviewerEffort, runsOn: record.runsOn, costUsd: event.costUsd ?? 0 });
      }
      if (event.kind === 'fix') {
        const round = record.rounds.find((item) => item.round === event.round - 1);
        if (round) round.fix = event;
        record.costUsd += event.costUsd ?? 0;
        this.ledger(build, { role: 'fixer', what: `${label}fix ${event.round}`, model: record.fixer, effort: record.fixerEffort, runsOn: record.runsOn, costUsd: event.costUsd ?? 0, ms: (event.minutes ?? 0) * 60_000 });
      }
      if (event.kind === 'end') record.end = event;
      this.publish(build);
    });
  }

  async reviewLive(build) {
    const record = build.review;
    const env = { ...process.env, REVIEW_EFFORT: record.reviewerEffort ?? '', PILOT_EFFORT: record.fixerEffort ?? '' };
    const code = await this.runReviewLoop(build, 'review', record, record.station, env);
    if (record.status === 'stopped') return;
    record.finishedAt = new Date().toISOString();
    if (!record.end) {
      record.status = 'failed';
      throw new Error(`The review loop stopped early: ${record.lines.at(-1) ?? `run-loop.sh exited ${code}`}`);
    }
    record.status = record.end.accepted ? 'accepted' : 'handedOver';
  }
}

// ---- What the page gets ----------------------------------------------------------------------

function compactReport(report) {
  return {
    passed: report.passed,
    time: report.time,
    triangles: report.triangles,
    meshes: report.meshes,
    problems: report.problems ?? [],
    warnings: report.warnings ?? [],
    consoleErrors: (report.consoleErrors ?? []).length,
    criteria: (report.spec?.results ?? []).map(({ id, text, checkedBy, result, detail }) => ({ id, text, checkedBy, result, detail: detail ?? null })),
  };
}

/** The report's screenshots (the files in the run's verify-out), the plain views first. */
function reportShots(report, runDir, slug, verifyDir = path.join(runDir, 'verify-out')) {
  const items = [...(report.screenshots ?? []), ...(report.review ?? []).flatMap((criterion) => criterion.screenshots.map((shot) => ({ ...shot, criterion: criterion.id })))];
  const seen = new Set();
  return items.map((item) => {
    const file = path.join(verifyDir, slug, path.basename(item.file));
    if (seen.has(file) || !existsSync(file)) return null;
    seen.add(file);
    return { file: rel(file), time: item.time, cam: item.cam, criterion: item.criterion ?? null };
  }).filter(Boolean);
}

/** Screenshot name in a review → its file in the round's packet. */
function roundShots(review, dir) {
  const names = [...review.criteria.flatMap((criterion) => criterion.problems), ...review.otherProblems].flatMap((problem) => problem.screenshots);
  return Object.fromEntries([...new Set(names)].map((name) => [name, path.join(dir, 'packet', name)]).filter(([, file]) => existsSync(file)).map(([name, file]) => [name, rel(file)]));
}

/** Which stage the build is at, for the list and the spine. */
/**
 * What the writing screen lists before the first event: for a line, the line spec, each station
 * (by its code from the brief) and the layout check; for one station, its spec.
 */
function writingPlan(build, isLine) {
  const brief = upgradeBrief(build.clarifier.state?.brief);
  const entry = (key, code, name, does) => ({ key, code, name, does, status: 'waiting', startedAt: null, endedAt: null, rounds: 0, problems: 0, found: [] });
  const stations = brief?.stations ?? [];
  const items = isLine
    ? [
      entry('Line', 'Line', 'The line spec', 'The product and its stages, the stations in order, the layout and the belt'),
      ...stations.map((station) => entry(station.code, station.code, station.name, 'Its machines, its steps and their times, its size, and what the checks will test')),
      entry('Layout', 'Floor', 'The line on the floor', 'Every station laid out as the line spec says, checked for overlaps and against the floor'),
    ]
    : [entry('station', stations[0]?.code ?? 'ST1', stations[0]?.name ?? build.title, 'Its machines, its steps and their times, its size, and what the checks will test')];
  return { items, now: null, calls: 0, spentUsd: 0, startedAt: new Date().toISOString() };
}

/** A spec's guesses with the words of the fields they point at, for the page. */
function withLabels(spec) {
  return spec?.assumptions?.map((assumption) => ({
    ...assumption,
    refLabels: (assumption.refs ?? []).map((ref) => {
      try { return labelFor(spec, parsePointer(ref)); } catch { return ref; }
    }),
  })) ?? null;
}

/**
 * A line's documents for the page (step 1.3): the line spec, then each station's spec, each with
 * its own guesses, problems and warnings. The approve and change buttons act on all of them.
 */
function lineDocuments(spec) {
  return [
    { doc: 'line', code: 'Line', name: spec.current.meta.name, current: spec.current, assumptions: withLabels(spec.current), problems: spec.lineProblems ?? [], warnings: spec.lineWarnings ?? [] },
    ...(spec.stations ?? []).map((station) => ({ doc: station.id, code: station.code, name: station.current?.meta?.name ?? station.code, current: station.current, assumptions: withLabels(station.current), problems: station.problems ?? [], warnings: station.warnings ?? [] })),
  ];
}

function partialDocuments(partial) {
  return [
    ...(partial.line ? [{ doc: 'line', code: 'Line', name: partial.line.meta?.name ?? 'The line', current: partial.line, assumptions: withLabels(partial.line), problems: [], warnings: [] }] : []),
    ...partial.stations.map((station) => ({ doc: station.id, code: station.code, name: station.spec?.meta?.name ?? station.code, current: station.spec, assumptions: withLabels(station.spec), problems: [], warnings: [] })),
  ];
}

export function stageOf(build) {
  if (!build.clarifier?.done) return 'describe';
  if (build.spec?.current?.meta?.status !== 'approved') return 'spec';
  if (!build.build || build.build.status === 'running' || build.build.status === 'stopped') return 'build';
  // A line is reviewed inside its Build step (each station, then the whole line): a finished line build is the end.
  if (build.build.kind === 'line') return 'done';
  if (!build.review || build.review.status === 'running' || build.review.status === 'stopped') return 'review';
  return 'done';
}

export function view(build) {
  const clarifier = build.clarifier;
  const spec = build.spec;
  const assumptions = withLabels(spec?.current);
  const isLine = spec?.kind === 'line' && Boolean(spec.current);
  return {
    id: build.id,
    title: build.title,
    createdAt: build.createdAt,
    updatedAt: build.updatedAt,
    stage: stageOf(build),
    busy: build.busy,
    error: build.error,
    clarifier: {
      runsOn: clarifier.runsOn,
      model: clarifier.model,
      modelId: MODEL_IDS[clarifier.model] ?? null,
      effort: clarifier.effort,
      mock: clarifier.mock,
      // A build saved before D42 has a one-station brief; the page always reads the line shape.
      log: clarifier.log.map((entry) => (entry.turn ? { ...entry, turn: upgradeTurn(entry.turn) } : entry)),
      brief: upgradeBrief(clarifier.state?.brief ?? null),
      questionsAsked: clarifier.state?.questionsAsked ?? 0,
      questionLimit: maxQuestions(upgradeBrief(clarifier.state?.brief ?? null)?.stations?.length ?? 1),
      done: clarifier.done,
      costUsd: clarifier.costUsd,
      topicTitles: TOPIC_TITLES,
      suggestion: clarifier.runsOn === 'mock' && !clarifier.done ? mockClarifierSuggestion(clarifier.mock, clarifier.engine?.cursor ?? 0) : null,
    },
    spec: spec && {
      runsOn: spec.runsOn,
      model: spec.model,
      effort: spec.effort,
      mock: spec.mock,
      current: spec.current,
      assumptions,
      problems: spec.problems,
      warnings: spec.warnings,
      approvable: Boolean(spec.current) && spec.problems.length === 0 && !spec.proposal && spec.current.meta.status !== 'approved'
        && (!isLine || (spec.stations?.length === spec.current.stations?.length && spec.stations.every((station) => station.current))),
      kind: isLine ? 'line' : 'station',
      progress: spec.current ? null : spec.progress ?? null,
      // The documents already written, while the others still are (a line, step 1.3).
      partial: !spec.current && spec.partial ? partialDocuments(spec.partial) : null,
      documents: isLine ? lineDocuments(spec) : null,
      history: spec.history.map(({ revision, request, lines, at }) => ({ revision, request, lines, at })),
      proposal: spec.proposal && { request: spec.proposal.request, message: spec.proposal.message, problems: spec.proposal.problems, warnings: spec.proposal.warnings, lines: isLine ? spec.proposal.lines : describeChanges(spec.proposal.changes, spec.current, spec.proposal.spec) },
      thread: spec.thread,
      message: spec.message,
      repairs: spec.repairs ?? 0,
      costUsd: spec.costUsd,
      approvedAt: spec.approvedAt,
      suggestion: spec.runsOn === 'mock' && spec.current && spec.current.meta.status !== 'approved' ? mockSpecSuggestion(spec.mock, spec.mockCursor ?? 0) : null,
    },
    build: build.build,
    review: build.review,
    simulation: simulationView(build),
    ledger: build.ledger,
    costUsd: Math.round(build.ledger.reduce((sum, entry) => sum + (entry.costUsd ?? 0), 0) * 100) / 100,
  };
}

/** A short line per build for the list. */
export function summary(build) {
  const full = view(build);
  return {
    id: full.id,
    title: full.title,
    stage: full.stage,
    busy: full.busy,
    error: full.error,
    updatedAt: full.updatedAt,
    createdAt: full.createdAt,
    costUsd: full.costUsd,
    station: build.build?.station ?? null,
    buildStatus: build.build?.status ?? null,
    reviewStatus: build.review?.status ?? null,
    openTopics: full.clarifier.brief?.topics?.filter((topic) => topic.source === 'open').length ?? null,
    turns: full.clarifier.log.length,
    lastReply: full.clarifier.log.at(-1)?.turn?.kind ?? null,
    guesses: full.spec?.assumptions?.length ?? null,
    specStatus: full.spec?.current?.meta?.status ?? null,
    revision: full.spec?.current?.meta?.revision ?? null,
    runsOn: [full.clarifier.runsOn, full.spec?.runsOn, build.build?.runsOn, build.review?.runsOn].filter(Boolean),
  };
}
