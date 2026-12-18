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
 * The visual review (step 1.6, plan "1.6 the visual review of a line"): each station whose build
 * passed is reviewed right after it, and the whole line after its check passes, by the same review
 * → fix loop as one station (agent/review/run-loop.sh, through pipeline.runReviewLoop). Only what
 * it is pointed at changes, through the environment: the station's extra contact criterion and the
 * whole line's review document (agent/line-builder/line-review.mjs, in line/review/), at most 2
 * views a moment, the fixer in the station's folder (or the line's, for the whole line) with the
 * product and line/ read-only. A station gets 2 fix rounds, the whole line 1; after a fix of the
 * line, the line check runs again. A review not accepted doesn't stop the line: the step stays
 * built, its review handed over. The reviews run when the builder, the reviewer and the fixer are
 * all on a model (record.reviews says why not); a reviewed step that isn't accepted can be
 * reviewed again on its own (Review again: retryStart with review).
 *
 * On Mock the whole build replays a saved live line build (the toy-car line): each step its own
 * Builder transcript at speed, then its real result; the twin opens that saved line. It has no
 * saved review yet, so its reviews are skipped.
 *
 * The simulation (simulation crew, batch 5; D46, section 27): once the line step has passed (and
 * its review is over), the build models the line, live and on Mock alike, before it finishes:
 *   params   the program builds params.json from line.json and the approved specs (agent/sim/params.mjs)
 *   3D run   npm run sim -- <line> --record-3d: the 3D line, headless, records its own run, the
 *            run the Sim validator compares the model's nominal run with
 *   model    the Sim modeller writes model.py; the Sim validator (plain code) lints it and runs it
 *            five times, one a shift; the Sim fixer corrects it from the problems, at most 2 rounds
 *            (agent/sim/modeller.mjs). A model the agents wrote runs in the no-network sandbox; a
 *            Mock's saved (team-made) model on this computer.
 * Everything goes to agent/builds/<id>/sim/; an accepted live model also to
 * src/station/generated/<line>/sim/ (npm run sim finds it there). Mock writes nothing beside the
 * line. The simulation is not one of the steps: it is record.sim, and its outcome doesn't change
 * whether the line passed. "Model again" (simStart, simAgain) runs it once more on its own.
 *
 * The record (build.build, kind 'line'): status, startedAt, finishedAt, line (its folder name),
 * steps [{ key, code, name, does, status (waiting, running, passed, failed, skipped, stopped),
 * startedAt, finishedAt, run, costUsd, minutes, result, events, review }], now (the running step's
 * index), events and lines (the running step's, for the page's live view), costUsd (every step's
 * builds and reviews, earlier tries included), reviews (what the reviews run on, or why they are
 * skipped). A step's review, like a station build's: { status (running, accepted, handedOver,
 * failed, stopped, skipped), why, runsOn, reviewer, fixer, their efforts, loop, rounds, end,
 * costUsd, earlierCostUsd, startedAt, finishedAt }.
 * record.sim: { status (waiting, running, accepted, needsAttention, failed, skipped, stopped), why,
 * on, runsOn, modeller, modellerEffort, fixer, fixerEffort, mock, phase (params, recording,
 * modelling, validating, fixing), round, rounds (agent/sim/modeller.mjs), params (the stations'
 * ideal cycles, run size, shift and target), twin (the 3D run it was compared with), model, notes,
 * validation, folder, saved, costUsd, earlierCostUsd, tries, startedAt, finishedAt }.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expectedRunSeconds, lineSlug, stationFolder, stationId, writeLineFiles, writeLineSpec } from '../line-builder/line-files.mjs';
import { writeStationReview, writeWholeLineReview } from '../line-builder/line-review.mjs';
import { modelAndValidate } from '../sim/modeller.mjs';
import { buildParams, idealCycle, loadLine } from '../sim/params.mjs';
import { fixerPrompt, modellerPrompt } from '../sim/prompt.mjs';
import { mockSet, mockSets, mockSimCalls, wait } from './mock.mjs';
import { readSummary } from './records.mjs';
import { REPO, sandboxCall } from './sandbox.mjs';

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
    ...line.stations.map((entry) => step(entry.id, entry.code, entry.name, DOES.station, { folder: stationFolder(entry.code), id: stationId(slug, entry.code), review: null })),
    step('line', 'Line', `${line.meta.name}, joined`, DOES.line, { review: null }),
  ];
}

/** The approved station specs of a line build, by station id. */
const stationSpecsOf = (spec) => Object.fromEntries(spec.stations.map((station) => [station.id, station.current]));

/** A review's whole cost, its earlier tries included. */
const reviewCost = (review) => (review?.costUsd ?? 0) + (review?.earlierCostUsd ?? 0);

/**
 * What a line build's reviews run on, from the crew's builder, reviewer and fixer (pipeline.config):
 * { on, why, runsOn, reviewer, reviewerEffort, fixer, fixerEffort }.
 */
export function reviewSettings(builder, reviewer, fixer) {
  const why = builder?.runsOn === 'mock' ? 'no visual reviewer or fixer was used in the saved build this Mock replays.'
    : !reviewer || !fixer ? 'no visual reviewer or fixer is chosen.'
      : reviewer.runsOn === 'mock' || fixer.runsOn === 'mock' ? 'the visual reviewer or the fixer is on Mock, and there is no saved review of a line yet: put both on a model to review it.'
        : null;
  return { on: !why, why, runsOn: reviewer?.runsOn ?? null, reviewer: reviewer?.model ?? null, reviewerEffort: reviewer?.effort ?? null, fixer: fixer?.model ?? null, fixerEffort: fixer?.effort ?? null };
}

/**
 * What a line build's simulation runs on, from the crew's Sim modeller and Sim fixer
 * (pipeline.config): { on, why, runsOn, modeller, modellerEffort, fixer, fixerEffort, mock }.
 * Both on Mock or both on a model: a saved set holds the answers of both.
 */
export function simSettings(modeller, fixer) {
  const mock = modeller?.runsOn === 'mock';
  const why = !modeller || !fixer ? 'no Sim modeller or Sim fixer is chosen.'
    : mock !== (fixer.runsOn === 'mock') ? 'the Sim modeller and the Sim fixer must both be on Mock, or both on a model.'
      : null;
  return { on: !why, why, runsOn: modeller?.runsOn ?? null, modeller: modeller?.model ?? null, modellerEffort: modeller?.effort ?? null, fixer: fixer?.model ?? null, fixerEffort: fixer?.effort ?? null, mock: mock ? modeller.mock ?? null : null };
}

/** A simulation that hasn't run yet. */
const simWaiting = (settings, before = null) => ({
  ...settings, status: 'waiting', phase: null, round: null, rounds: [], params: null, twin: null, model: null, notes: [], validation: null,
  folder: null, saved: null, costUsd: 0, earlierCostUsd: (before?.costUsd ?? 0) + (before?.earlierCostUsd ?? 0), tries: before?.tries ?? 0, startedAt: null, finishedAt: null,
});

/** The simulation's whole cost, its earlier tries included. */
const simCost = (sim) => (sim?.costUsd ?? 0) + (sim?.earlierCostUsd ?? 0);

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

  /**
   * Why step `key`'s review can't run again now, or null: a station or the line that was built
   * (passed) and whose review wasn't accepted, of a live build that has ended, with the reviews on
   * (`settings`: reviewSettings from the crew now).
   */
  static reviewRefusal(build, key, settings) {
    const record = build.build;
    if (build.spec?.kind !== 'line' || record?.kind !== 'line') return 'Only a line build has steps to review again.';
    if (record.status === 'running') return 'The build is still running.';
    if (record.runsOn === 'mock') return 'A Mock build replays saved runs: there is nothing to review.';
    const step = record.steps.find((item) => item.key === key);
    if (!step) return `This line has no step '${key}'.`;
    if (key === 'product') return 'The product is seen in every station\'s review, not on its own.';
    if (step.status !== 'passed') return `${step.code} wasn't built: build it again first.`;
    if (step.review?.status === 'accepted') return `${step.code}'s review was accepted.`;
    if (!settings.on) return `${settings.why[0].toUpperCase()}${settings.why.slice(1)}`;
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
  static retryStart(build, key, { review = false, settings = build.build.reviews } = {}) {
    const record = build.build;
    record.reviews = settings ?? record.reviews;
    if (review) {
      // Review again: only that step's review; the step itself stays built.
      const index = record.steps.findIndex((step) => step.key === key);
      Object.assign(record, { status: 'running', finishedAt: null, result: null, retry: { key, plan: [index], review: true, at: new Date().toISOString() } });
      return [index];
    }
    const plan = LineBuild.retryPlan(record, key);
    Object.assign(record, { status: 'running', finishedAt: null, result: null, retry: { key, plan, at: new Date().toISOString() } });
    plan.forEach((i) => {
      const step = record.steps[i];
      Object.assign(step, {
        status: 'waiting', startedAt: null, finishedAt: null, result: null, events: [], minutes: null,
        earlierRun: step.run ?? step.earlierRun ?? null, run: null,
        // A rebuilt step is reviewed again: its earlier review's cost is kept with the step's.
        earlierCostUsd: (step.earlierCostUsd ?? 0) + (step.costUsd ?? 0) + reviewCost(step.review), costUsd: 0,
        tries: (step.tries ?? (step.startedAt ? 1 : 0)) + 1, // this try included
        ...(step.key === 'product' ? {} : { review: null }),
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
    if (record.retry?.review) return this.reviewAgain(record.steps[plan[0]]);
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

  /**
   * Review again (retryStart with review): the step's review alone. A station's fix changes the
   * line, so a line that was already checked is checked again (free; its own review is kept).
   */
  async reviewAgain(step) {
    const { record } = this;
    if (!(await this.reviewStep(step))) return;
    const lineStep = record.steps.at(-1);
    const fixed = (step.review?.end?.fixRounds ?? 0) > 0;
    if (step !== lineStep && fixed && ['passed', 'failed'].includes(lineStep.status)) {
      const review = lineStep.review;
      this.begin(record.steps.length - 1);
      if (!(await this.checkLine(lineStep))) return;
      lineStep.review = review;
    }
    this.finish();
  }

  /** A new line build record, before the job starts. `crew`: the reviewer's and fixer's config. */
  static start(build, config, crew = {}) {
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
      reviews: reviewSettings(config, crew.reviewer, crew.fixer),
      sim: simWaiting(simSettings(crew.simModeller, crew.simFixer)),
    };
  }

  /**
   * Why the line can't be modelled again now, or null: a line build that has ended, whose line
   * passed its check, with the Sim modeller and fixer chosen (`settings`: simSettings now).
   */
  static simRefusal(build, settings) {
    const record = build.build;
    if (build.spec?.kind !== 'line' || record?.kind !== 'line') return 'Only a line build has a simulation.';
    if (record.status === 'running') return 'The build is still running.';
    if (record.steps.at(-1).status !== 'passed') return 'The line hasn\'t passed its check: there is no line to model yet.';
    if (!settings.on) return `${settings.why[0].toUpperCase()}${settings.why.slice(1)}`;
    return null;
  }

  /** Readies the record for Model again: the build runs again, the simulation alone. */
  static simStart(build, settings) {
    const record = build.build;
    Object.assign(record, { status: 'running', finishedAt: null, retry: { key: 'sim', plan: [], at: new Date().toISOString() } });
    record.sim = simWaiting(settings, record.sim);
  }

  /** Model again: the simulation, then the build finishes as before. */
  async simAgain() {
    if (!(await this.simulate())) return;
    this.finish();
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
    this.total();
    this.pipeline.publish(this.build);
  }

  /** The build's cost: every step's builds and reviews, earlier tries included. */
  total() {
    this.record.costUsd = this.record.steps.reduce((sum, item) => sum + (item.costUsd ?? 0) + (item.earlierCostUsd ?? 0) + reviewCost(item.review), 0) + simCost(this.record.sim);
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
      // A station or the line that passed is reviewed right away (a failed one goes to Try again).
      if (kind !== 'product' && step.status === 'passed' && !(await this.reviewStep(step))) return;
    }
    // A line that passed is modelled before the build ends (a try that rebuilt it, again).
    if (indices.includes(record.steps.length - 1) && !(await this.simulate())) return;
    this.finish();
  }

  // ---- The visual review (step 1.6) -----------------------------------------------------------

  /**
   * The review → fix loop on a built station, or on the whole line: run-loop.sh, pointed at the
   * station's id (its spec found by id, plus line/review/<code>.json when it needs the contact
   * check) or at the line (its review document line/review/line.json). Its rounds go into
   * step.review. False when the user stopped it.
   */
  async reviewStep(step) {
    const { record, build } = this;
    const settings = record.reviews ?? reviewSettings(null, null, null);
    const earlierCostUsd = reviewCost(step.review);
    if (!settings.on) {
      step.review = { status: 'skipped', why: settings.why, costUsd: 0, earlierCostUsd };
      this.pipeline.publish(build);
      return true;
    }
    const isLine = step.key === 'line';
    const index = record.steps.indexOf(step);
    step.review = {
      status: 'running', why: null, runsOn: settings.runsOn, reviewer: settings.reviewer, reviewerEffort: settings.reviewerEffort, fixer: settings.fixer, fixerEffort: settings.fixerEffort,
      loop: null, rounds: [], end: null, costUsd: 0, earlierCostUsd, startedAt: new Date().toISOString(), finishedAt: null,
      tries: (step.review?.tries ?? 0) + 1,
    };
    Object.assign(record, { now: index, events: [], lines: [], run: null });
    this.pipeline.progress(build, `Reviewing ${isLine ? 'the whole line' : `${step.code} ${step.name}`}: screenshots, the visual reviewer, then the fixer if it finds problems.`);
    this.pipeline.publish(build);

    const folder = path.join(this.generated, record.line);
    const specs = stationSpecsOf(build.spec);
    const relative = (file) => path.relative(REPO, file);
    let slug;
    let env;
    try {
      if (isLine) {
        const data = readJson(path.join(folder, 'line/line.json'));
        if (!data) throw new Error('line/line.json is missing');
        const document = writeWholeLineReview(folder, { lineSpec: build.spec.current, data, stationSpecs: specs, repo: REPO });
        slug = record.line;
        env = {
          REVIEW_SPEC: path.join(REPO, document),
          // The whole run, as the line check: the panel and the report are the finished line's.
          REVIEW_VERIFY_ARGS: `--review-criteria ${relative(path.join(REPO, document))} --review-views 2 --run ${data.expectedRunSeconds}`,
          MAX_FIX_ROUNDS: '1',
          FIX_FOLDER: record.line,
        };
      } else {
        const extra = writeStationReview(folder, step.code, specs[step.key], REPO);
        slug = step.id;
        env = { REVIEW_VERIFY_ARGS: ['--review-views 2', extra ? `--review-criteria ${extra}` : ''].filter(Boolean).join(' '), FIX_FOLDER: `${record.line}/${step.folder}` };
      }
    } catch (error) {
      Object.assign(step.review, { status: 'failed', why: `The program couldn't write what the reviewer judges: ${error.message}.`, finishedAt: new Date().toISOString() });
      this.pipeline.publish(build);
      return true;
    }
    const code = await this.pipeline.runReviewLoop(build, 'build', step.review, slug, {
      ...process.env, ...env, FIX_LINE: record.line, REVIEW_EFFORT: settings.reviewerEffort ?? '', PILOT_EFFORT: settings.fixerEffort ?? '',
    }, `${record.line} ${step.code}`);
    const review = step.review;
    review.finishedAt = new Date().toISOString();
    this.total();
    if (this.stopped) {
      review.status = 'stopped';
      this.skipFrom(0, 'The build was stopped.');
      this.finish();
      this.pipeline.publish(build);
      return false;
    }
    review.status = review.end ? (review.end.accepted ? 'accepted' : 'handedOver') : 'failed';
    if (!review.end) review.why = `The review loop stopped early: ${record.lines.at(-1) ?? `run-loop.sh exited ${code}`}`;
    this.pipeline.publish(build);
    // The fixer changed stations of the line: check the whole line again (its review is kept).
    if (isLine && (review.end?.fixRounds ?? 0) > 0) {
      const kept = step.review;
      step.status = 'running';
      Object.assign(record, { events: [], lines: [] });
      this.pipeline.progress(build, 'Checking the whole line again, with the fixer\'s changes.');
      this.pipeline.publish(build);
      if (!(await this.checkLine(step))) return false;
      step.review = kept;
      this.pipeline.publish(build);
    }
    return true;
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
        // The saved build has no saved review yet.
        ...(step.key === 'product' ? {} : { review: { status: 'skipped', why: record.reviews?.why ?? 'no visual reviewer or fixer was used in the saved build this Mock replays.', costUsd: 0 } }),
      });
    }
    this.pipeline.ledger(this.build, { role: 'builder', what: 'line build (replay)', model: `mock:${entry.id}`, runsOn: 'mock', costUsd: 0 });
    // The simulation runs for real on the saved line (its own saved set when it is on Mock).
    if (!(await this.simulate())) return undefined;
    return this.finish();
  }

  // ---- The simulation (simulation crew, batch 5) ---------------------------------------------

  /**
   * Models the line (the record's header comment): params.json, the 3D line's own run, then the
   * Sim modeller → Sim validator → Sim fixer loop. Fills record.sim. False when the user stopped
   * it (the record is then finished as stopped).
   */
  async simulate() {
    const { record, build } = this;
    // A simulation that ran before (a try that rebuilt the line) starts again, keeping its cost.
    const before = record.sim;
    const sim = before?.status === 'waiting' ? before : simWaiting(before ?? simSettings(null, null), before);
    record.sim = sim;
    const skip = (why) => {
      Object.assign(sim, { status: 'skipped', why, finishedAt: new Date().toISOString() });
      this.pipeline.publish(build);
      return true;
    };
    if (record.steps.at(-1).status !== 'passed') return skip('The line didn\'t pass its check, so there is no line to model yet.');
    if (!sim.on) return skip(`${sim.why[0].toUpperCase()}${sim.why.slice(1)}`);
    const onMock = sim.runsOn === 'mock';
    if (onMock && !(mockSets().simModeller ?? []).some((set) => set.line === record.line)) {
      return skip(`There is no saved simulation of the line "${record.line}": the saved ones are of the toy car line. Put the Sim modeller and fixer on a model to model this line.`);
    }
    Object.assign(sim, { status: 'running', why: null, phase: 'params', tries: sim.tries + 1, startedAt: new Date().toISOString() });
    Object.assign(record, { now: null, events: [], lines: [], run: null });
    const folder = path.join(this.pipeline.store.folder(build.id), 'sim');
    sim.folder = rel(folder);
    const lineFolder = path.join(this.generated, record.line);
    try {
      // 1. params.json, from line.json and the approved specs.
      this.pipeline.progress(build, 'Simulation: writing params.json from line.json and the approved specs.');
      this.pipeline.publish(build);
      const { lineJson, lineSpec, stationSpecs } = loadLine(lineFolder);
      const params = buildParams({ lineJson, stationSpecs });
      sim.params = {
        runSize: params.runSize,
        stations: params.stations.map((station) => ({ id: station.id, code: station.code, name: station.name, idealCycle: idealCycle(station), breakdowns: station.breakdowns.length, scrapRate: station.scrapRate })),
        belts: params.belts.length,
        shift: params.operations.shift,
        target: params.operations.target,
      };

      // 2. The 3D line's own run, to compare the model's nominal run with.
      sim.phase = 'recording';
      this.pipeline.progress(build, 'Simulation: the 3D line runs once headless and records what it did.');
      this.pipeline.publish(build);
      mkdirSync(folder, { recursive: true });
      const twinFile = path.join(folder, 'twin-nominal.log.json');
      const code = await this.pipeline.spawnScript(build, 'build', [
        '-c', 'exec node --no-warnings --import ./agent/spec-writer/register-json.mjs scripts/sim.mjs "$@"', 'sim',
        record.line, '--record-3d', '--twin-out', twinFile,
      ], { ...process.env }, () => {});
      if (this.stopped) return this.simStopped();
      const twinLog = code === 0 ? readJson(twinFile) : null;
      sim.twin = twinLog
        ? { recorded: true, makespan: twinLog.summary?.makespan ?? null, exited: twinLog.summary?.exited ?? null, events: twinLog.events.length }
        : { recorded: false, why: `The 3D line couldn't record its run: ${record.lines.at(-1) ?? `npm run sim exited ${code}`}` };

      // 3. The modeller, the validator and the fixer.
      const calls = onMock ? mockSimCalls({ setId: sim.mock, line: record.line, pace: this.pace }) : null;
      if (calls) sim.mock = calls.setId;
      const live = (model, effort, system) => sandboxCall({ pool: this.pipeline.pool, buildId: build.id, model, system, effort, onPreparing: this.pipeline.preparing(build) });
      const write = calls ? calls.write : live(sim.modeller, sim.modellerEffort, modellerPrompt());
      const fix = calls ? calls.fix : live(sim.fixer, sim.fixerEffort, fixerPrompt());
      const who = (role) => (role === 'simModeller' ? 'the Sim modeller' : 'the Sim fixer');
      const result = await modelAndValidate({
        write, fix, lineSpec, stationSpecs, params, twinLog, folder,
        mode: onMock ? 'local' : 'sandbox',
        stopped: () => this.stopped,
        onRound: ({ n, role, phase, round }) => {
          sim.round = n;
          if (phase === 'asking') {
            sim.phase = role === 'simModeller' ? 'modelling' : 'fixing';
            this.pipeline.progress(build, `Simulation: ${who(role)} is ${role === 'simModeller' ? 'writing model.py' : `correcting model.py (fix round ${n} of 2)`}.`);
          } else if (phase === 'validating') {
            sim.phase = 'validating';
            this.pipeline.progress(build, 'Simulation: the Sim validator lints model.py and runs it five times (one a shift).');
          } else {
            sim.rounds.push(round);
            sim.costUsd += round.costUsd;
            this.total();
            this.pipeline.ledger(build, {
              role, what: role === 'simModeller' ? `model ${record.line}` : `fix the model of ${record.line} (round ${n} of 2)`, model: onMock ? `mock:${sim.mock}` : role === 'simModeller' ? sim.modeller : sim.fixer,
              effort: onMock ? null : role === 'simModeller' ? sim.modellerEffort : sim.fixerEffort, runsOn: sim.runsOn, costUsd: round.costUsd, ms: round.ms,
            });
          }
          this.pipeline.publish(build);
        },
      });
      if (result.status === 'stopped' || this.stopped) return this.simStopped();
      Object.assign(sim, { status: result.status, model: result.model, notes: result.notes, validation: result.validation, phase: null });
      if (result.status === 'needsAttention') sim.why = `The Sim validator still finds ${result.validation.problems.length} problem${result.validation.problems.length === 1 ? '' : 's'} after ${result.rounds.length - 1} fix round${result.rounds.length === 2 ? '' : 's'}.`;
      // 4. An accepted model the agents wrote goes beside the line (a Mock's saved one doesn't).
      if (result.status === 'accepted' && !onMock) sim.saved = this.saveModel(folder, lineFolder);
    } catch (error) {
      Object.assign(sim, { status: 'failed', why: `The simulation stopped with an error: ${error.message}` });
    }
    Object.assign(sim, { phase: null, finishedAt: new Date().toISOString() });
    this.total();
    this.pipeline.publish(build);
    return true;
  }

  /** Stopped by the user during the simulation: the build finishes as stopped. */
  simStopped() {
    Object.assign(this.record.sim, { status: 'stopped', phase: null, finishedAt: new Date().toISOString() });
    this.total();
    this.finish();
    this.pipeline.publish(this.build);
    return false;
  }

  /** The accepted model's files, copied into src/station/generated/<line>/sim/. */
  saveModel(folder, lineFolder) {
    const to = path.join(lineFolder, 'sim');
    mkdirSync(to, { recursive: true });
    ['model.py', 'params.json', 'twin-nominal.log.json', 'MODEL-NOTES.md', 'validation.json'].forEach((name) => {
      if (existsSync(path.join(folder, name))) copyFileSync(path.join(folder, name), path.join(to, name));
    });
    return rel(to);
  }
}

export { expectedRunSeconds };
