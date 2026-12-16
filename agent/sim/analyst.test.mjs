// The Analyst (agent/sim/analyst.mjs): its checklist by code, the number check, and the two loops
// (a plan the checklist sends back, a report the number check sends back). The model calls are
// stood in for; the experiment runs for real on this computer (sim/.venv) where SimPy is there.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  KPIS, QUESTION_TYPES, allowedNumbers, analystPrompt, analystReport, analystTurn, checkPlan, checkScenario, compactResults,
  numberCheck, numbersIn, overviewOf, planInput, reportInput, scenariosOf,
} from './analyst.mjs';
import { REPO } from './params.mjs';
import { hasLocalPython, runExperiment } from './python.mjs';

const MODEL_DIR = path.join(REPO, 'sim/models/toy-car-line-sonnet');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const params = readJson(path.join(MODEL_DIR, 'params.json'));
const saved = readJson(path.join(REPO, 'agent/mock/sim/analyst-second-st3.json'));
/** A stand-in for the model: answers each call with the next of `replies` (objects are sent as JSON). */
const scripted = (replies) => {
  const seen = [];
  const call = async (text) => {
    seen.push(text);
    const reply = replies[Math.min(seen.length - 1, replies.length - 1)];
    return { output: typeof reply === 'string' ? reply : JSON.stringify(reply), costUsd: 0.01, ms: 5 };
  };
  return { call, seen };
};

describe('what the Analyst is told', () => {
  it('asks for JSON, a plan code can run, and no number of its own', () => {
    const prompt = analystPrompt();
    Object.keys(QUESTION_TYPES).forEach((type) => expect(prompt).toContain(`"${type}"`));
    Object.keys(KPIS).forEach((kpi) => expect(prompt).toContain(`"${kpi}"`));
    expect(prompt).toMatch(/never compute or guess a number/);
    expect(prompt).toMatch(/A check rejects any number/);
  });

  it('gets the line, the base case and the conversation', () => {
    const text = planInput({ params, overview: { output: { mean: 1666.2 } }, thread: [{ role: 'user', text: 'Should we buy a second ST3?' }] });
    expect(text).toContain('"code": "ST3"');
    expect(text).toContain('"id": "second-st3"');
    expect(text).toContain('<base_case>');
    expect(text).toContain('User: Should we buy a second ST3?');
  });
});

describe('the checklist, by code', () => {
  it('passes the saved plan, resolving the investment to its change and its price', () => {
    const { plan, checks, problems } = checkPlan(saved.plan.plan, params);
    expect(problems).toEqual([]);
    expect(checks.map((c) => c.id)).toEqual(['question', 'type', 'kpis', 'scenarios', 'runs', 'horizon', 'assumptions']);
    expect(plan.scenarios).toEqual([{ id: 'second-st3', name: 'Second ST3 Check wheels machine', kind: 'investment', set: { '/stations/2/resources/cell/capacity': 2 }, price: 20000 }]);
    expect(scenariosOf(plan)).toEqual([{ id: 'second-st3', name: 'Second ST3 Check wheels machine', kind: 'investment', set: { '/stations/2/resources/cell/capacity': 2 }, price: 20000 }]);
  });

  it('finds what is wrong: a pointer to nothing, a broken phase spread, an unknown KPI, too few runs, no assumptions', () => {
    const { problems, checks } = checkPlan({
      question: 'What if ST2 were faster?', type: 'whatif', kpis: ['output', 'happiness'], runs: 5, horizon: 'month', assumptions: [],
      scenarios: [
        { id: 'faster', name: 'Faster ST2', set: { '/stations/1/phases/work/typical': 6 } },
        { id: 'ghost', set: { '/stations/9/scrapRate': 0.1 } },
        { id: 'base', set: { '/stations/0/scrapRate': 0.1 } },
        { id: 'two', set: { '/stations/0/resources/drill/capacity': 1.5 } },
      ],
    }, params);
    const failed = Object.fromEntries(checks.filter((c) => !c.ok).map((c) => [c.id, c.detail]));
    expect(Object.keys(failed)).toEqual(['kpis', 'scenarios', 'runs', 'horizon', 'assumptions']);
    expect(failed.kpis).toMatch(/happiness/);
    expect(failed.scenarios).toMatch(/min 7.6 ≤ typical 6/);
    expect(failed.scenarios).toMatch(/names nothing in params.json/);
    expect(failed.scenarios).toMatch(/"base" is not a usable id/);
    expect(failed.scenarios).toMatch(/whole number of at least 1/);
    expect(failed.assumptions).toMatch(/placeholders/);
    expect(problems).toHaveLength(5);
  });

  it('checks one scenario on its own (the what-if form uses it)', () => {
    expect(checkScenario(params, { '/stations/1/breakdowns/0/mttr': 15 })).toBeNull();
    expect(checkScenario(params, { '/stations/1/phases/work/min': 6, '/stations/1/phases/work/typical': 6, '/stations/1/phases/work/max': 6.3 })).toBeNull();
    expect(checkScenario(params, { '/stations/0/scrapRate': 1.2 })).toMatch(/between 0 and 1/);
    expect(checkScenario(params, { 'stations/0/scrapRate': 0.1 })).toMatch(/not a JSON pointer/);
  });

  it('wants a scenario for an investment or a what-if, not for a bottleneck question', () => {
    const base = { question: 'q', kpis: ['output'], runs: 30, horizon: 'shift', assumptions: ['rates assumed'], scenarios: [] };
    expect(checkPlan({ ...base, type: 'investment' }, params).problems[0]).toMatch(/needs at least one scenario/);
    expect(checkPlan({ ...base, type: 'bottleneck' }, params).problems).toEqual([]);
  });
});

describe('the number check', () => {
  it('reads the numbers a text writes, not the ones in names', () => {
    expect(numbersIn('ST3 makes 1,666 cars (92.6 %), €20,000 pays back in 9.5 shifts; D47').map((n) => [n.text, n.value, n.decimals]))
      .toEqual([['1,666', 1666, 0], ['92.6', 92.6, 1], ['20,000', 20000, 0], ['9.5', 9.5, 1]]);
  });

  it('accepts a number as rounded, and flags one that is not in the results', () => {
    const allowed = [1666.1667, 92.6, 25.7];
    expect(numberCheck('1,666 cars at 92.6 % OEE, 26 % more', allowed)).toEqual({ ok: true, unknown: [] });
    expect(numberCheck('about 1,700 cars, or 430 more', allowed)).toEqual({ ok: false, unknown: ['1,700', '430'] });
  });

  it('allows the line\'s own numbers: rates, cycles, MTBF and MTTR, capacities, 95 %, 0 to 10', () => {
    const allowed = allowedNumbers({}, params);
    ['20000', '5', '1530', '15', '500', '30', '95', '8'].forEach((n) => expect(numberCheck(n, allowed).ok).toBe(true));
    expect(numberCheck('1234', allowed).ok).toBe(false);
  });
});

describe('a chat turn', () => {
  it('returns a question back as it is', async () => {
    const { call } = scripted([{ reply: 'ask', message: 'Which station do you mean?' }]);
    const turn = await analystTurn({ call, params, thread: [{ role: 'user', text: 'Make it faster' }] });
    expect(turn).toMatchObject({ reply: 'ask', message: 'Which station do you mean?', plan: null, problems: [] });
    expect(turn.calls).toHaveLength(1);
  });

  it('sends a plan the checklist rejects back with its problems, at most twice', async () => {
    const bad = { reply: 'plan', message: 'm', plan: { ...saved.plan.plan, scenarios: [{ investment: 'third-st3' }] } };
    const { call, seen } = scripted([bad, saved.plan]);
    const turn = await analystTurn({ call, params, thread: [{ role: 'user', text: saved.suggestion }] });
    expect(turn.reply).toBe('plan');
    expect(turn.problems).toEqual([]);
    expect(turn.calls.map((c) => c.purpose)).toEqual(['plan', 'repair the plan']);
    expect(seen[1]).toMatch(/<checklist_problems>[\s\S]*no investment "third-st3" \(there are: second-st3\)/);

    const stubborn = scripted([bad]);
    const last = await analystTurn({ call: stubborn.call, params, thread: [{ role: 'user', text: 'q' }] });
    expect(last.calls).toHaveLength(3);
    expect(last.problems[0]).toMatch(/third-st3/);
  });

  it('gives up on an answer that is never JSON', async () => {
    const { call } = scripted(['I think you should buy it.']);
    const turn = await analystTurn({ call, params, thread: [{ role: 'user', text: 'q' }] });
    expect(turn.reply).toBe('error');
    expect(turn.calls).toHaveLength(3);
  });
});

describe.skipIf(!hasLocalPython())('the report, on a real experiment', () => {
  const plan = checkPlan(saved.plan.plan, params).plan;
  const experiment = runExperiment({ modelPath: path.join(MODEL_DIR, 'model.py'), params, scenarios: scenariosOf(plan), runs: plan.runs, mode: 'local' });

  it('gives the report the chosen KPIs with their ranges, the paired gain and the payback', async () => {
    const { results, error } = await experiment;
    expect(error).toBeUndefined();
    const compact = compactResults(results, plan, params);
    expect(compact).toMatchObject({ runs: 30, bottleneck: 'ST3', currency: 'EUR', ratesAssumed: true, target: 1530 });
    const [base, second] = compact.scenarios;
    expect(base.kpis.output).toEqual({ mean: 1666.2, low: 1658.3, high: 1674.1 });
    expect(second.vsBase.output).toMatchObject({ mean: 427.6, changePercent: 25.7 });
    expect(second.payback).toEqual({ shifts: 9.5, weeks: 1 });
    expect(compact.week.output.mean).toBe(16661.7);
    expect(overviewOf(results)).toMatchObject({ runs: 30, bottleneck: 'toy-car-line-check' });
    expect(reportInput({ plan, compact })).toContain('"changePercent": 25.7');
  }, 60_000);

  it('passes the saved report first time: every number is in the results', async () => {
    const { results } = await experiment;
    const { call } = scripted([saved.report]);
    const written = await analystReport({ call, plan, results, params, thread: [{ role: 'user', text: saved.suggestion }] });
    expect(written).toMatchObject({ unknown: [], rounds: 1 });
    expect(written.report.answer).toMatch(/^Yes, if the money rates hold/);
  }, 60_000);

  it('sends back a report with invented numbers, and says what is left after two rewrites', async () => {
    const { results } = await experiment;
    const invented = { ...saved.report, answer: 'Yes: about 430 more cars, roughly 2,100 a shift.' };
    const once = scripted([invented, saved.report]);
    const fixed = await analystReport({ call: once.call, plan, results, params });
    expect(fixed).toMatchObject({ unknown: [], rounds: 2 });
    expect(once.seen[1]).toMatch(/<rejected>[\s\S]*"430"[\s\S]*"2,100"/);
    const never = scripted([invented]);
    const left = await analystReport({ call: never.call, plan, results, params });
    expect(left).toMatchObject({ unknown: ['430', '2,100'], rounds: 3 });
  }, 60_000);
});
