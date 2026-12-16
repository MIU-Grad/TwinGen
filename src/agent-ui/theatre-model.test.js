// The shift theatre's logic (batch 8): picking a shift, the overlay's numbers, the markers,
// "Show me" moments, the compare table, the "×2" badges and the exports.
import { describe, expect, it } from 'vitest';
import {
  capacityBadges, clock, compareCsv, hudAt, markersOf, minuteAt, momentFor, nextMarker, paceEvents, pickSeed, seedStanding,
  shiftTable, stateCounts, stationsAt, summaryHtml, timelineCsv, unbuildable,
} from './theatre-model.js';

const range = (mean) => ({ mean, low: mean - 5, high: mean + 5 });
const results = {
  runs: 4,
  scenarios: [
    { id: 'base', kind: 'base', kpis: { output: range(100) }, perRun: [{ seed: 1, output: 90 }, { seed: 2, output: 101 }, { seed: 3, output: 120 }, { seed: 4, output: 97 }] },
    { id: 'more', kind: 'investment', kpis: { output: range(130) }, perRun: [{ seed: 1, output: 125 }, { seed: 2, output: 131 }, { seed: 3, output: 140 }, { seed: 4, output: 129 }] },
  ],
};

/** A 5-minute shift, 10 cars a minute against a target of 40 (8 a minute), ST2 down in minute 3. */
function timeline() {
  const t = [60, 120, 180, 240, 300];
  return {
    format: 'twinsim-timeline', scenario: 'base', seed: 2, step: 60, start: 0, end: 300, target: 40, currency: 'EUR', bottleneck: 's2',
    stations: [{ id: 's1', code: 'ST1' }, { id: 's2', code: 'ST2' }],
    series: {
      t, planned: t, good: [2, 4, 5, 9, 13], scrap: [0, 0, 1, 1, 1], targetPace: [8, 16, 24, 32, 40],
      oee: [0.5, 0.6, 0.55, 0.6, 0.65], availability: [1, 1, 0.8, 0.85, 0.88], performance: [0.5, 0.6, 0.7, 0.71, 0.74], quality: [1, 1, 0.83, 0.9, 0.93],
      downMinutes: [0, 0, 1, 1, 1], contribution: [10, 20, 23, 43, 63], downtimeCost: [0, 0, 5, 5, 5],
    },
    lanes: {
      s1: { busy: [1, 1, 0.5, 1, 1], starved: [0, 0, 0, 0, 0], blocked: [0, 0, 0.5, 0, 0], down: [0, 0, 0, 0, 0], break: [0, 0, 0, 0, 0] },
      s2: { busy: [1, 1, 0, 1, 1], starved: [0, 0, 0, 0, 0], blocked: [0, 0, 0, 0, 0], down: [0, 0, 1, 0, 0], break: [0, 0, 0, 0, 0] },
    },
    events: [
      { kind: 'down', station: 's2', name: 'Jam', start: 120, end: 180 },
      { kind: 'scrap', station: 's2', t: 150, unit: 7 },
      { kind: 'down', station: 's1', name: 'Bit', start: 200, end: 210 },
    ],
    final: { output: { good: 13, scrap: 1, target: 40, hit: false }, oee: { oee: 0.65, availability: 0.88, performance: 0.74, quality: 0.93 }, downtime: { seconds: 70 }, money: { contribution: 63, downtimeCost: 5 }, shift: { plannedSeconds: 300 } },
  };
}

describe('the shift theatre', () => {
  it('picks the typical, worst and best shift, and says where a shift stands', () => {
    expect(pickSeed(results, 'base', 'typical')).toBe(2);
    expect(pickSeed(results, 'base', 'worst')).toBe(1);
    expect(pickSeed(results, 'base', 'best')).toBe(3);
    // A tie (131 and 129 are both 1 from the mean) goes to the earlier shift.
    expect(pickSeed(results, 'more', 'typical')).toBe(2);
    expect(pickSeed(results, 'what-if-9', 'worst')).toBe(1);
    expect(pickSeed(null)).toBe(1);
    expect(seedStanding(results, 'base', 3)).toEqual({ which: 'best', rank: 1, of: 4, output: 120 });
    expect(seedStanding(results, 'base', 4)).toMatchObject({ which: null, rank: 3 });
  });

  it('writes the clock from the shift\'s start', () => {
    expect(clock(8065)).toBe('02:14:25');
    expect(clock(3700, 3600)).toBe('00:01:40');
    expect(clock(-5)).toBe('00:00:00');
  });

  it('reads the overlay\'s numbers from the last whole minute; counts from the log', () => {
    const tl = timeline();
    expect(minuteAt(tl, 30)).toBe(-1);
    expect(minuteAt(tl, 60)).toBe(0);
    expect(minuteAt(tl, 299)).toBe(3);
    const early = hudAt(tl, null, 30);
    expect(early).toMatchObject({ good: 0, oee: null, downMinutes: 0, pace: 4 });
    const hud = hudAt(tl, null, 190);
    expect(hud).toMatchObject({ good: 5, scrap: 1, oee: 0.55, availability: 0.8, downMinutes: 1, contribution: 23 });
    expect(hud.pace).toBeCloseTo(24 + 8 / 6, 6);
    const states = { exits: [10, 20, 30, 70, 185], scraps: [150] };
    expect(hudAt(tl, states, 190)).toMatchObject({ good: 5, scrap: 1 });
    expect(hudAt(tl, states, 25).good).toBe(2);
  });

  it('reads each station\'s KPIs so far for the full-screen HUD, with its breakdowns', () => {
    const tl = timeline();
    tl.stationSeries = {
      s1: { units: [3, 6, 8, 11, 14], scrap: [0, 0, 0, 0, 0], oee: [0.5, 0.55, 0.5, 0.52, 0.6], utilisation: [0.9, 0.9, 0.8, 0.82, 0.85], downMinutes: [0, 0, 0, 0.167, 0.167], starvedShare: [0, 0, 0, 0, 0], blockedShare: [0, 0, 0.1, 0.07, 0.06] },
      s2: { units: [2, 4, 5, 9, 13], scrap: [0, 0, 1, 1, 1], oee: [0.4, 0.5, 0.3, 0.4, 0.5], utilisation: [0.8, 0.9, 0.6, 0.7, 0.75], downMinutes: [0, 0, 1, 1, 1], starvedShare: [0.1, 0.05, 0.03, 0.02, 0.02], blockedShare: [0, 0, 0, 0, 0] },
    };
    const [s1, s2] = stationsAt(tl, 150);
    expect(s1).toMatchObject({ code: 'ST1', units: 6, oee: 0.55, stops: 0, breakdown: null });
    expect(s2).toMatchObject({ units: 4, utilisation: 0.9, starved: 0.05, stops: 1, breakdown: { name: 'Jam', left: 30 } });
    expect(stationsAt(tl, 205)[0]).toMatchObject({ units: 8, blocked: 0.1, stops: 1, breakdown: { name: 'Bit' } });
    expect(stationsAt(tl, 30)[0]).toMatchObject({ units: 0, oee: null }); // before the first whole minute
    delete tl.stationSeries; // an older timeline: the breakdowns still read, the KPIs are unknown, not 0
    expect(stationsAt(tl, 150)[1]).toMatchObject({ known: false, units: null, oee: null, downMinutes: null, stops: 1 });
    expect(stateCounts(['working', 'down', 'working', 'starved'])).toMatchObject({ working: 2, down: 1, starved: 1, blocked: 0 });
  });

  it('marks breakdowns, scrap, and when the output falls behind the target pace', () => {
    const tl = timeline();
    expect(paceEvents(tl, { settle: 0, gap: 0 })).toEqual([]);
    tl.series.good = [10, 18, 20, 33, 45];
    expect(paceEvents(tl, { settle: 0, gap: 0 }).map((e) => [e.kind, e.t])).toEqual([['pace-lost', 180], ['pace-regained', 240]]);
    const markers = markersOf(tl);
    expect(markers.map((m) => m.kind)).toEqual(['down', 'scrap', 'down']);
    expect(markers[0]).toMatchObject({ x: 0.4, label: 'ST2 down: Jam, 1.0 min' });
    expect(nextMarker(markers, 0)).toMatchObject({ kind: 'down', at: 116 });
    expect(nextMarker(markers, 200)).toBeNull();
  });

  it('finds the moment each "Show me" plays', () => {
    const tl = timeline();
    expect(momentFor('breakdowns', tl)).toMatchObject({ t: 114, station: 's2' });
    expect(momentFor('oee', tl).station).toBe('s2');
    expect(momentFor('station', tl, { station: 's1' })).toMatchObject({ t: 194, station: 's1' });
    expect(momentFor('scrap', tl)).toMatchObject({ t: 140, station: 's2' });
    expect(momentFor('output', tl).why).toMatch(/isn't reached/);
    expect(momentFor('bottleneck', tl)).toMatchObject({ t: 120, station: 's2' });
  });

  it('lays out A, B and the difference, better or worse by the KPI', () => {
    const rows = shiftTable({ good: 100, scrap: 4, oee: 0.8, availability: 0.9, downMinutes: 10, contribution: 500 }, { good: 110, scrap: 6, oee: 0.85, availability: 0.9, downMinutes: 5, contribution: 540 });
    expect(rows.map((r) => [r.key, r.delta, r.tone])).toEqual([
      ['good', '+10', 'better'], ['scrap', '+2', 'worse'], ['oee', '+5.0 pt', 'better'], ['availability', '±0.0 pt', 'same'], ['downMinutes', '−5.0', 'better'], ['contribution', '+€40', 'better'],
    ]);
    expect(shiftTable({ good: 1 }, null)[0]).toMatchObject({ a: '1', b: null, delta: null });
  });

  it('badges what the 3D line can\'t build', () => {
    const set = { '/stations/2/resources/cell/capacity': 2, '/stations/1/scrapRate': 0.01 };
    expect(capacityBadges(set)).toEqual({ 2: '×2' });
    expect(unbuildable(set, [{ code: 'ST1' }, { code: 'ST2' }, { code: 'ST3' }])).toBe('2 ST3 machines');
    expect(unbuildable({ '/stations/0/phases/work/typical': 3 }, [{ code: 'ST1' }])).toBe('a faster ST1');
    expect(unbuildable({ '/stations/1/breakdowns/0/mttr': 10 })).toBeNull();
  });

  it('exports the shift and the comparison as CSV, and a one-page summary', () => {
    const a = timeline();
    const b = { ...timeline(), scenario: 'more', final: { ...a.final, output: { ...a.final.output, good: 20 } } };
    const text = timelineCsv(a, 'Base, case');
    const lines = text.trim().split('\n');
    expect(lines).toHaveLength(6);
    expect(lines[0]).toMatch(/^scenario,seed,minute,clock,good,scrap,target_pace,oee/);
    expect(lines[0]).toContain('ST2_down');
    expect(lines[3]).toMatch(/^"Base, case",2,3,00:03:00,5,1,24,0.55/);
    expect(compareCsv(a, b, ['A', 'B']).split('\n')[1]).toBe('good,13,20,7');
    const html = summaryHtml({ line: 'Toy <line>', a, b, aName: 'Base', bName: 'More', verdict: 'Better' });
    expect(html).toContain('Toy &lt;line&gt;');
    expect(html).toContain('<th>More</th>');
    expect(html).toContain('Over 30 shifts');
  });
});
