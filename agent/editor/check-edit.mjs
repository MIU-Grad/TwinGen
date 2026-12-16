/*
 * The scene check of an edit (D45, section 27), run as its own process: it loads code a model
 * wrote, so check-run.mjs starts it with read-only access to this repository and an empty
 * environment.
 *
 *   input on stdin: { before, after, target, stations: [{ folder, code, machines }], products }  (two line folders)
 *   output: one JSON line { problems, also, changed, lineSeconds, ms }; also: the names of what else changed
 *
 * Both lines are built and run side by side, without a browser, until the original finishes its
 * run. An edit may change how things look, never what they do:
 *   - every station goes through the same steps, as long as before, and the same units come out;
 *   - only the chosen part changed, or the rest of its machine (said in `also`, for the user);
 *   - nothing new is below the floor, out of reach, outside its station, unnamed or over budget.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import * as THREE from 'three';
import { budgetFor, sceneProblems, structureProblems } from '../../src/verify/StationChecks.js';
import { productProblems } from '../../src/station/productRules.js';
import { compare, scopeOf, snapshot, targetOf } from './scene-diff.mjs';

const STEP = 1 / 30;
const LOOK_EVERY = 10; // seconds of line time between two comparisons
const LONGEST = 3600; // seconds of line time
const MOTION_LOOSE = 0.25; // seconds one step may differ
const MAX_LISTED = 6;

// Labels and belts draw on canvases; their pixels don't matter here.
const context2d = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 1 }) : () => ({ addColorStop() {} })), set: () => true });
globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => context2d }) };

/** The same random numbers for both lines. three.js draws some for its ids, which must not shift them. */
function useRandom() {
  let state = 1;
  let ids = 1;
  const next = (value) => (value * 48271) % 2147483647;
  Error.stackTraceLimit = 2;
  Math.random = () => {
    if (/node_modules[\\/]three/.test(new Error().stack)) {
      ids = next(ids);
      return ids / 2147483647;
    }
    state = next(state);
    return state / 2147483647;
  };
  return { get: () => state, set: (value) => { state = value; } };
}

const random = useRandom();

class Run {
  constructor(folder, { stations, products }) {
    this.folder = folder;
    this.options = { folders: stations.map((station) => station.folder), products };
    this.seed = 1;
    this.time = 0;
    this.steps = stations.map(() => []);
    this.found = new Map();
  }

  /** Runs `task` with this line's own random numbers. */
  async own(task) {
    random.set(this.seed);
    const result = await task();
    this.seed = random.get();
    return result;
  }

  async build() {
    await this.own(async () => {
      const { default: manifest } = await import(pathToFileURL(path.join(this.folder, 'line/manifest.js')).href);
      this.runtime = await manifest.create({ scene: new THREE.Scene(), renderer: null, cameraManager: null, controls: null });
      this.runtime.listen((status) => { this.status = status; });
      await this.runtime.show();
      this.runtime.setSpeed(1);
      this.runtime.start();
    });
    this.note();
  }

  get finished() {
    return this.status.state === 'FINISHED';
  }

  advance() {
    random.set(this.seed);
    this.runtime.update(STEP);
    this.seed = random.get();
    this.time += STEP;
    this.note();
  }

  /** The step every station is in, with the time it began. */
  note() {
    this.steps.forEach((steps, index) => {
      const step = this.status[`station${index + 1}`];
      if (steps.at(-1)?.step !== step) steps.push({ step, at: this.time });
    });
  }

  look() {
    const { root } = this.runtime;
    [...sceneProblems(root), ...structureProblems(root, { budget: budgetFor(this.runtime) }).problems].forEach((problem) => {
      const key = `${problem.check}|${problem.object ?? ''}`;
      if (!this.found.has(key)) this.found.set(key, problem);
    });
    return snapshot(root, { ...this.options, stationRoots: this.runtime.stationRoots });
  }
}

/** The first difference in what the stations do, or null. */
function behaviourProblem(before, after, stations) {
  for (const [index, { code }] of stations.entries()) {
    const was = before.steps[index];
    const now = after.steps[index];
    for (let i = 0; i < was.length; i += 1) {
      if (was[i].step !== now[i]?.step) return `${code} no longer does the same steps: after ${was[i - 1]?.step ?? 'the start'} it went on with "${was[i].step}", now with "${now[i]?.step ?? 'nothing'}"`;
      const length = (steps) => (steps[i + 1] ? steps[i + 1].at - steps[i].at : null);
      const [old, fresh] = [length(was), length(now)];
      if (old != null && fresh != null && Math.abs(fresh - old) > Math.max(MOTION_LOOSE, old * 0.05)) return `${code}'s step "${was[i].step}" now takes ${fresh.toFixed(1)} s, it took ${old.toFixed(1)} s`;
    }
  }
  const counts = ({ status }) => `${status.completed} completed and ${status.rejected} rejected of ${status.released}`;
  return counts(before) === counts(after) ? null : `the run now ends with ${counts(after)}; it was ${counts(before)}`;
}

const nameOf = ({ station, path: steps }) => [station, ...steps.map((step) => step.name)].filter(Boolean).join(' › ');

/** What the user is told changed besides the part: a part of the same machine, or the other machine. */
const alsoName = ({ path: steps }, scope, { also }) => (scope === 'also' ? steps.find((step) => also.includes(step.name))?.name : null) ?? steps.at(-1).name;

/** A few names, and how many more there are. */
function listed(names) {
  const unique = [...new Set(names)];
  return unique.slice(0, MAX_LISTED).join('; ') + (unique.length > MAX_LISTED ? `; and ${unique.length - MAX_LISTED} more` : '');
}

async function check({ before: beforeFolder, after: afterFolder, target: asked, stations, products: ids, product }) {
  const started = Date.now();
  const target = targetOf(asked);
  const products = new Set(ids);
  const before = new Run(beforeFolder, { stations, products });
  const after = new Run(afterFolder, { stations, products });
  await before.build();
  try {
    await after.build();
  } catch (error) {
    return { problems: [`The line can't be built any more: ${error.message}`], also: [], changed: 0 };
  }
  const problems = [];
  if (product) {
    const module = await import(pathToFileURL(path.join(afterFolder, 'product/index.js')).href);
    problems.push(...productProblems(module, product));
  }
  const changes = new Map(); // key → { where, what: Set }
  const look = () => compare(before.look(), after.look()).forEach(({ key, where, what }) => {
    if (!changes.has(key)) changes.set(key, { where, what: new Set(), atRest: before.time === 0 });
    what.forEach((one) => changes.get(key).what.add(one));
  });
  look();
  let nextLook = LOOK_EVERY;
  while (!before.finished && before.time < LONGEST) {
    before.advance();
    try {
      after.advance();
    } catch (error) {
      return { problems: [`The line stops with an error after ${after.time.toFixed(0)} s: ${error.message}`], also: [], changed: changes.size };
    }
    if (before.time >= nextLook) {
      nextLook += LOOK_EVERY;
      // Once the two do different things their positions say nothing more.
      if (behaviourProblem({ ...before, steps: before.steps.map((steps) => steps.slice(0, -1)) }, { ...after, status: before.status }, stations)) break;
      look();
    }
  }
  // The same moment of the last unit, give or take the tolerance above.
  for (let i = 0; i < 60 && before.finished && !after.finished; i += 1) after.advance();
  const behaviour = behaviourProblem(before, after, stations);
  if (behaviour) problems.push(`An edit may change how the line looks, never what it does: ${behaviour}`);

  const followers = new Set();
  const machines = new Set(stations.find((station) => station.folder === target.station)?.machines);
  const scopes = { part: [], machine: [], also: [], outside: [] };
  changes.forEach(({ where, what, atRest }) => {
    // A product rides on what was edited: where it is may change with it, how it looks may not.
    const kinds = where.product && !target.product ? [...what].filter((one) => one !== 'position') : [...what];
    if (!kinds.length) return;
    let scope = scopeOf(where, target);
    // Same shape, same place at rest, and only on its way somewhere else: a robot that reaches
    // higher for what now stands higher. Its steps and times are checked above.
    if (scope === 'outside' && !atRest && kinds.join() === 'position' && where.station === target.station) {
      followers.add(where.path.find((step) => machines.has(step.name))?.name ?? where.path[0].name);
      return;
    }
    scopes[scope].push(scope === 'outside' ? `${nameOf(where)} (${kinds.join(', ')})` : alsoName(where, scope, target));
  });
  if (!Object.values(scopes).some((names) => names.length)) problems.push('Nothing in the 3D view changed: the edit has no visible effect on the chosen part');
  if (scopes.outside.length && !behaviour) problems.push(`These parts changed too, and they are not the chosen part or its machine: ${listed(scopes.outside)}`);
  after.found.forEach((problem, key) => {
    if (!before.found.has(key)) problems.push(`${problem.object ? `${problem.object} ` : ''}${problem.message}`);
  });
  return {
    problems,
    also: [...new Set([...scopes.machine, ...scopes.also, ...followers])],
    changed: changes.size,
    lineSeconds: Math.round(before.time),
    ms: Date.now() - started,
  };
}

const result = await check(JSON.parse(readFileSync(0, 'utf8')));
process.stdout.write(`\n${JSON.stringify(result)}\n`, () => process.exit(0));
