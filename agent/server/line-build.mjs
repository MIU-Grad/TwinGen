/*
 * Building a line, station after station (step 1.4 of the line builder, D40 point 10, D44). The
 * Build step of a build whose documents are a line (build.spec.kind 'line', approved together in
 * step 1.3) runs, one at a time (the laptop's rule):
 *
 *   1. the program writes src/station/generated/<line>/line/line-spec.json and line/stations/*.json
 *      (the approved specs; agent/line-builder/line-files.mjs writeLineSpec)
 *   2. product: run-pilot.sh --line <line> --product (the builder writes <line>/product/; then the
 *      script checks it in the same offline container: verify-out/product/report.json). A line
 *      can't go on without its product: when it fails, the stations are skipped.
 *   3. each station in line order: run-pilot.sh --line <line> --station <its approved spec>
 *      (the builder writes <line>/<code>/ with the product mounted read-only, and checks it with
 *      npm run verify). A station that fails its checks doesn't stop the line: the next ones are
 *      still built, and the line check shows what that station does to the whole.
 *   4. line: the program writes <line>/line/manifest.js and line.json (writeLineFiles), then runs
 *      npm run verify on the whole line on this computer, in its headless browser (the line check:
 *      it must finish its run within the time the specs allow, at a station's triangle budget per
 *      station); the report and screenshots go to agent/pilot/runs/<line>-line-<time>/verify-out/.
 *
 * A failed (or stopped) step can run again once the build has ended ("Try again" on its row of the
 * page; retryStart, retry). That step runs, then every later step that never ran because of it
 * (the stations a failed product skipped), then the line step again, since a rebuilt product or
 * station changes the line. Steps that passed stay as they are; another failed station keeps its
 * own Try again. The product or a station is a new Builder run (paid, in the sandbox): its earlier
 * output is moved, not deleted, into its earlier run record (agent/pilot/runs/<run>/replaced-output/),
 * because run-pilot.sh builds only into a folder that doesn't exist. The line step alone is free
 * (the program writes the line, the check runs on this computer). Each step keeps what its earlier
 * tries cost (earlierCostUsd, tries); the build's status is worked out again from every step.
 *
 * On Mock the whole build replays a saved live line build (the toy-car line): each step its own
 * Builder transcript at speed, then its real result; the twin opens that saved line.
 *
 * The record (build.build, kind 'line'): status, startedAt, finishedAt, line (its folder name),
 * steps [{ key, code, name, does, status (waiting, running, passed, failed, skipped, stopped),
 * startedAt, finishedAt, run, costUsd, minutes, result, events }], now (the running step's index),
 * events and lines (the running step's, for the page's live view), costUsd.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expectedRunSeconds, lineSlug, stationFolder, stationId, writeLineFiles, writeLineSpec } from '../line-builder/line-files.mjs';
import { mockSet, wait } from './mock.mjs';
import { readSummary } from './records.mjs';
import { REPO } from './sandbox.mjs';

const GENERATED = path.join(REPO, 'src/station/generated');
const rel = (file) => path.relative(REPO, file);
const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
};
const readText = (file) => {
  try { return readFileSync(file, 'utf8'); } catch { return null; }
};
/** Local time for run folders, like run-pilot.sh's (date +%Y%m%d-%H%M). */
const localStamp = (now = new Date()) => {
  const two = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
};

/** What each step does, in the page's words. */
const DOES = {
  product: 'The product once, for every station: its parts, its stages and how it changes between them',
  station: 'The station on the kit, taking the product in and handing it on through its ports',
  line: 'The program joins the stations with belts, then the whole line runs one full run',
};

/** The steps of a line build, before it starts: the product, each station of the line spec, the line. */
export function lineSteps(spec, slug) {
  const line = spec.current;
  const step = (key, code, name, does, extra = {}) => ({ key, code, name, does, status: 'waiting', startedAt: null, finishedAt: null, run: null, costUsd: 0, minutes: null, result: null, events: [], ...extra });
  return [
    step('product', 'Product', line.product.name, DOES.product),
    ...line.stations.map((entry) => step(entry.id, entry.code, entry.name, DOES.station, { folder: stationFolder(entry.code), id: stationId(slug, entry.code) })),
    step('line', 'Line', `${line.meta.name}, joined`, DOES.line),
  ];
}

/** The approved station specs of a line build, by station id. */
const stationSpecsOf = (spec) => Object.fromEntries(spec.stations.map((station) => [station.id, station.current]));

export class LineBuild {
  /**
   * `pipeline`: the Pipeline (its script runner, transcript tail, ledger and publish). `pace`
   * scales the replay's waits (1: about a minute for a 3-station line; the tests use 0).
   */
  constructor(pipeline, build, { pace = 1, generated = GENERATED, runs = path.join(REPO, 'agent/pilot/runs') } = {}) {
    this.pipeline = pipeline;
    this.build = build;
    this.record = build.build;
    this.pace = pace;
    this.generated = generated;
    this.runs = runs;
  }

  /**
   * Why step `key` can't run again now, or null. Only a step that failed or was stopped, of a
   * live build that has ended (a Mock replay never fails), and, past the product, only once the
   * product has passed (every station and the line build on it).
   */
  static retryRefusal(build, key) {
    const record = build.build;
    if (build.spec?.kind !== 'line' || record?.kind !== 'line') return 'Only a line build has steps to try again.';
    if (record.status === 'running') return 'The build is still running.';
    if (record.runsOn === 'mock') return 'A Mock build replays saved runs: there is nothing to try again.';
    const step = record.steps.find((item) => item.key === key);
    if (!step) return `This line has no step '${key}'.`;
    if (!['failed', 'stopped'].includes(step.status)) return `${step.code} ${step.status === 'passed' ? 'passed' : `is ${step.status}`}: only a failed or stopped step is tried again.`;
    if (key !== 'product' && record.steps[0].status !== 'passed') return 'The product hasn\'t passed, and every station builds on it: try the product again first.';
    return null;
  }

  /** The steps a try of `key` runs, in order: it, the later ones that never ran, and the line. */
  static retryPlan(record, key) {
    const index = record.steps.findIndex((step) => step.key === key);
    const last = record.steps.length - 1;
    return record.steps.map((step, i) => i).filter((i) => i === index || i === last
      || (i > index && ['skipped', 'stopped', 'waiting'].includes(record.steps[i].status)));
  }

  /**
   * Readies the record for a try of step `key`: the build runs again; the planned steps wait, each
   * keeping what its earlier tries cost and the run record they wrote (to move their output into).
   */
  static retryStart(build, key) {
    const record = build.build;
    const plan = LineBuild.retryPlan(record, key);
    Object.assign(record, { status: 'running', finishedAt: null, result: null, retry: { key, plan, at: new Date().toISOString() } });
    plan.forEach((i) => {
      const step = record.steps[i];
      Object.assign(step, {
        status: 'waiting', startedAt: null, finishedAt: null, result: null, events: [], minutes: null,
        earlierRun: step.run ?? step.earlierRun ?? null, run: null,
        earlierCostUsd: (step.earlierCostUsd ?? 0) + (step.costUsd ?? 0), costUsd: 0,
        tries: (step.tries ?? (step.startedAt ? 1 : 0)) + 1, // this try included
      });
    });
    return plan;
  }

  /** A try of the step retryStart readied: its planned steps, in order. */
  async retry() {
    const { record } = this;
    const plan = record.retry?.plan ?? [];
    const folder = path.join(this.generated, record.line);
    mkdirSync(folder, { recursive: true });
    writeLineSpec(folder, this.build.spec.current, stationSpecsOf(this.build.spec));
    // run-pilot.sh builds only into a folder that doesn't exist: the earlier output goes aside.
    plan.forEach((i) => this.moveAside(record.steps[i]));
    return this.runSteps(plan);
  }

  /** Moves a product's or station's earlier output into its earlier run record (kept, not deleted). */
  moveAside(step) {
    if (step.key === 'line') return null;
    const from = path.join(this.generated, this.record.line, step.key === 'product' ? 'product' : step.folder);
    if (!existsSync(from)) return null;
    const runDir = step.earlierRun ? path.join(REPO, step.earlierRun) : path.join(this.runs, `${this.record.line}-${path.basename(from)}-earlier-${localStamp()}`);
    let to = path.join(runDir, 'replaced-output');
    for (let n = 2; existsSync(to); n += 1) to = path.join(runDir, `replaced-output-${n}`);
    mkdirSync(runDir, { recursive: true });
    renameSync(from, to);
    step.replacedOutput = rel(to);
    return to;
  }

  /** A new line build record, before the job starts. */
  static start(build, config) {
    const spec = build.spec;
    const taken = (slug) => existsSync(path.join(GENERATED, slug));
    // On Mock the line is the saved build's own (its folder in src/station/generated/).
    const { slug } = config.runsOn === 'mock' ? { slug: mockSet('builder', config.mock, (set) => set.kind === 'line').data.line } : lineSlug(spec.current, config.model, taken);
    return {
      ...config,
      kind: 'line',
      status: 'running',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      line: slug,
      station: slug,
      steps: lineSteps(spec, slug),
      now: null,
      events: [],
      lines: [],
      run: null,
      costUsd: 0,
      result: null,
    };
  }

  get stopped() {
    return this.record.status !== 'running';
  }

  begin(index) {
    const step = this.record.steps[index];
    Object.assign(step, { status: 'running', startedAt: new Date().toISOString() });
    this.record.now = index;
    this.record.events = [];
    this.record.lines = [];
    this.record.run = null;
    this.pipeline.progress(this.build, `${step.code === 'Line' ? 'Joining the line' : `Building ${step.code === 'Product' ? 'the product' : `${step.code} ${step.name}`}`} (${index + 1} of ${this.record.steps.length}).`);
    this.pipeline.publish(this.build);
    return step;
  }

  end(step, status, extra = {}) {
    Object.assign(step, { status, finishedAt: new Date().toISOString(), events: this.record.events.slice(-40), ...extra });
    this.record.costUsd = this.record.steps.reduce((sum, item) => sum + (item.costUsd ?? 0) + (item.earlierCostUsd ?? 0), 0);
    this.pipeline.publish(this.build);
  }

  /** The steps after `index` that never ran. */
  skipFrom(index, why) {
    this.record.steps.slice(index).forEach((step) => {
      if (step.status === 'waiting') Object.assign(step, { status: 'skipped', result: { why } });
    });
  }

  finish() {
    const record = this.record;
    record.now = null;
    record.finishedAt = new Date().toISOString();
    if (record.status === 'running') record.status = record.steps.every((step) => step.status === 'passed') ? 'passed' : 'failed';
    record.result = { line: record.steps.at(-1).result };
  }

  // ---- Live --------------------------------------------------------------------------------

  async live() {
    const { record, build } = this;
    const folder = path.join(this.generated, record.line);
    mkdirSync(folder, { recursive: true });
    writeLineSpec(folder, build.spec.current, stationSpecsOf(build.spec));
    // The product, each station in line order, then the line.
    return this.runSteps(record.steps.map((step, i) => i));
  }

  /**
   * Runs the steps at `indices` in order (a whole build, or a try of one step), then finishes the
   * record. A product that fails skips the steps after it: every station builds on it. A station
   * that fails doesn't stop the others.
   */
  async runSteps(indices) {
    const { record } = this;
    for (const i of indices) {
      const step = record.steps[i];
      if (step.status === 'skipped') continue;
      this.begin(i);
      const kind = step.key === 'product' ? 'product' : step.key === 'line' ? 'line' : 'station';
      const go = await (kind === 'product' ? this.buildProduct(step) : kind === 'line' ? this.checkLine(step) : this.buildStation(step));
      if (!go) return; // stopped: halt() has finished the record
      if (kind === 'product' && step.status !== 'passed') this.skipFrom(i + 1, 'The product failed its check, and every station builds on it.');
    }
    this.finish();
  }

  /** The product step: one Builder run, then the product's own check. False when stopped. */
  async buildProduct(step) {
    const { record } = this;
    const folder = path.join(this.generated, record.line);
    const run = await this.pilot(step, ['--line', record.line, '--product'], 'product');
    if (this.stopped) {
      this.halt(step);
      return false;
    }
    const check = run.runDir ? readJson(path.join(run.runDir, 'verify-out/product/report.json')) : null;
    const ok = run.summary?.exitStatus === 0 && check?.passed === true;
    this.end(step, ok ? 'passed' : 'failed', {
      result: { ...(step.result ?? {}), summary: run.summary, report: check ? { passed: check.passed, problems: check.problems ?? [], stages: check.stages ?? [] } : null, notes: readText(path.join(folder, 'product/NOTES.md')), doc: readText(path.join(folder, 'product/PRODUCT.md')) },
    });
    return true;
  }

  /** A station step: one Builder run with the product mounted, checked by npm run verify. False when stopped. */
  async buildStation(step) {
    const { record, build } = this;
    const folder = path.join(this.generated, record.line);
    const specs = stationSpecsOf(build.spec);
    const specFile = path.join(this.pipeline.store.folder(build.id), `spec.${step.key}.approved.json`);
    if (!existsSync(specFile)) writeFileSync(specFile, `${JSON.stringify(specs[step.key], null, 2)}\n`);
    const run = await this.pilot(step, ['--line', record.line, '--station', specFile], step.code);
    if (this.stopped) {
      this.halt(step);
      return false;
    }
    const report = run.runDir ? readJson(path.join(run.runDir, 'verify-out', step.id, 'report.json')) : null;
    const compact = report ? this.pipeline.compactReport(report) : null;
    const ok = run.summary?.exitStatus === 0 && report?.passed && (compact?.criteria ?? []).every((criterion) => criterion.result !== 'fail');
    this.end(step, ok ? 'passed' : 'failed', {
      result: { ...(step.result ?? {}), summary: run.summary, report: compact, notes: readText(path.join(folder, step.folder, 'NOTES.md')), shots: report ? this.pipeline.reportShots(report, run.runDir, step.id) : [] },
    });
    return true;
  }

  /**
   * The line step: writes line/manifest.js and line.json, then checks the whole line with npm run
   * verify. False when the user stopped it (the record is then already finished as stopped).
   */
  async checkLine(lineStep) {
    const { record, build } = this;
    const spec = build.spec;
    const folder = path.join(this.generated, record.line);
    const specs = stationSpecsOf(spec);
    let data;
    try {
      ({ data } = writeLineFiles(folder, { slug: record.line, lineSpec: spec.current, stationSpecs: specs }));
    } catch (error) {
      this.end(lineStep, 'failed', { result: { why: `The program couldn't write the line: ${error.message}.` } });
      return true;
    }
    const seconds = data.expectedRunSeconds;
    // A run record like the builder's (agent/pilot/runs/, which the page may show files from).
    const runDir = path.join(this.runs, `${record.line}-line-${localStamp()}`);
    const out = path.join(runDir, 'verify-out');
    mkdirSync(out, { recursive: true });
    lineStep.run = rel(runDir);
    const times = [Math.max(5, Math.round(seconds * 0.2)), Math.round(seconds * 0.55)];
    const code = await this.pipeline.spawnScript(build, 'build', [
      '-c', 'exec node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/verify-station.mjs "$@"', 'verify',
      record.line, '--run', String(seconds), '--t', times.join(','), '--cam', 'iso,top', '--out', out,
    ], { ...process.env }, () => {});
    if (this.stopped) {
      this.halt(lineStep);
      return false;
    }
    const report = readJson(path.join(out, record.line, 'report.json'));
    const compact = report ? { ...this.pipeline.compactReport(report), line: report.line ?? null, error: report.error ?? null } : null;
    this.end(lineStep, report?.passed ? 'passed' : 'failed', {
      result: {
        report: compact,
        data: { belts: data.belts, stations: data.stations, runSize: data.runSize, expectedRunSeconds: seconds, template: data.template },
        shots: report ? this.pipeline.reportShots(report, out, record.line, out) : [],
        why: report ? null : `npm run verify exited ${code} without a report: ${record.lines.at(-1) ?? ''}`,
      },
    });
    return true;
  }

  /** One run-pilot.sh run for a step: its record, transcript tail, summary and ledger entry. */
  async pilot(step, args, what) {
    const { record, build } = this;
    let tail = null;
    const env = { ...process.env, PILOT_EFFORT: record.effort ?? '' };
    const code = await this.pipeline.spawnScript(build, 'build', ['agent/pilot/run-pilot.sh', record.model, ...args], env, (line) => {
      const match = line.match(/Record: (.+)$/); // the path may hold spaces
      if (match && !step.run) {
        step.run = rel(match[1]);
        record.run = step.run;
        tail = this.pipeline.tailTranscript(build, record, path.join(match[1], 'transcript.jsonl'));
      }
    });
    tail?.stop();
    const runDir = step.run ? path.join(REPO, step.run) : null;
    const summary = runDir ? readSummary(readText(path.join(runDir, 'summary.txt'))) : null;
    if (!summary?.model && !this.stopped) {
      step.result = { why: `The builder didn't start: ${record.lines.at(-1) ?? `run-pilot.sh exited ${code}`}` };
    }
    step.costUsd = summary?.costUsd ?? 0;
    step.minutes = summary?.minutes ?? null;
    this.pipeline.ledger(build, { role: 'builder', what: `build ${record.line} ${what}`, model: record.model, effort: record.effort, runsOn: record.runsOn, costUsd: step.costUsd, ms: (step.minutes ?? 0) * 60_000 });
    return { summary, runDir, code };
  }

  /** Stopped by the user: the running step and the rest stay as they are, marked. */
  halt(step) {
    this.end(step, 'stopped');
    this.skipFrom(0, 'The build was stopped.');
    this.finish();
  }

  // ---- Mock (D18) ----------------------------------------------------------------------------

  /**
   * A replay of a saved live line build (agent/mock/builder/<id>.json, kind 'line'): each step
   * plays its own Builder transcript at speed, then ends as it really ended, with its report,
   * notes and screenshots; the line step ends with the line's real check. The record's line is the
   * saved build's (its folder in src/station/generated/), so the twin opens that line. Costs
   * nothing; each step keeps what it cost live (recordedCostUsd).
   */
  async replay() {
    const { record } = this;
    const { entry, data } = mockSet('builder', record.mock, (set) => set.kind === 'line');
    record.mock = entry.id;
    record.model = data.model;
    record.line = data.line;
    record.station = data.line;
    /** The saved step for a step of this build: the same station, else the same place in the line. */
    const savedStep = (step, i) => data.steps.find((saved) => saved.key === step.key) ?? data.steps[i];
    const play = async (saved) => {
      const events = saved?.events ?? [];
      const last = Math.max(1, ...events.map((event) => event.t ?? 0));
      // The step's real length, squeezed: 3 s, plus 0.4 s a minute it really took, at most 12 s.
      const span = Math.min(12_000, 3000 + (saved?.minutes ?? 0) * 400);
      let clock = 0;
      for (const event of events) {
        const due = ((event.t ?? 0) / last) * span * this.pace;
        await wait(Math.max(0, due - clock));
        clock = Math.max(clock, due);
        if (this.stopped) return false;
        this.pipeline.pushEvent(this.build, record, { ...event, replayAt: new Date().toISOString() });
      }
      if (!events.length) await wait(span * this.pace);
      return !this.stopped;
    };
    for (let i = 0; i < record.steps.length; i += 1) {
      const step = this.begin(i);
      const saved = savedStep(step, i);
      if (!(await play(saved))) return this.halt(step);
      this.end(step, saved?.status ?? 'failed', {
        minutes: saved?.minutes ?? null,
        result: saved ? { ...structuredClone(saved.result), replayOf: entry.id, recordedCostUsd: saved.costUsd } : { why: `The saved run "${entry.id}" has no step for ${step.code}.` },
      });
    }
    this.pipeline.ledger(this.build, { role: 'builder', what: 'line build (replay)', model: `mock:${entry.id}`, runsOn: 'mock', costUsd: 0 });
    return this.finish();
  }
}

export { expectedRunSeconds };
