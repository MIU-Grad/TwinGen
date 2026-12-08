import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getBuiltInScene } from '../station/registry.js';
import { counterTimes, evaluateAcceptance, runAcceptance } from './SpecChecks.js';
import st2 from '../station/printer-line/st2-frame/spec.json';

// Stations draw labels on canvases; Node has none, so hand them one that draws nothing.
const context2d = new Proxy({}, {
  get: (target, key) => (key === 'measureText' ? () => ({ width: 10 }) : key in target ? target[key] : () => {}),
  set: (target, key, value) => { target[key] = value; return true; },
});
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => context2d }) };

/** A recording of `units` identical units: `pattern` is [state, step, seconds] per step. */
function recording(pattern, units, extra = () => ({})) {
  const samples = [];
  let time = 0;
  let completed = 0;
  for (let unit = 0; unit < units; unit += 1) {
    pattern.forEach(([state, step, seconds], i) => {
      samples.push({ time, status: { state, step, completed, ...extra(i) } });
      time += seconds;
    });
    completed += 1;
  }
  samples.push({ time, status: { state: 'IDLE', step: 'Ready', completed } });
  return { samples, report: { problems: [], triangles: 1000, meshes: 20 } };
}

const spec = (...checks) => ({ acceptance: checks.map((check, i) => ({ id: `C${i}`, text: 'rule', checkedBy: 'code', check })) });
const results = (theSpec, theRecording) => evaluateAcceptance(theSpec, theRecording).map((entry) => entry.result);

describe('acceptance checks on a recording', () => {
  const pattern = [['INFEED', 'Carrier in', 4], ['WORK', 'Placing A', 10], ['WORK', 'Placing B', 6], ['OUTPUT', 'Carrier out', 4]];

  it('measure the time between units and per unit in given states', () => {
    const run = recording(pattern, 4);
    expect(counterTimes(run.samples, 'completed')).toEqual([24, 48, 72, 96]);
    expect(results(spec(
      { kind: 'unitInterval', counter: 'completed', target: 24, tolerance: 0.05 },
      { kind: 'unitInterval', counter: 'completed', target: 30, tolerance: 0.1 },
      { kind: 'stateTime', states: ['WORK'], counter: 'completed', target: 16, tolerance: 0.05 },
      { kind: 'stateTime', states: ['WORK'], counter: 'completed', target: 12, tolerance: 0.1 },
    ), run)).toEqual(['pass', 'fail', 'pass', 'fail']);
  });

  it('check the order of steps within each unit', () => {
    const run = recording(pattern, 3);
    expect(results(spec(
      { kind: 'stepOrder', contains: ['Placing A', 'Placing B'] },
      { kind: 'stepOrder', contains: ['Placing B', 'Placing A'] },
      { kind: 'stepOrder', contains: ['Placing A', 'Placing C'] },
    ), run)).toEqual(['pass', 'fail', 'fail']);
  });

  it('check states shown, status values reached, the automatic checks and the budget', () => {
    const run = recording(pattern, 3, (i) => ({ screws: i * 2 }));
    expect(results(spec(
      { kind: 'statesSeen', states: ['INFEED', 'WORK', 'OUTPUT'] },
      { kind: 'statesSeen', states: ['HOLDING'] },
      { kind: 'statusReaches', field: 'screws', value: 6 },
      { kind: 'statusReaches', field: 'screws', value: 8 },
      { kind: 'statusReaches', field: 'screws', value: 4 },
      { kind: 'statusReaches', field: 'step', value: 'Placing B' },
      { kind: 'automaticChecks' },
      { kind: 'budget', triangles: 900, meshes: 800 },
    ), run)).toEqual(['pass', 'fail', 'pass', 'fail', 'fail', 'pass', 'pass', 'fail']);
  });

  it('fail per-unit checks when no unit finished', () => {
    const run = recording(pattern, 1);
    expect(results(spec({ kind: 'unitInterval', counter: 'completed', target: 24, tolerance: 0.1 }), run)).toEqual(['fail']);
  });

  it('leave reviewer rules and unsupported checks unjudged', () => {
    const run = recording(pattern, 3);
    const theSpec = { acceptance: [
      { id: 'look', text: 'looks right', checkedBy: 'reviewer', views: ['iso'], times: [1] },
      { id: 'place', text: 'parts in place', checkedBy: 'code', check: { kind: 'partPlacement', parts: ['A'], tolerance: 0.005 } },
    ] };
    expect(results(theSpec, run)).toEqual(['notChecked', 'notChecked']);
  });
});

// The spec must describe the station truthfully: the hand-written ST2 has to pass its own spec.
describe('the hand-written ST2 meets its spec', () => {
  it('passes every criterion code can check', async () => {
    const runtime = await getBuiltInScene('printer-st2').create({ scene: new THREE.Scene(), renderer: null, cameraManager: { frameObject() {} }, controls: null });
    let latest = null;
    runtime.listen((status) => { latest = status; });
    await runtime.show();
    const outcome = runAcceptance(runtime, st2, { readStatus: () => latest });
    const failed = outcome.filter((entry) => entry.result === 'fail');
    expect(failed).toEqual([]);
    const byId = Object.fromEntries(outcome.map((entry) => [entry.id, entry]));
    expect(byId['AC-work-time'].measured.every((seconds) => Math.abs(seconds - 43) < 0.1)).toBe(true);
    expect(byId['AC-unit-interval'].measured.every((seconds) => Math.abs(seconds - 53.7) < 0.1)).toBe(true);
    expect(byId['AC-placement'].result).toBe('notChecked');
    expect(outcome.filter((entry) => entry.checkedBy === 'reviewer').every((entry) => entry.result === 'notChecked')).toBe(true);
  }, 120_000);
});
