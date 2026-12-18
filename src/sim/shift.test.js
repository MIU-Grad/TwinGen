// Batch 8: a whole SimPy shift played on the real toy-car line, headless (SimPlan.md section 6b).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasLocalPython, runModel } from '../../agent/sim/python.mjs';
import { openLine } from './headless.js';
import { ShiftPlayer } from './ShiftPlayer.js';
import { countUpTo, differing, firstSplit, stateAt, stationStates, statesAt } from './shiftStates.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MODEL = path.join(REPO, 'sim/models/toy-car-line-sonnet');
const params = JSON.parse(readFileSync(path.join(MODEL, 'params.json'), 'utf8'));

/** Where the line is: the counts, each belt's cars and each station's state. */
const snapshot = (line) => ({
  released: line.released,
  completed: line.completed,
  rejected: line.rejected,
  belts: line.belts.map((belt) => belt.items.map((item) => [item.product.serial, Number(item.s.toFixed(3))])),
  stations: line.stations.map((station) => [station.cycle.status.state, station.cycle.status.step]),
});

describe.skipIf(!hasLocalPython())('a whole shift in the 3D line (batch 8)', () => {
  let log;
  let other;
  let line;
  beforeAll(async () => {
    ({ log } = await runModel({ modelPath: path.join(MODEL, 'model.py'), params, seed: 7, options: { shift: true } }));
    // The same seed with ST2 repaired in 10 s, not 30: the shifts are the same until ST2's first repair ends.
    ({ log: other } = await runModel({ modelPath: path.join(MODEL, 'model.py'), params, seed: 7, options: { shift: true }, overrides: { '/stations/1/breakdowns/0/mttr': 10 } }));
    line = await openLine('toy-car-line-sonnet');
  }, 60_000);
  afterAll(() => line?.reset());

  it('reads each station\'s state from the log', () => {
    const states = stationStates(log);
    expect(states.stations.map((s) => s.code)).toEqual(['ST1', 'ST2', 'ST3']);
    const down = log.events.find((e) => e.kind === 'down');
    const i = states.stations.findIndex((s) => s.id === down.station);
    expect(stateAt(states, i, down.t + 0.01)).toBe('down');
    expect(statesAt(states, 15000)).toEqual(['break', 'break', 'break']);
    expect(countUpTo(states.exits, log.shift.end)).toBe(log.events.filter((e) => e.kind === 'exit').length);
    expect(countUpTo(states.exits, 0)).toBe(0);
  });

  it('finds where two shifts on the same seed first split', () => {
    const a = stationStates(log);
    const b = stationStates(other);
    const firstDown = log.events.find((e) => e.kind === 'down' && e.station === log.stations[1].id).t;
    const split = firstSplit(a, b);
    expect(split).not.toBeNull();
    expect(split).toBeGreaterThan(firstDown);
    expect(differing(a, b, split / 2)).toEqual([]);
    expect(firstSplit(a, a)).toBeNull();
  });

  it('plays the shift: unlimited cars, the same output as SimPy', () => {
    const player = new ShiftPlayer(line).load(log);
    expect(line.runSize).toBe(Infinity);
    player.seekNow(player.end);
    const exited = log.events.filter((e) => e.kind === 'exit').length;
    const rejected = log.events.filter((e) => e.kind === 'reject').length;
    expect(line.completed).toBe(exited);
    expect(line.rejected).toBe(rejected);
    expect(player.driver.problems).toEqual([]);
    player.dispose();
    expect(line.runSize).toBe(20);
  }, 60_000);

  it('jumps by replaying: a jump back then forward lands exactly where a jump from the start does', async () => {
    const player = new ShiftPlayer(line).load(log);
    player.seekNow(7200);
    const direct = snapshot(line);
    player.seekNow(12000);
    player.seekNow(7200);
    expect(snapshot(line)).toEqual(direct);
    // In slices, as the page does it: the same place.
    player.seekNow(0);
    const progress = [];
    expect(await player.seek(7200, { onProgress: (p) => progress.push(p), budgetMs: 2, yieldFrame: () => Promise.resolve() })).toBe(true);
    expect(snapshot(line).completed).toBe(direct.completed);
    expect(progress.at(-1)).toBe(1);
    // The cars out so far are the log's (within the one or two the stations finish a step late).
    expect(Math.abs(line.completed - countUpTo(stationStates(log).exits, 7200))).toBeLessThanOrEqual(2);
    player.dispose();
  }, 60_000);

  it('plays at 1× and 600× in real-time frames and stops at the shift\'s end', () => {
    const player = new ShiftPlayer(line).load(log);
    let ended = 0;
    player.onEnd = () => { ended += 1; };
    player.play();
    for (let k = 0; k < 60; k += 1) player.frame(1 / 60);
    expect(player.time).toBeCloseTo(1, 6);
    player.setSpeed(600);
    for (let k = 0; k < 60 * 60; k += 1) player.frame(1 / 60);
    expect(player.time).toBe(player.end);
    expect(ended).toBe(1);
    expect(player.playing).toBe(false);
    player.dispose();
  }, 60_000);
});
