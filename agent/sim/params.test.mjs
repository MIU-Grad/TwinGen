import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTwinlog } from '../../src/sim/twinlog.js';
import { REPO, TARGET_SHARE, applyOverrides, buildParams, idealCycle, lineParams, loadLine, plannedSeconds } from './params.mjs';

const TOY = 'toy-car-line-sonnet';
const MODEL_DIR = path.join(REPO, 'sim/models', TOY);
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

describe('params.json for a line (agent/sim/params.mjs)', () => {
  const params = lineParams(TOY);

  it('takes the stations in line order with their simulation sections', () => {
    expect(params).toMatchObject({ format: 'twinsim-params', formatVersion: 1, line: TOY, runSize: 20 });
    expect(params.stations.map((station) => station.label)).toEqual(['ST1 Drill axle holes', 'ST2 Insert axles', 'ST3 Check wheels']);
    const [drill, , check] = params.stations;
    expect(drill.phases.work).toEqual({ resource: 'drill', distribution: 'triangular', min: 5.2, typical: 5.2, max: 5.46 });
    expect(drill.resources.drill.capacity).toBe(1);
    expect(drill.breakdowns).toEqual([{ resource: 'drill', name: 'Bit change', mtbf: 3000, mttr: 30 }]);
    expect(check.scrapRate).toBe(0.05);
  });

  it('times the belts as the 3D line moves them: length / speed, one pitch apart', () => {
    expect(params.belts).toEqual([
      expect.objectContaining({ id: 'belt-1', from: 'toy-car-line-drill', to: 'toy-car-line-axle', capacity: 23, travelSeconds: 37, spacingSeconds: 1.6, waiting: 'Waiting for ST1 Drill axle holes' }),
      expect.objectContaining({ id: 'belt-2', from: 'toy-car-line-axle', to: 'toy-car-line-check', capacity: 22, travelSeconds: 35.5, spacingSeconds: 1.6 }),
    ]);
  });

  it('runs at most ten times the expected run', () => {
    expect(params.horizon).toBe(6300);
  });

  it('matches the copy beside the reference model (npm run sim -- <line> --write-params updates it)', () => {
    expect(readJson(path.join(MODEL_DIR, 'params.json'))).toEqual(params);
  });

  it('refuses a station whose spec has no simulation section', () => {
    const line = loadLine(path.join(REPO, 'src/station/generated', TOY));
    const [first] = line.lineJson.stations;
    const broken = { ...line.stationSpecs, [first.id]: { ...line.stationSpecs[first.id], simulation: undefined } };
    expect(() => buildParams({ ...line, stationSpecs: broken })).toThrow(/no simulation section/);
  });

  it('gives the line one 8-hour shift with a break, and a target of 85 % of what its bottleneck could make', () => {
    expect(params.operations).toEqual({
      shift: { lengthHours: 8, breaks: [{ name: 'Break', afterHours: 4, minutes: 30 }] },
      shiftsPerWeek: 10,
      start: 'empty',
      warmupHours: 1,
      target: { perShift: 1530, assumed: true },
      assumed: true,
    });
    // 27 000 s planned ÷ ST3's 15 s = 1 800; × 0.85 = 1 530.
    expect(plannedSeconds(params.operations.shift)).toBe(27000);
    expect(params.stations.map(idealCycle)).toEqual([12, 10, 15]);
    expect(Math.floor((27000 / 15) * TARGET_SHARE)).toBe(params.operations.target.perShift);
  });

  it('prices a second machine at the bottleneck, with every rate marked assumed', () => {
    expect(params.economics).toEqual({
      currency: 'EUR',
      marginPerUnit: 5,
      scrapCostPerUnit: 2,
      downtimeCostPerHour: 200,
      investments: [{ id: 'second-st3', name: 'Second ST3 Check wheels machine', price: 20000, set: { '/stations/2/resources/cell/capacity': 2 } }],
      assumed: true,
    });
    const doubled = applyOverrides(params, params.economics.investments[0].set);
    expect(idealCycle(doubled.stations[2])).toBe(7.5);
  });

  it('applies overrides by JSON pointer to a copy', () => {
    const changed = applyOverrides(params, { '/belts/1/capacity': 1, '/stations/2/scrapRate': 0 });
    expect(changed.belts[1].capacity).toBe(1);
    expect(changed.stations[2].scrapRate).toBe(0);
    expect(params.belts[1].capacity).toBe(22);
    expect(() => applyOverrides(params, { '/belts/1/nothing': 1 })).toThrow(/names nothing/);
    expect(() => applyOverrides(params, { 'belts/1/capacity': 1 })).toThrow(/JSON pointer/);
  });
});

describe('the reference model\'s sample log', () => {
  const log = readJson(path.join(MODEL_DIR, 'sample.log.json'));

  it('is twinlog v1', () => {
    expect(checkTwinlog(log)).toEqual([]);
    expect(log).toMatchObject({ line: TOY, source: 'simpy', seed: 8, runSize: 20 });
  });

  it('has the breakdowns and the reject the 3D player is tested on', () => {
    const kinds = new Set(log.events.map((event) => event.kind));
    ['release', 'wait', 'arrive', 'start', 'finish', 'leave', 'exit', 'reject', 'down', 'up'].forEach((kind) => expect(kinds).toContain(kind));
    expect(log.summary).toMatchObject({ finished: true, exited: 19, rejected: 1 });
  });

  it('was made from the params beside the model', () => {
    expect(log.events.filter((event) => event.kind === 'release')).toHaveLength(readJson(path.join(MODEL_DIR, 'params.json')).runSize);
  });

  it('accepts the shift header of a shift run, and refuses a malformed one', () => {
    const shift = structuredClone(log);
    shift.options.shift = true;
    shift.shift = { start: 0, end: 28800, plannedSeconds: 27000, breaks: [{ name: 'Break', start: 14400, end: 16200 }] };
    expect(checkTwinlog(shift)).toEqual([]);
    shift.shift.breaks[0].when = 'lunch';
    delete shift.shift.plannedSeconds;
    expect(checkTwinlog(shift).length).toBe(2);
  });

  it('fails the shape check for events that are not twinlog', () => {
    const bad = structuredClone(log);
    bad.events[0] = { t: 0, kind: 'teleport', station: 'x', unit: 1 };
    bad.events[1].unit = 0;
    expect(checkTwinlog(bad).length).toBeGreaterThan(0);
  });
});
