import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { StepSequencer } from '../station/kit/StepSequencer.js';
import { lineFields } from '../station/kit/Line.js';
import { LogTimeline } from './LogTimeline.js';
import { compareRuns } from './conformance.js';
import { defaultLogUrls, defaultSimLog, simLogFromAddress, simLogUrl } from './address.js';
import { openLine, runLine } from './headless.js';
import { checkTwinlog } from './twinlog.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MODEL = path.join(REPO, 'sim/models/toy-car-line-sonnet');
const readJson = (name) => JSON.parse(readFileSync(path.join(MODEL, name), 'utf8'));
const params = readJson('params.json');
const sample = readJson('sample.log.json');      // SimPy, seed 8: two breakdowns, one reject
const nominal = readJson('nominal.log.json');    // SimPy without variability, breakdowns or scrap
const twin = readJson('twin-nominal.log.json');  // the 3D line's own run, every car good

describe('the step sequencer\'s simulation hooks (kit)', () => {
  it('keeps its own clock, exact inside a frame', () => {
    const starts = [];
    const sequencer = new StepSequencer({ onStepStart: (step) => starts.push([step.label, sequencer.now]) });
    sequencer.queue('A', 'one', 0.3);
    sequencer.queue('A', 'two', 0.5);
    sequencer.advance(1);
    expect(starts.map(([label]) => label)).toEqual(['one', 'two']);
    expect(starts[0][1]).toBe(0);
    expect(starts[1][1]).toBeCloseTo(0.3, 9);
    expect(sequencer.now).toBe(1);
    sequencer.clear();
    expect(sequencer.now).toBe(0);
  });

  it('lets stretch set each step\'s duration as it begins', () => {
    const sequencer = new StepSequencer();
    const seen = [];
    sequencer.stretch = (step, queued) => {
      seen.push([step.label, queued.length]);
      return step.duration * 2;
    };
    let ended = 0;
    sequencer.queue('A', 'one', 1, {}, { onEnd: () => { ended = sequencer.now; } });
    sequencer.queue('A', 'two', 1);
    sequencer.advance(2.5);
    expect(seen).toEqual([['one', 1], ['two', 0]]);
    expect(ended).toBe(2);
  });
});

describe('a log as a timeline (LogTimeline)', () => {
  const timeline = new LogTimeline(sample);

  it('lists what each station takes, when it hands on, and its breakdowns', () => {
    expect(timeline.takes[0]).toHaveLength(20);
    expect(timeline.takes[0][0]).toEqual({ unit: 1, t: 0, source: 'source' });
    expect(timeline.takes[1][0].source).toBe('belt-1');
    // ST1: intake 3.6 + work 5.2..5.46 (triangular) + output 3.2.
    expect(timeline.leaveTime(0, 1)).toBeGreaterThanOrEqual(12);
    expect(timeline.leaveTime(0, 1)).toBeLessThanOrEqual(12.26 + 1e-9);
    expect(timeline.downs[0]).toEqual([expect.objectContaining({ name: 'Bit change' })]);
    const [down] = timeline.downs[0];
    expect(timeline.downAt(0, down.start + 1)).toBe(down);
    expect(timeline.downBetween(0, 0, 1000)).toBeCloseTo(down.end - down.start, 6);
  });

  it('knows which station rejects which unit, and each step state\'s phase', () => {
    const rejected = sample.events.find((event) => event.kind === 'reject').unit;
    expect(timeline.rejectedAt(rejected)).toBe(2);
    expect(timeline.rejectedAt(1)).toBe(-1);
    expect(timeline.phaseOf(0, 'DRILLING')).toBe('work');
    expect(timeline.phaseOf(2, 'REJECTING')).toBe('output');
    expect(timeline.phaseOf(0, 'WAITING')).toBeNull();
  });
});

describe('the toy-car line in 3D, without a browser', () => {
  let line;
  beforeAll(async () => { line = await openLine('toy-car-line-sonnet'); });

  it('records its own run as a twinlog that agrees with SimPy\'s nominal run', () => {
    const run = runLine(line, { params, rejects: false });
    expect(run.finished).toBe(true);
    expect(checkTwinlog({ ...run.log, summary: {} })).toEqual([]);
    expect(run.log.events.filter((event) => event.kind === 'exit')).toHaveLength(20);
    const { problems, rows } = compareRuns(nominal, run.log);
    expect(problems).toEqual([]);
    expect(rows.find((row) => row.measure === 'makespan (s)')).toMatchObject({ simpy: 394.5, twin: 394.5 });
  });

  it('matches the recorded 3D run kept beside the model', () => {
    const run = runLine(line, { params, rejects: false });
    expect(run.log.events).toEqual(twin.events);
  });

  it('plays a SimPy run: every hand-over within a frame, breakdowns shown, the same car rejected', () => {
    const seen = { down: new Set(), alarm: false };
    const light = line.stations[0].parts.stackLight;
    const set = light.set.bind(light);
    light.set = (mode) => { if (mode === 'alarm') seen.alarm = true; set(mode); };
    const update = line.update.bind(line);
    line.update = (delta) => {
      update(delta);
      line.stations.forEach((station, i) => { if (station.cycle.status.state === 'DOWN') seen.down.add(i); });
    };
    let run;
    try {
      run = runLine(line, { params, play: sample });
    } finally {
      delete line.update;
      light.set = set;
    }
    expect(run.finished).toBe(true);
    expect(run.problems).toEqual([]);
    expect(run.seconds).toBeCloseTo(sample.summary.makespan, 1);
    expect(run.lateness.max).toBeLessThan(1 / 30);
    const key = (event) => `${event.kind}:${event.station}:${event.unit}`;
    const handOvers = (log) => log.events.filter((event) => ['arrive', 'leave', 'exit', 'reject'].includes(event.kind));
    const simTimes = new Map(handOvers(sample).map((event) => [key(event), event.t]));
    const played = handOvers(run.log);
    expect(played).toHaveLength(simTimes.size);
    played.forEach((event) => expect(Math.abs(event.t - simTimes.get(key(event)))).toBeLessThan(1 / 30));
    expect([...seen.down].sort()).toEqual([0, 1]);
    expect(seen.alarm).toBe(true);
    expect(run.log.events.filter((event) => event.kind === 'reject').map((event) => event.unit))
      .toEqual(sample.events.filter((event) => event.kind === 'reject').map((event) => event.unit));
  });

  it('shows the timeline in the line\'s read-out, and runs self-timed again after a played log', () => {
    expect(line.status.timeline).toBe('Self-timed');
    expect(lineFields(['A']).map(([label]) => label)).toContain('Timeline');
    runLine(line, { params, play: sample, limit: 5 });
    expect(line.timeline).toBe('Self-timed');
    expect(line.stations[0].cycle.sequencer.stretch).toBeNull();
  });

  it('refuses a log of another line', () => {
    const other = { ...sample, stations: sample.stations.slice(0, 2) };
    expect(() => runLine(line, { params, play: other })).toThrow(/doesn't fit the line/);
  });
});

describe('?simlog= in the page address', () => {
  it('names the scene\'s sample log, or any log by its address', () => {
    expect(simLogUrl('sample', 'toy-car-line-sonnet')).toBe('/sim/models/toy-car-line-sonnet/sample.log.json');
    expect(simLogUrl('/sim/out/x/base-seed3.log.json', 'x')).toBe('/sim/out/x/base-seed3.log.json');
    expect(simLogUrl(null, 'x')).toBeNull();
    expect(simLogUrl('off', 'x')).toBeNull();
  });

  it('plays the line\'s own SimPy run by default (batch 8): the agent server\'s, else the saved one', async () => {
    const json = (body, type = 'application/json') => ({ ok: true, headers: { get: () => type }, json: async () => body });
    const asked = [];
    const line = { slug: 'toy-car-line-sonnet' };
    expect(defaultLogUrls('toy-car-line-sonnet')).toEqual(['/agent-api/lines/toy-car-line-sonnet/sim/log', '/sim/models/toy-car-line-sonnet/sample.log.json']);
    // The agent server is down (the dev server's page instead of JSON): the saved run.
    const found = await defaultSimLog(line, { fetchLog: async (url) => { asked.push(url); return url.startsWith('/agent-api') ? json('<html>', 'text/html') : json(sample); } });
    expect(found.url).toBe('/sim/models/toy-car-line-sonnet/sample.log.json');
    expect(asked).toHaveLength(2);
    // Another line's log, or none at all: the line times itself, quietly.
    expect(await defaultSimLog(line, { fetchLog: async () => json({ ...sample, line: 'other' }) })).toBeNull();
    expect(await defaultSimLog({ slug: 'x' }, { fetchLog: async () => ({ ok: false }) })).toBeNull();
    expect(await defaultSimLog({}, { fetchLog: async () => json(sample) })).toBeNull();
  });

  it('plays a fetched log, and says why when it can\'t', async () => {
    const line = await openLine('toy-car-line-sonnet');
    const driver = await simLogFromAddress(line, { url: '/x.json', fetchLog: async () => ({ ok: true, json: async () => sample }) });
    expect(driver).toBeTruthy();
    expect(line.timeline).toMatch(/^SimPy log · seed 8 · scenario base/);
    driver.detach();
    delete line.simDriver;
    const none = await simLogFromAddress(line, { url: '/x.json', fetchLog: async () => ({ ok: true, json: async () => ({ format: 'other' }) }) });
    expect(none).toBeNull();
    expect(line.timeline).toMatch(/^Self-timed \(SimPy log not played: not a twinlog v1/);
  });
});
