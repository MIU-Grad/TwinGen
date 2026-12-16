/*
 * A generated line or station run without a browser, for the checks of the part editor (D45, D46;
 * check-edit.mjs, check-replace.mjs). Only loaded in the locked-down process check-run.mjs starts.
 *
 *   const run = new Run(folder, { stations, products });   a whole line; build(), advance(), look()
 *   const { runtime, read } = await openStation(folder, 'st2');   one station on its own
 */
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import * as THREE from 'three';
import { budgetFor, sceneProblems, structureProblems } from '../../src/verify/StationChecks.js';
import { snapshot } from './scene-diff.mjs';

export const STEP = 1 / 30;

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

export const random = useRandom();

export class Run {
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

/** One station alone, shown and started, as its own scene runs it. `read()` is its status now. */
export async function openStation(folder, station) {
  random.set(1);
  const { default: manifest } = await import(pathToFileURL(path.join(folder, station, 'manifest.js')).href);
  const runtime = await manifest.create({ scene: new THREE.Scene(), renderer: null, cameraManager: null, controls: null });
  let status = {};
  runtime.listen((now) => { status = now; });
  await runtime.show();
  runtime.setSpeed(1);
  return { runtime, read: () => status };
}
