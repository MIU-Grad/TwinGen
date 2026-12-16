// What the Simulation step (step 5) shows, from results.json as the server sends it. The numbers
// are the toy car line's (30 shifts, seeds 1–30, default settings), cut down to what is read.
import { describe, expect, it } from 'vitest';
import {
  analystNow, cash, downtimeRows, investmentRows, lossSteps, markUnknown, num, numberCheckBadge, overviewStale, pct, planScenarios, playHref,
  shiftStrip, signed, simCards, stationRows, versus,
} from './sim-model.js';

const range = (mean, low = mean, high = mean) => ({ n: 30, mean, low, high });
const stations = [
  { id: 'toy-car-line-drill', code: 'ST1', name: 'Drill axle holes' },
  { id: 'toy-car-line-axle', code: 'ST2', name: 'Insert axles' },
  { id: 'toy-car-line-check', code: 'ST3', name: 'Check wheels' },
];
const station = (utilisation, starved, blocked, down, share) => ({ utilisation: range(utilisation), starvedShare: range(starved), blockedShare: range(blocked), downMinutes: range(down), stops: range(3), oee: range(0.8), bottleneckShare: range(share) });
const kpis = {
  output: range(1666.1667, 1658.3, 1674.1), hit: range(1), oee: range(0.926, 0.921, 0.931), availability: range(0.989), performance: range(0.985), quality: range(0.95),
  contribution: range(8154.9, 8113, 8197), downtimeMinutes: range(26.215), lossBreakdowns: range(19.349), lossStarved: range(6.876), lossBlocked: range(0), lossSpeed: range(19.642), lossAfterBottleneck: range(87.967),
};
const results = {
  runs: 30, shift: { lengthHours: 8, plannedSeconds: 27000 }, shiftsPerWeek: 10, target: { perShift: 1530, assumed: true },
  economics: { currency: 'EUR', assumed: true }, bottleneck: 'toy-car-line-check', week: { contribution: range(81549) },
  breakdownCost: { unitsPerShift: range(18.7667), moneyPerShift: 181.22, moneyPerWeek: 1812.17 },
  scenarios: [
    {
      id: 'base', name: 'Base case', kind: 'base', kpis,
      stations: { 'toy-car-line-drill': station(0.806, 0.007, 0.187, 2.99, 0), 'toy-car-line-axle': station(0.667, 0.02, 0.284, 18.39, 0.005), 'toy-car-line-check': station(0.985, 0.01, 0, 4.84, 0.995) },
      downtime: [
        { station: 'toy-car-line-drill', cause: 'Bit change', minutes: range(2.99, 2.28, 3.7), stops: range(6.2) },
        { station: 'toy-car-line-axle', cause: 'Jammed insertion', minutes: range(18.39, 16.92, 19.86), stops: range(36.77) },
      ],
      perRun: [{ seed: 1, output: 1654 }, { seed: 2, output: 1651 }, { seed: 3, output: 1525 }],
    },
    { id: 'second-st3', name: 'Second ST3 Check wheels machine', kind: 'investment', price: 20000, kpis: { ...kpis, output: range(2093.8) }, vsBase: { output: range(427.6, 419.5, 435.8), contribution: range(2094.6, 2054.3, 2135) }, payback: { shifts: 9.5, weeks: 1 } },
    { id: 'no-breakdowns', name: 'Without breakdowns', kind: 'reference', kpis },
  ],
};

describe('the numbers as the page writes them', () => {
  it('rounds, separates thousands, signs differences and writes money in its currency', () => {
    expect([num(1666.1667), num(1666.1667, 1), num(null)]).toEqual(['1,666', '1,666.2', '–']);
    expect(pct(0.926)).toBe('92.6 %');
    expect([cash(8154.9, 'EUR'), cash(500000, 'EGP'), cash(-20, 'USD')]).toEqual(['€8,155', '500,000 EGP', '−$20']);
    expect([signed(427.6), signed(-3.21), signed(0)]).toEqual(['+427.6', '−3.2', '±0.0']);
  });
});

describe('the KPI cards and charts', () => {
  it('gives the five cards of the base case, with ranges and what is assumed', () => {
    const cards = simCards(results, stations);
    expect(cards.map((c) => [c.id, c.value])).toEqual([['output', '1,666'], ['oee', '92.6 %'], ['contribution', '€8,155'], ['breakdowns', '€181'], ['bottleneck', 'ST3']]);
    expect(cards[0]).toMatchObject({ range: '95 % range 1,658–1,674', note: 'Target 1,530 (assumed): 100 % of shifts reach it', tone: 'good' });
    expect(cards[1].note).toBe('Availability 98.9 % × performance 98.5 % × quality 95.0 %');
    expect(cards[2].note).toMatch(/€81,549 a week \(10 shifts\), rates assumed/);
    expect(cards[4]).toMatchObject({ range: 'limits the line 100 % of the time', note: 'Check wheels' });
  });

  it('walks the bottleneck\'s capacity down to the good output, each loss in turn', () => {
    const { capacity, rows } = lossSteps(results);
    expect(capacity).toBeCloseTo(1800.0, 0);
    expect(rows.map((r) => r.name)).toEqual(['Capacity', 'Breakdowns', 'Starved', 'Blocked', 'Speed', 'After the bottleneck', 'Good output']);
    // Each loss starts where the one before ended; the last ends at the good output.
    expect(rows[1].to).toBeCloseTo(capacity, 6);
    rows.slice(2, 6).forEach((r, i) => expect(r.to).toBeCloseTo(rows[i + 1].from, 6));
    expect(rows[5].from).toBeCloseTo(1666.1667, 3);
  });

  it('puts each shift on the strip, saying which reached the target', () => {
    const strip = shiftStrip(results);
    expect(strip.points.map((p) => [p.output, p.hit])).toEqual([[1654, true], [1651, true], [1525, false]]);
    expect(strip).toMatchObject({ hits: 2, target: 1530 });
    expect(strip.min).toBeLessThan(1525);
    expect(strip.max).toBeGreaterThan(1654);
  });

  it('lists the stations in line order and the breakdown causes longest first', () => {
    expect(stationRows(results, stations).map((r) => [r.code, r.bottleneck, r.utilisation])).toEqual([['ST1', false, 0.806], ['ST2', false, 0.667], ['ST3', true, 0.985]]);
    expect(downtimeRows(results, stations).map((r) => [r.code, r.cause, r.minutes])).toEqual([['ST2', 'Jammed insertion', 18.39], ['ST1', 'Bit change', 2.99]]);
  });
});

describe('a change against the base case', () => {
  it('says the paired gain with its range, the change in %, the money and the payback', () => {
    const [row] = investmentRows(results);
    expect(row).toMatchObject({ id: 'second-st3', verdict: 'better', gain: 427.6, payback: { shifts: 9.5 }, price: 20000 });
    expect(row.change).toBeCloseTo(25.66, 2);
    expect(row.text).toBe('+427.6 units a shift (+419.5 to +435.8), +25.7 %; +€2,095 contribution a shift.');
  });

  it('calls a gain whose range includes 0 no clear change', () => {
    const row = versus({ id: 'w', name: 'w', kind: 'custom', kpis, vsBase: { output: range(0.33, -1.2, 1.9) } }, results.scenarios[0], 'EUR');
    expect(row.verdict).toBe('same');
    expect(row.text).toMatch(/^No clear change: \+0\.3 units a shift, and the 95 % range \(−1\.2 to \+1\.9\) includes 0\./);
  });

  it('plays a scenario in the twin through ?simlog=', () => {
    const href = playHref('toy-car-line-sonnet', 'b1', 'what-if-1', 2);
    expect(href).toBe('/?scene=toy-car-line-sonnet&simlog=%2Fagent-api%2Fbuilds%2Fb1%2Fsim%2Flog%3Fscenario%3Dwhat-if-1%26seed%3D2');
    expect(new URLSearchParams(href.slice(2)).get('simlog')).toBe('/agent-api/builds/b1/sim/log?scenario=what-if-1&seed=2');
  });

  it('runs the overview again only when the settings changed since', () => {
    expect(overviewStale({ rev: 0, overview: null })).toBe(true);
    expect(overviewStale({ rev: 1, overview: { status: 'done', rev: 0 } })).toBe(true);
    expect(overviewStale({ rev: 1, overview: { status: 'done', rev: 1 } })).toBe(false);
    expect(overviewStale({ rev: 1, overview: { status: 'running', rev: 0 } })).toBe(false);
  });
});

describe('the Analyst', () => {
  const analyst = {
    status: 'reported', rounds: 1, unknown: [], playable: { 'second-st3': false },
    plan: { scenarios: [{ id: 'second-st3', name: 'Second ST3', kind: 'investment', set: { '/stations/2/resources/cell/capacity': 2 }, price: 20000 }] },
    report: { answer: 'a' },
  };

  it('lists the plan\'s scenarios with their changes', () => {
    expect(planScenarios(analyst)).toEqual([{ id: 'second-st3', name: 'Second ST3', kind: 'investment', price: 20000, playable: false, changes: ['/stations/2/resources/cell/capacity = 2'] }]);
    expect(analystNow({ status: 'running' })).toMatch(/running the plan/);
    expect(analystNow({ status: 'reported' })).toBeNull();
  });

  it('badges the number check, and marks the numbers it couldn\'t find', () => {
    expect(numberCheckBadge(analyst)).toEqual({ ok: true, text: 'Number check passed: every number is in the results' });
    expect(numberCheckBadge({ ...analyst, rounds: 2 }).text).toMatch(/after 1 rewrite\)$/);
    const failed = { ...analyst, rounds: 3, unknown: ['430', '2,100'] };
    expect(numberCheckBadge(failed)).toMatchObject({ ok: false, text: expect.stringMatching(/2 numbers are not in the results \(430, 2,100\)/) });
    expect(markUnknown('about 430 more, 2,100 a shift, 1,430 in all', failed.unknown)).toEqual([
      { text: 'about ', unknown: false }, { text: '430', unknown: true }, { text: ' more, ', unknown: false }, { text: '2,100', unknown: true }, { text: ' a shift, 1,430 in all', unknown: false },
    ]);
  });
});
