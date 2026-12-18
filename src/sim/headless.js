import * as THREE from 'three';
import { TwinRecorder } from './TwinRecorder.js';
import { SimLineDriver } from './SimLineDriver.js';

/**
 * Runs a generated line in Node, without a browser or a screen: for recording its 3D run
 * (`npm run sim -- <line> --record-3d`), for the Sim validator's conformance check and for tests.
 * The stations are the real ones; only drawing is skipped.
 *
 *   const line = await openLine('toy-car-line-sonnet')
 *   const twin = runLine(line, { params, rejects: false })          → the 3D run as a twinlog
 *   const played = runLine(line, { params, play: simLog })          → a SimPy log played on it, recorded
 */

/** Stations draw labels and screens on canvases; Node has none, so hand them one that draws nothing. */
export function installHeadlessCanvas() {
  if (globalThis.document) return;
  const context = new Proxy({}, {
    get: (target, key) => (key === 'measureText' ? () => ({ width: 10 }) : key in target ? target[key] : () => {}),
    set: (target, key, value) => { target[key] = value; return true; },
  });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => context }) };
}

/** Builds a generated line's scene (src/station/generated/<slug>/line/manifest.js) and returns its ProductionLine. */
export async function openLine(slug, { manifestUrl = null } = {}) {
  installHeadlessCanvas();
  const url = manifestUrl ?? new URL(`../station/generated/${slug}/line/manifest.js`, import.meta.url).href;
  const { default: manifest } = await import(url);
  const runtime = await manifest.create({ scene: new THREE.Scene(), renderer: null, cameraManager: null, controls: null });
  if (!runtime.line) throw new Error(`${slug} is not a line scene (its runtime has no line)`);
  await runtime.line.show();
  return runtime.line;
}

/**
 * Runs the line from Start to the end of its run (or `limit` seconds) in fixed frames and returns
 * what the recorder saw, plus the driver's lateness when a log was played.
 */
export function runLine(line, { params, play = null, rejects = null, frame = 1 / 60, limit = null, scenario = null } = {}) {
  line.reset();
  const driver = play ? new SimLineDriver(line, play).attach() : null;
  const recorder = new TwinRecorder(line, params, {
    rejects,
    scenario: scenario ?? (play ? `played ${play.scenario}` : '3d'),
    seed: play?.seed ?? 0,
  }).attach();
  const until = limit ?? params.horizon;
  line.start();
  let time = 0;
  while (line.state !== 'FINISHED' && time < until) {
    line.update(frame);
    time += frame * line.speed;
  }
  const log = recorder.log();
  const result = { log, finished: line.state === 'FINISHED', seconds: time, lateness: driver?.lateness ?? null, problems: driver?.problems ?? [] };
  recorder.detach();
  driver?.detach();
  line.reset();
  return result;
}
