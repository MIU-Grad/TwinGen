import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROLES, RUNS_ON, PRESETS, EFFORTS, defaultCrew } from '../../agent/server/crew.mjs';
import {
  FLOW, GROUPS, answersMessage, buildProgress, builtStation, changeRow, clarifierThread, clock, criteriaOf, crewMembers,
  nodeOf, previousRevision, questionsOf, reachOf, roleChoices, roundProblems, sandboxProblem, specNumbers, timelineOf, topicCounts, withRole,
} from './model.js';

const json = (file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const prices = json('agent/config/prices.json');
const mockSets = { clarifier: [{ id: 'bearing-press', name: 'Bearing press' }], specWriter: [], builder: [{ id: 'bearing-press', name: 'Bearing press build' }] };
const payload = (crew = defaultCrew()) => ({ roles: ROLES, runsOn: RUNS_ON, efforts: EFFORTS, presets: PRESETS, crew, mockSets, prices });

/** A clarifier as the server's view gives it, from a saved conversation, `turns` replies in. */
function clarifierAt(turns) {
  const saved = json('agent/mock/clarifier/bearing-press.json');
  const log = saved.log.slice(0, turns).map((entry) => ({ user: entry.user, turn: entry.turn }));
  return { log, brief: log.at(-1)?.turn.brief ?? null, done: log.at(-1)?.turn.kind === 'done', questionsAsked: 2, topicTitles: { product: 'The product', space: 'Floor space' } };
}

describe('the crew', () => {
  it('puts every server role in a crew, with the builder leading the Scene crew', () => {
    const members = crewMembers(ROLES);
    expect(members.map((m) => m.group).every((g) => GROUPS.some((x) => x.id === g))).toBe(true);
    expect(members.filter((m) => m.group === 'scene')[0].id).toBe('builder');
    expect(members.find((m) => m.id === 'checks').llm).toBe(false);
    expect(members.find((m) => m.id === 'planner').llm).toBe(false);
    expect(members.find((m) => m.id === 'orchestrator').group).toBe('running');
  });

  it('offers only benchmarked models on the subscription, and saved runs on Mock', () => {
    const builder = ROLES.find((r) => r.id === 'builder');
    const live = roleChoices(builder, payload());
    expect(live.models.map((m) => m.value)).toEqual(Object.keys(builder.tested));
    expect(live.runsOn.find((r) => r.value === 'api').disabled).toBe(true);
    expect(live.price).toMatch(/^\$2 in/);
    const onMock = roleChoices(builder, payload(withRole(defaultCrew(), 'builder', { runsOn: 'mock' })));
    expect(onMock.modelLabel).toBe('Saved run');
    expect(onMock.modelValue).toBe('bearing-press');
  });

  it('flows from the clarifier to the review, with the fix looping back to the review', () => {
    expect(FLOW.map((s) => s.node)).toEqual(['clarify', 'spec', 'approve', 'build', 'checks', 'review', 'fix']);
    expect(FLOW.find((s) => s.node === 'fix').loopsTo).toBe('review');
  });

  it('names what keeps the sandbox from running', () => {
    expect(sandboxProblem({ docker: false })).toMatch(/Docker/);
    expect(sandboxProblem({ docker: true, image: true, token: false })).toBe('Not signed in');
    expect(sandboxProblem({ docker: true, image: true, token: true })).toBeNull();
  });
});

describe('the brief', () => {
  it('shows the conversation and the questions still open', () => {
    const c = clarifierAt(1);
    expect(clarifierThread(c).map((m) => m.from)).toEqual(['you', 'clarifier']);
    const questions = questionsOf(c);
    expect(questions.map((q) => q.id)).toEqual(['product', 'space']);
    expect(questions.every((q) => !q.answered && q.defaultLabel)).toBe(true);
  });

  it('marks a question answered once the brief settles its topic, and a taken default as such', () => {
    const questions = questionsOf(clarifierAt(3));
    expect(questions.find((q) => q.id === 'product')).toMatchObject({ answered: true, by: 'user' });
    expect(questions.find((q) => q.id === 'space')).toMatchObject({ answered: true, by: 'default' });
  });

  it('sends the answers of one turn as one message', () => {
    const questions = questionsOf(clarifierAt(1));
    const text = answersMessage(questions, { product: { text: '35 mm, 300 mm long' }, space: { byDefault: true } });
    expect(text).toBe(`- The product: 35 mm, 300 mm long\n- Floor space: your default is fine (${questions[1].defaultLabel}).`);
    expect(answersMessage(questions, { space: { byDefault: true } })).not.toMatch(/^- /);
  });

  it('counts the topics by where their value came from', () => {
    const counts = topicCounts(clarifierAt(1).brief);
    expect(counts.total).toBe(17);
    expect(counts.open).toBe(2);
    expect(counts.settled).toBe(15);
  });
});

describe('where the work has got', () => {
  it('opens Documents once the brief is confirmed and Build once the spec is approved', () => {
    expect(reachOf(null)).toBe(2);
    expect(reachOf({ clarifier: { done: false } })).toBe(2);
    expect(reachOf({ clarifier: { done: true }, spec: null })).toBe(3);
    expect(reachOf({ clarifier: { done: true }, spec: { current: { meta: { status: 'approved' } } } })).toBe(4);
  });

  it('knows the built station only once the build has finished', () => {
    expect(builtStation({ build: { status: 'running', station: 'x' } })).toBeNull();
    expect(builtStation({ build: { status: 'passed', station: 'x' } })).toBe('x');
  });

  it('follows the pipeline from the build to the review', () => {
    expect(nodeOf({ build: { status: 'running' }, review: null })).toBe('build');
    expect(nodeOf({ build: { status: 'passed' }, review: null })).toBe('checks');
    expect(nodeOf({ build: { status: 'passed' }, review: { status: 'running', rounds: [] } })).toBe('review');
    expect(nodeOf({ build: { status: 'passed' }, review: { status: 'accepted', rounds: [] } })).toBe('done');
  });
});

describe('the spec', () => {
  const spec = json('agent/mock/spec-writer/bearing-press.json').spec;

  it('gives the headline figures', () => {
    const n = specNumbers(spec);
    expect(n.perHour).toBe(180);
    expect(n.cycle).toBe(20);
    expect(n.equipment).toBe(spec.equipment.filter((e) => e.kind !== 'floor').length);
    expect(n.footprint).toBe('4.7 × 3.6');
  });

  it('finds the time per unit however the spec names it', () => {
    const labelling = json('agent/mock/spec-writer/labelling.json').spec;
    expect(specNumbers(labelling)).toMatchObject({ perHour: 300, cycle: 12 });
    expect(specNumbers({ acceptance: [{ check: { kind: 'unitInterval', target: 15 } }] })).toMatchObject({ perHour: 240, cycle: 15 });
  });

  it('lays the process out in order, branches outside the cycle', () => {
    const t = timelineOf(spec);
    expect(t.rows.length).toBe(spec.process.steps.length);
    expect(t.rows[0].start).toBe(0);
    expect(t.rows[1].start).toBe(t.rows[0].duration);
    const branched = timelineOf({ process: { steps: [{ name: 'a', duration: 2 }, { name: 'b', duration: 5, onlyFor: 'reject' }, { name: 'c', duration: 1 }] } });
    expect(branched.total).toBe(3);
    expect(branched.rows[1]).toMatchObject({ branch: true, start: null });
    expect(branched.rows[2].start).toBe(2);
  });

  it('reads the change lines the server describes', () => {
    expect(changeRow('Time per unit: 20 → 10')).toEqual({ op: 'replace', label: 'Time per unit', from: '20', value: '10' });
    expect(changeRow('Added: Camera = "on"')).toMatchObject({ op: 'add', label: 'Camera', value: '"on"' });
    expect(changeRow('Removed: Stack light (was 1)')).toMatchObject({ op: 'remove', label: 'Stack light', from: '1' });
  });

  it('undoes to the revision before the current one', () => {
    expect(previousRevision({ current: { meta: { revision: 3 } }, history: [{ revision: 1 }, { revision: 2 }, { revision: 3 }] })).toBe(2);
    expect(previousRevision({ current: { meta: { revision: 1 } }, history: [{ revision: 1 }] })).toBeNull();
  });
});

describe('the build and the review', () => {
  const saved = json('agent/mock/builder/bearing-press.json');

  it('lights the builder’s steps from its events', () => {
    expect(buildProgress([]).at).toBe(0);
    expect(buildProgress([{ kind: 'tool', text: 'Wrote BearingPress.js' }]).at).toBe(1);
    expect(buildProgress([{ kind: 'tool', text: 'Ran npm run verify -- x' }]).at).toBe(2);
    const whole = buildProgress(saved.events);
    expect(whole.finished).toBe(true);
    expect(whole.at).toBeGreaterThanOrEqual(2);
  });

  it('splits the criteria into code ones and the visual review’s', () => {
    const c = criteriaOf(saved.report);
    expect(c.code.length + c.reviewer.length).toBe(saved.report.criteria.length);
    expect(c.failed).toBe(0);
    expect(c.passed).toBe(c.code.length);
  });

  it('finds every problem of a review round with its screenshots', () => {
    const round = json('agent/mock/review/st2-loop.json').rounds[0];
    const problems = roundProblems(round);
    expect(problems.length).toBe(round.major + round.minor);
    expect(problems.some((p) => p.files.length > 0)).toBe(true);
  });

  it('writes seconds as minutes', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(125.4)).toBe('2:05');
  });
});
