import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyOverrides, REPO } from './params.mjs';
import { hasLocalPython } from './python.mjs';
import { checkLog, throughputBound, validateModel } from './validator.mjs';

const MODEL_DIR = path.join(REPO, 'sim/models/toy-car-line-sonnet');
const PLANTED = path.join(REPO, 'agent/sim/fixtures/planted');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const params = readJson(path.join(MODEL_DIR, 'params.json'));
const sample = readJson(path.join(MODEL_DIR, 'sample.log.json'));
const nominal = readJson(path.join(MODEL_DIR, 'nominal.log.json'));
const twinLog = readJson(path.join(MODEL_DIR, 'twin-nominal.log.json'));
const checks = (problems) => [...new Set(problems.map((problem) => problem.check))].sort();

describe('the Sim validator\'s log checks (no Python needed)', () => {
  it('passes the reference model\'s runs', () => {
    expect(checkLog(sample, params)).toEqual([]);
    expect(checkLog(nominal, params)).toEqual([]);
  });

  it('works out the most the line could make: its slowest station, ST3 at 15 s a car', () => {
    expect(throughputBound(params)).toBe(240);
  });

  const broken = (change) => {
    const log = structuredClone(sample);
    change(log);
    return checkLog(log, params);
  };

  it('catches a unit that skips a station', () => {
    expect(checks(broken((log) => {
      const unit = 5;
      log.events = log.events.filter((event) => !(event.unit === unit && event.station === 'toy-car-line-axle'));
    }))).toContain('route');
  });

  it('catches a phase faster than its minimum', () => {
    expect(checks(broken((log) => {
      const finish = log.events.find((event) => event.kind === 'finish' && event.phase === 'work');
      finish.t -= 2;
    }))).toContain('times');
  });

  it('catches a breakdown that is never repaired, and one params doesn\'t have', () => {
    expect(checks(broken((log) => { log.events = log.events.filter((event) => event.kind !== 'up'); }))).toContain('breakdowns');
    expect(broken((log) => { log.events.find((event) => event.kind === 'down').name = 'Gremlins'; }).map((p) => p.message).join()).toMatch(/Gremlins/);
  });

  it('catches events out of time order and a log that is not twinlog', () => {
    expect(checks(broken((log) => { log.events[10].t = 9999; }))).toContain('order');
    expect(checks(broken((log) => { log.format = 'other'; }))).toEqual(['log']);
  });

  it('catches a belt over its capacity', () => {
    const tight = applyOverrides(params, { '/belts/1/capacity': 1 });
    expect(checks(checkLog(sample, tight))).toContain('capacity');
  });

  it('catches a run that never finishes', () => {
    expect(checks(broken((log) => {
      log.events = log.events.filter((event) => !(event.kind === 'exit' && event.unit === 20));
      log.summary = { ...log.summary, finished: false };
    }))).toContain('finish');
  });
});

describe.skipIf(!hasLocalPython())('the Sim validator on real models (Python with SimPy)', () => {
  it('passes the reference model, agreeing with the 3D line', async () => {
    const result = await validateModel({ modelPath: path.join(MODEL_DIR, 'model.py'), params, twinLog });
    expect(result.problems).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.ok).toBe(true);
    expect(Object.keys(result.runs)).toEqual(['seed A', 'seed A again', 'seed B', 'nominal', 'shift']);
    expect(result.runs.shift).toMatchObject({ finished: true, makespan: 28800 });
    expect(result.conformance.every((row) => row.ok)).toBe(true);
  }, 60_000);

  it('warns when there is no 3D run to compare with', async () => {
    const result = await validateModel({ modelPath: path.join(MODEL_DIR, 'model.py'), params });
    expect(result.ok).toBe(true);
    expect(checks(result.warnings)).toEqual(['conformance']);
  }, 60_000);

  it.each([
    ['typed-in-time', params, ['numbers']],
    ['uses-random', params, ['imports']],
    ['skips-a-station', params, ['belts', 'conformance', 'route', 'stations']],
    ['ignores-belt-capacity', applyOverrides(params, { '/belts/1/capacity': 1 }), ['capacity']],
    ['too-fast', params, ['bound', 'conformance', 'times']],
    ['never-finishes', params, ['conformance', 'finish', 'route']],
    ['ignores-breaks', params, ['shift']],
  ])('catches the planted defect %s', async (name, withParams, expected) => {
    const result = await validateModel({ modelPath: path.join(PLANTED, `${name}.py`), params: withParams, twinLog });
    expect(result.ok).toBe(false);
    expect(checks(result.problems)).toEqual(expect.arrayContaining(expected));
  }, 60_000);
});
