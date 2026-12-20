import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkPlan, numberCheck, allowedNumbers } from './analyst.mjs';
import { planFor, reportFor } from './mock-analyst.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const params = JSON.parse(readFileSync(path.join(REPO, 'sim/models/toy-car-line-sonnet/params.json'), 'utf8'));
const overview = { bottleneck: params.stations[2].id };
const plan = (question, more = {}) => planFor(question, { params, overview, ...more });

describe('the Analyst on Mock, by plain rules (D52)', () => {
  it('plans each kind of question it knows, and the checklist passes every plan', () => {
    const cases = [
      ['Should we buy a second ST3 machine?', 'investment', [{ investment: 'second-st3' }]],
      ['What if ST2 were 20 % faster?', 'whatif', [expect.objectContaining({ id: 'faster-st2', set: expect.objectContaining({ '/stations/1/phases/work/typical': 6.08 }) })]],
      ['What if ST3 had a second machine?', 'whatif', [expect.objectContaining({ id: 'more-machines-st3', set: { '/stations/2/resources/cell/capacity': 2 } })]],
      ['What if repairs at ST2 took half as long?', 'whatif', [expect.objectContaining({ set: { '/stations/1/breakdowns/0/mttr': 15 } })]],
      ['What if ST3 scrapped 2 %?', 'whatif', [expect.objectContaining({ set: { '/stations/2/scrapRate': 0.02 } })]],
      ['Which station is the bottleneck?', 'bottleneck', []],
      ['What do breakdowns cost us a week?', 'breakdowns', []],
      ['Can we reach the target every shift?', 'capacity', []],
    ];
    cases.forEach(([question, type, scenarios]) => {
      const reply = plan(question);
      expect(reply.reply, question).toBe('plan');
      expect(reply.plan, question).toMatchObject({ type, scenarios });
      expect(checkPlan(reply.plan, params).problems, question).toEqual([]);
    });
    expect(plan('What do breakdowns cost us a week?').plan.horizon).toBe('week');
  });

  it('uses a saved scenario by its name, and asks back when it can\'t tell', () => {
    const saved = [{ name: 'Quick repairs', set: { '/stations/1/breakdowns/0/mttr': 10 } }];
    expect(plan('Run Quick repairs please', { saved }).plan.scenarios).toEqual([{ id: 'saved-scenario', name: 'Quick repairs', set: saved[0].set }]);
    expect(plan('hi')).toMatchObject({ reply: 'ask', message: expect.stringMatching(/What if ST2 were 20 % faster/) });
    expect(plan('what about ST2?').message).toMatch(/^What should change at ST2\?/);
  });

  it('writes the report from the results only: the number check finds every number', () => {
    const compact = {
      runs: 30, target: 1530, currency: 'EUR', ratesAssumed: true, targetAssumed: true, bottleneck: 'ST3',
      scenarios: [
        { id: 'base', name: 'Base case', kind: 'base', kpis: { output: { mean: 1666.2, low: 1658.3, high: 1674.1 }, oee: { mean: 0.926, low: 0.92, high: 0.93 }, contribution: { mean: 8154.9, low: 8100, high: 8200 }, hit: { mean: 1, low: 1, high: 1 } } },
        { id: 'faster-st2', name: 'ST2 work 7.6 s → 6.08 s', kind: 'custom', kpis: { output: { mean: 1666.4, low: 1658.5, high: 1674.3 }, oee: { mean: 0.926, low: 0.92, high: 0.93 }, contribution: { mean: 8156.2, low: 8101, high: 8201 }, hit: { mean: 1, low: 1, high: 1 } }, vsBase: { output: { mean: 0.267, low: 0.099, high: 0.435, changePercent: 0 }, contribution: { mean: 1.267, low: 0.5, high: 2 } } },
        { id: 'no-breakdowns', name: 'No breakdowns (reference)', kind: 'reference', kpis: { output: { mean: 1684.9, low: 1680, high: 1690 } } },
      ],
      stations: [{ code: 'ST3', utilisation: 0.985, bottleneckShare: 0.995, starvedShare: 0, blockedShare: 0, downMinutes: 4.8 }],
      breakdownCost: { unitsPerShift: { mean: 18.8, low: 12.3, high: 25.3 }, moneyPerShift: 181.22, moneyPerWeek: 1812.17 },
    };
    const report = reportFor({ type: 'whatif' }, compact);
    expect(report.answer).toMatch(/^Yes, but barely\. With a faster ST2, good output rises from 1,666\.2 to 1,666\.4/);
    const text = [report.answer, ...report.sections.map((s) => s.text), ...report.caveats].join('\n');
    expect(numberCheck(text, allowedNumbers(compact, params, [30])).unknown).toEqual([]);
    const breakdowns = reportFor({ type: 'breakdowns' }, { ...compact, scenarios: [compact.scenarios[0]] });
    expect(breakdowns.answer).toMatch(/18\.8 good units a shift.*EUR 1,812\.17 a week/);
  });
});
