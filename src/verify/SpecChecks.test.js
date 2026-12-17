import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getBuiltInScene } from '../station/registry.js';
import { counterTimes, evaluateAcceptance, measurePlacement, missingNames, runAcceptance, workOnlyStates } from './SpecChecks.js';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import st2 from '../station/printer-line/st2-frame/spec.json';

const STATIONS = fileURLToPath(new URL('../station/', import.meta.url));
const specFiles = readdirSync(STATIONS, { recursive: true }).filter((file) => path.basename(file) === 'spec.json' && !file.startsWith('drafts'));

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

  it('leave reviewer rules unjudged, and part placement when the recording has no scene', () => {
    const run = recording(pattern, 3);
    const theSpec = { acceptance: [
      { id: 'look', text: 'looks right', checkedBy: 'reviewer', views: ['iso'], times: [1] },
      { id: 'place', text: 'parts in place', checkedBy: 'code', check: { kind: 'partPlacement', parts: ['A'], tolerance: 0.005 } },
    ] };
    expect(results(theSpec, run)).toEqual(['notChecked', 'notChecked']);
  });

  it('judge part placement from the measurements of each unit', () => {
    const place = (tolerance = 0.005) => spec({ kind: 'partPlacement', parts: ['A', 'B'], tolerance });
    const with_ = (placements) => ({ ...recording(pattern, 3), placements });
    const good = { time: 20, parts: { A: { error: 0.001 }, B: { error: 0.003 } } };
    expect(results(place(), with_([good, good]))).toEqual(['pass']);
    expect(evaluateAcceptance(place(), with_([good]))[0].detail).toBe('2 parts in 1 unit(s); worst B, 3.0 mm off (limit 5.0 mm)');
    const off = { time: 44, parts: { A: { error: 0.001 }, B: { error: 0.012 } } };
    const result = evaluateAcceptance(place(), with_([good, off]))[0];
    expect(result.result).toBe('fail');
    expect(result.detail).toBe('B is 12.0 mm from its end pose (at 44 s)');
    expect(results(place(0.02), with_([good, off]))).toEqual(['pass']);
    expect(evaluateAcceptance(place(), with_([{ time: 20, parts: { A: { error: 0 }, B: { missing: 'hidden' } } }]))[0].detail).toBe('B: hidden');
    expect(evaluateAcceptance(place(), with_([]))[0].detail).toBe('no unit finished its work');
  });
});

describe('part placement in a scene', () => {
  const placeSpec = {
    products: [{
      id: 'Widget',
      frame: { description: 'test', originAtWork: [0, 1, 0] },
      parts: [
        { id: 'Lid', end: { place: 'assembled', at: [0, 0.1, 0] } },
        { id: 'Peg', end: { place: 'assembled', at: [0.05, 0, 0] } },
        { id: 'Spare' },
      ],
    }],
  };
  const widget = (x, lidAt) => {
    const root = new THREE.Group();
    root.name = 'Widget';
    root.position.set(x, 1, 0);
    const lid = new THREE.Object3D();
    lid.name = 'Lid';
    lid.position.set(...lidAt);
    const peg = new THREE.Object3D();
    peg.name = 'Peg';
    peg.position.set(0.05, 0, 0);
    root.add(lid, peg);
    return root;
  };

  it('measure each part in its product frame, on the product nearest the work position', () => {
    const station = new THREE.Group();
    station.position.set(10, 0, 5);
    station.rotation.y = 1;
    // The finished unit has moved 0.3 m on; the next one, still unbuilt, is further away.
    station.add(widget(0.3, [0, 0.1, 0.002]), widget(-1.6, [0.4, 0, 0]));
    const measured = measurePlacement(station, placeSpec, ['Lid', 'Peg', 'Spare']);
    expect(measured.Lid.error).toBeCloseTo(0.002, 6);
    expect(measured.Peg.error).toBeCloseTo(0, 6);
    expect(measured.Spare).toEqual({ missing: 'the spec gives no end pose' });
  });

  it('measure a part whose end pose is on equipment in the station frame', () => {
    const station = new THREE.Group();
    station.position.set(3, 0, 0);
    const spare = new THREE.Object3D();
    spare.name = 'Spare';
    spare.position.set(1, 0.8, -1.003);
    const far = spare.clone();
    far.position.set(2, 0.8, -1);
    station.add(spare, far);
    const onShelf = { equipment: [{ id: 'Shelf' }], products: [{ ...placeSpec.products[0], parts: [{ id: 'Spare', end: { place: 'Shelf', at: [1, 0.8, -1] } }] }] };
    expect(measurePlacement(station, onShelf, ['Spare']).Spare.error).toBeCloseTo(0.003, 6);
  });

  it('report parts that are missing or hidden', () => {
    const station = new THREE.Group();
    const unit = widget(0, [0, 0.1, 0]);
    unit.getObjectByName('Peg').visible = false;
    unit.getObjectByName('Lid').name = 'Cover';
    station.add(unit);
    expect(measurePlacement(station, placeSpec, ['Lid', 'Peg'])).toEqual({
      Lid: { missing: "no object named 'Lid' in 'Widget'" },
      Peg: { missing: 'hidden' },
    });
    expect(measurePlacement(new THREE.Group(), placeSpec, ['Lid'])).toEqual({ Lid: { missing: "no object named 'Widget'" } });
  });

  it('find spec ids that name nothing in the scene', () => {
    const station = new THREE.Group();
    station.add(widget(0, [0, 0.1, 0]));
    const named = { equipment: [{ id: 'Robot', tools: [{ id: 'Gripper' }] }], products: [{ id: 'Widget', carrier: { id: 'Pallet' }, parts: [{ id: 'Lid' }, { id: 'Peg' }] }] };
    expect(missingNames(station, named)).toEqual(['Robot', 'Gripper', 'Pallet']);
    expect(results({ acceptance: [{ id: 'n', text: 'named', checkedBy: 'code', check: { kind: 'objectNames' } }] }, { ...recording([['WORK', 'w', 1]], 2), names: { time: 3, missing: ['Robot'] } })).toEqual(['fail']);
  });

  it('know which states mean the work is under way', () => {
    expect([...workOnlyStates(st2)].sort()).toEqual(['ADJUSTING', 'FASTENING', 'FRAME_ASSEMBLY']);
  });
});

async function openSt2() {
  const runtime = await getBuiltInScene('printer-st2').create({ scene: new THREE.Scene(), renderer: null, cameraManager: { frameObject() {} }, controls: null });
  let latest = null;
  runtime.listen((status) => { latest = status; });
  await runtime.show();
  return { runtime, readStatus: () => latest };
}

// The spec must describe the station truthfully: the hand-written ST2 has to pass its own spec.
describe('the hand-written ST2 meets its spec', () => {
  it('passes every criterion code can check', async () => {
    const { runtime, readStatus } = await openSt2();
    const outcome = runAcceptance(runtime, st2, { readStatus });
    const failed = outcome.filter((entry) => entry.result === 'fail');
    expect(failed).toEqual([]);
    const byId = Object.fromEntries(outcome.map((entry) => [entry.id, entry]));
    expect(byId['AC-work-time'].measured.every((seconds) => Math.abs(seconds - 43) < 0.1)).toBe(true);
    expect(byId['AC-unit-interval'].measured.every((seconds) => Math.abs(seconds - 53.7) < 0.1)).toBe(true);
    expect(byId['AC-names'].result).toBe('pass');
    expect(byId['AC-placement'].result).toBe('pass');
    expect(byId['AC-placement'].measured).toHaveLength(3);
    expect(outcome.filter((entry) => entry.checkedBy === 'reviewer').every((entry) => entry.result === 'notChecked')).toBe(true);
  }, 120_000);

  it('fails the placement check when the spec puts a part 1 cm elsewhere', async () => {
    const moved = structuredClone(st2);
    moved.products[0].parts.find((part) => part.id === 'Bed').end.at[1] += 0.01;
    const { runtime, readStatus } = await openSt2();
    const placement = runAcceptance(runtime, moved, { readStatus }).find((entry) => entry.id === 'AC-placement');
    expect(placement.result).toBe('fail');
    expect(placement.detail).toMatch(/^Bed is 10\.0 mm from its end pose/);
  }, 120_000);
});

// Every spec must describe its station truthfully: the station passes its own spec's code criteria.
describe('every station with a spec meets it', () => {
  specFiles.forEach((file) => {
    it(`${file}`, async () => {
      const spec = JSON.parse(readFileSync(path.join(STATIONS, file), 'utf8'));
      const runtime = await getBuiltInScene(spec.meta.id).create({ scene: new THREE.Scene(), renderer: null, cameraManager: { frameObject() {} }, controls: null });
      let latest = null;
      runtime.listen((status) => { latest = status; });
      await runtime.show();
      const failed = runAcceptance(runtime, spec, { readStatus: () => latest }).filter((entry) => entry.result === 'fail');
      expect(failed).toEqual([]);
    }, 120_000);
  });
});
