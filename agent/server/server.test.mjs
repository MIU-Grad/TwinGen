// The agent server's plain-code parts: the crew rules (D17), the record readers, the transcript
// reader, the mock replays (D18) through the real clarifier and spec checks, and the stages.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { stationBrief } from '../clarifier/brief.mjs';
import { Conversation } from '../clarifier/conversation.mjs';
import { existingStations } from '../spec-writer/prompt.mjs';
import st2Loop from '../mock/review/st2-loop.json';
import pizzaClarifier from '../mock/clarifier/pizza-topping.json';
import { applyPreset, defaultCrew, MODEL_ROLES, PRESETS, presetOf, ROLES, validateCrew } from './crew.mjs';
import { MockSpecWriter, mockAnalystCall, mockClarifierEngine, mockLineCalls, mockSets, mockSimCalls } from './mock.mjs';
import { MAX_WHAT_IFS, Simulation, applySettings, checkSettings, playable, settleSimulation, simulationRefusal, simulationView, whatIfOptions, whatIfSet } from './simulation.mjs';
import { LineBuild, lineSteps, reviewSettings, simSettings } from './line-build.mjs';
import { hasLocalPython } from '../sim/python.mjs';
import { LineSpecWriter } from '../spec-writer/line-writer.mjs';
import toyCarClarifier from '../mock/clarifier/toy-car-line.json';
import toyCarSpecs from '../mock/spec-writer/toy-car-line.json';
import { Pipeline, stageOf, summary, view } from './pipeline.mjs';
import { readLoop, readLoopLine, readSummary, stampOf } from './records.mjs';
import { spentByRole } from './spent.mjs';
import { newBuild } from './store.mjs';
import { REPO as REPO_ROOT } from './sandbox.mjs';
import { describeTool, readLine } from './transcript.mjs';

describe('the crew (D17)', () => {
  it('starts on the balanced preset: Sonnet everywhere, Opus for the visual reviewer', () => {
    const crew = defaultCrew();
    expect(presetOf(crew)).toBe('balanced');
    expect(crew.roles.reviewer.model).toBe('opus');
    for (const role of MODEL_ROLES.filter((item) => item.id !== 'reviewer')) expect(crew.roles[role.id].model).toBe('sonnet');
  });

  it('offers only models the benchmark has run in that role', () => {
    const { crew, problems } = validateCrew({ roles: { specWriter: { model: 'haiku' }, clarifier: { model: 'opus' } } });
    expect(problems).toEqual([expect.stringContaining('Spec writer')]);
    expect(crew.roles.specWriter.model).toBe('sonnet');
    expect(crew.roles.clarifier.model).toBe('opus');
  });

  it('refuses runners that are not there yet, unknown efforts and saved runs that do not exist', () => {
    const { problems } = validateCrew({ roles: { builder: { runsOn: 'api', effort: 'extreme', mock: 'nope' } } }, { mockSets: mockSets() });
    expect(problems).toHaveLength(3);
  });

  it('keeps a mock choice that names a saved run', () => {
    const { crew, problems } = validateCrew({ roles: { clarifier: { runsOn: 'mock', mock: 'pizza-topping' } } }, { mockSets: mockSets() });
    expect(problems).toEqual([]);
    expect(crew.roles.clarifier).toMatchObject({ runsOn: 'mock', mock: 'pizza-topping' });
  });

  it("gives each of the Clarifier's saved runs its opening description, for the Brief step on Mock", () => {
    const sets = mockSets().clarifier;
    expect(sets.map((set) => set.id)).toEqual(['pizza-topping', 'car-paint-line', 'toy-car-line']);
    expect(sets.find((set) => set.id === 'toy-car-line').opening).toMatch(/^I want a small line for wooden toy cars, with three stations/);
    expect(sets.find((set) => set.id === 'pizza-topping').opening).toMatch(/pizza topping station/);
    expect(sets.find((set) => set.id === 'car-paint-line').opening).toMatch(/paint/i);
  });

  it('turns custom as soon as a row differs from every preset, and back with a preset', () => {
    const custom = validateCrew({ roles: { fixer: { effort: 'high' } } }).crew;
    expect(presetOf(custom)).toBe('custom');
    for (const preset of PRESETS) expect(presetOf(applyPreset(custom, preset.id))).toBe(preset.id);
  });

  it('keeps where each role runs when a preset changes the models', () => {
    const mocked = validateCrew({ roles: { builder: { runsOn: 'mock' } } }).crew;
    expect(applyPreset(mocked, 'quality').roles.builder).toMatchObject({ runsOn: 'mock', model: 'opus' });
  });

  it('lists every agent of the plan, built or not', () => {
    expect(ROLES.map((role) => role.id)).toEqual(expect.arrayContaining(['clarifier', 'specWriter', 'planner', 'builder', 'fixer', 'partEditor', 'reviewer', 'checks']));
  });

  it('has the simulation crew: the Sim modeller, fixer and Analyst (provisional, on Sonnet), the Sim validator (code)', () => {
    const sim = ROLES.filter((role) => role.group === 'simulation');
    expect(sim.map((role) => role.id)).toEqual(['simModeller', 'simValidator', 'simFixer', 'analyst']);
    expect(sim.find((role) => role.id === 'simValidator')).toMatchObject({ built: true, local: true });
    for (const id of ['simModeller', 'simFixer', 'analyst']) {
      expect(sim.find((role) => role.id === id)).toMatchObject({ provisional: true, default: 'sonnet', tested: { sonnet: { result: expect.stringMatching(/not benchmarked yet/) } } });
      for (const preset of PRESETS) expect(preset.models[id]).toBe('sonnet');
    }
    expect(mockSets().simModeller.map((set) => set.id)).toEqual(['toy-car-reference', 'toy-car-one-fix']);
    expect(validateCrew({ roles: { simFixer: { runsOn: 'mock', mock: 'toy-car-one-fix' } } }, { mockSets: mockSets() }).problems).toEqual([]);
    expect(mockSets().analyst.map((set) => set.id)).toEqual(['toy-car-second-st3']);
    expect(validateCrew({ roles: { analyst: { runsOn: 'mock', mock: 'toy-car-second-st3' } } }, { mockSets: mockSets() }).problems).toEqual([]);
  });

  it('puts the simulation crew on Mock when a whole crew saved before it was all on Mock', () => {
    const older = Object.fromEntries(MODEL_ROLES.filter((role) => !['simModeller', 'simFixer', 'analyst'].includes(role.id)).map((role) => [role.id, { runsOn: 'mock' }]));
    const { crew } = validateCrew({ roles: older });
    expect(crew.roles.simModeller.runsOn).toBe('mock');
    expect(crew.roles.simFixer.runsOn).toBe('mock');
    expect(crew.roles.analyst.runsOn).toBe('mock');
    // Not when only some roles are on Mock, or the crew names the simulation crew itself.
    expect(validateCrew({ roles: { ...older, builder: { runsOn: 'subscription' } } }).crew.roles.simModeller.runsOn).toBe('subscription');
    expect(validateCrew({ roles: { ...older, simModeller: { runsOn: 'subscription' }, simFixer: { runsOn: 'subscription' } } }).crew.roles.simModeller.runsOn).toBe('subscription');
  });
});

describe('the record readers', () => {
  it('reads a pilot summary', () => {
    const text = 'model: claude-sonnet-5-5\nexit status: 0\nminutes: 38 (model time 5 min)\ncost at API prices (USD): 1.0408654\nresult: success\ntool calls: Read 8, Bash 13\n';
    expect(readSummary(text)).toEqual({ model: 'claude-sonnet-5-5', exitStatus: 0, minutes: 38, modelMinutes: 5, costUsd: 1.0408654, result: 'success', toolCalls: 'Read 8, Bash 13' });
    expect(readSummary('')).toMatchObject({ model: null, costUsd: null });
  });

  it('reads every line of a review loop', () => {
    const events = readLoop(st2Loop.lines.join('\n'));
    expect(events.map((event) => event.kind)).toEqual(['start', 'review', 'fix', 'review', 'fix', 'review', 'end', 'finished']);
    expect(events[1]).toMatchObject({ round: 0, accepted: false, codeChecks: true, failed: [], unsure: ['AC-uprights', 'AC-finished'], major: 4, minor: 3 });
    expect(events[2]).toMatchObject({ kind: 'fix', round: 1, minutes: 5, modelMinutes: 1 });
    expect(events[3].failed).toEqual(['AC-look-gantry']);
    expect(events[6]).toEqual({ kind: 'end', accepted: true, fixRounds: 2 });
    expect(readLoopLine('loop: 2 fix rounds done, problems left')).toEqual({ kind: 'end', accepted: false, fixRounds: 2 });
    expect(readLoopLine('something else')).toBeNull();
  });

  it('reads a run folder time stamp', () => {
    expect(stampOf('st2-loop-sonnet-20261210-1700')).toBe('2026-12-10T17:00:00');
    expect(stampOf('no-stamp')).toBeNull();
  });
});

describe('the transcript reader', () => {
  it('turns tool calls into plain words', () => {
    expect(describeTool('Read', { file_path: '/work/src/station/kit/HANDBOOK.md' })).toBe('Read station/kit/HANDBOOK.md');
    expect(describeTool('Write', { file_path: '/work/src/station/generated/x-sonnet/Station.js' })).toBe('Wrote Station.js');
    expect(describeTool('Bash', { command: 'cd /work && npm run verify -- x' })).toBe('Ran npm run verify -- x');
  });

  it('reads tool, text and result events and skips the rest', () => {
    const tool = JSON.stringify({ type: 'assistant', timestamp: 't', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/work/spec.json' } }] } });
    const said = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Now the arm.' }] } });
    const result = JSON.stringify({ type: 'result', subtype: 'success', total_cost_usd: 1.04 });
    expect(readLine(tool)).toEqual({ at: 't', kind: 'tool', tool: 'Read', text: 'Read spec.json' });
    expect(readLine(said)).toMatchObject({ kind: 'say', text: 'Now the arm.' });
    expect(readLine(result)).toMatchObject({ kind: 'result', costUsd: 1.04 });
    expect(readLine('{"type":"user"}')).toBeNull();
    expect(readLine('not json')).toBeNull();
  });
});

describe('mock mode (D18)', () => {
  it('replays a saved conversation through the real clarifier checks', async () => {
    const conversation = new Conversation({ engine: mockClarifierEngine({ setId: 'pizza-topping', delayMs: 0 }) });
    for (const entry of pizzaClarifier.log) await conversation.send(entry.user);
    expect(conversation.done).toBe(true);
    expect(conversation.brief.station).toBe('Pizza topping station');
    // A station of its own is a line of one (D40); the team wrote this conversation (D52).
    expect(conversation.brief.stations).toEqual([{ id: 'st1', code: 'PZ1', name: 'Pizza topping station' }]);
    expect(conversation.log.every((entry) => entry.costUsd === 0)).toBe(true);
  });

  it('replays the saved spec through the real spec checks, and declines a change it has no recording of', async () => {
    const conversation = new Conversation({ engine: mockClarifierEngine({ setId: 'pizza-topping', delayMs: 0 }) });
    for (const entry of pizzaClarifier.log) await conversation.send(entry.user);
    const writer = new MockSpecWriter({ setId: 'pizza-topping', delayMs: 0, brief: stationBrief(conversation.brief, 'st1'), stations: existingStations() });
    const written = await writer.write();
    expect(written.problems).toEqual([]);
    expect(writer.spec.meta.name).toBe('PZ1 Topping');
    // The recording asked for no change: a change on Mock is declined.
    expect((await writer.propose('Make it faster')).kind).toBe('noChange');
    expect((await writer.propose('another')).message).toMatch(/no more recorded changes/);
  });
});

describe('a build record', () => {
  it('moves through its stages', () => {
    const build = newBuild('Test station');
    expect(stageOf(build)).toBe('describe');
    build.clarifier.done = true;
    expect(stageOf(build)).toBe('spec');
    build.spec = { current: { meta: { status: 'approved' } } };
    expect(stageOf(build)).toBe('build');
    build.build = { status: 'running' };
    expect(stageOf(build)).toBe('build');
    build.build.status = 'passed';
    expect(stageOf(build)).toBe('review');
    build.review = { status: 'accepted' };
    expect(stageOf(build)).toBe('done');
  });

  it('gives the page a view and the list a summary without failing on a new build', () => {
    const build = newBuild('Test station');
    expect(view(build)).toMatchObject({ title: 'Test station', stage: 'describe', costUsd: 0, spec: null });
    expect(summary(build)).toMatchObject({ turns: 0, lastReply: null, runsOn: [] });
  });
});

it('adds the spent column up from its rows, in whole cents', () => {
  const spent = spentByRole([]);
  const cents = (value) => Math.round(value * 100);
  for (const role of Object.values(spent.roles)) {
    expect(cents(role.totalUsd)).toBe(role.runs.reduce((sum, run) => sum + cents(run.costUsd), 0));
  }
  expect(cents(spent.totalUsd)).toBe(Object.values(spent.roles).reduce((sum, role) => sum + cents(role.totalUsd), 0));
});

// D40: the clarifier's brief covers a line. A line of one goes to the station spec writer; a line of
// several to the line spec writer (step 1.3, D43): a line spec plus one station spec per station.
describe('the brief the spec writer gets', () => {
  const pipeline = new Pipeline({ store: null, hub: null, pool: null, crew: null });
  const station = (id, code) => ({ id, code, name: id });
  const buildWith = (brief, spec = null) => ({ clarifier: { state: { brief } }, spec });
  const pizza = { station: 'Pizza line', stations: [station('dough-press', 'ST1'), station('oven', 'ST2')], topics: [], conflicts: [], notes: [] };

  it('is the one station of a line of one, as a 17-topic station brief', () => {
    const brief = { station: 'Press', stations: [station('press', 'ST1')], topics: [{ id: 'cycleTime', station: 'press', source: 'user', value: '20 s' }], conflicts: [], notes: [] };
    expect(pipeline.isLine(buildWith(brief))).toBe(false);
    const given = pipeline.specBrief(buildWith(brief));
    expect(given.station).toBe('ST1 press');
    expect(given.topics).toHaveLength(17);
    expect(given.topics.find((topic) => topic.id === 'cycleTime').value).toBe('20 s');
  });

  it('sends a line of several stations to the line spec writer, never writing only the first', () => {
    expect(pipeline.isLine(buildWith(pizza))).toBe(true);
    expect(() => pipeline.specBrief(buildWith(pizza))).toThrow(/line of 2 stations; the line spec writer writes it/);
  });

  it('writes a line on Mock from the saved line run, through the real checks (step 1.4)', async () => {
    const brief = toyCarClarifier.log.at(-1).turn.brief;
    const mock = mockLineCalls({ setId: 'toy-car-line', delayMs: 0 });
    expect(mock.setId).toBe('toy-car-line');
    const writer = new LineSpecWriter({ call: mock.call, callLine: mock.callLine, brief, stations: [] });
    await writer.write();
    expect(writer.documents().map((doc) => doc.code)).toEqual(['Line', 'ST1', 'ST2', 'ST3']);
    expect(writer.problems).toEqual([]);
    expect(writer.approvable).toBe(true);
    // A change is declined: the saved run has none.
    expect((await writer.propose('Make the belt faster.')).kind).toBe('noChange');
  });

  it('shows a line as its documents, approvable only when every station is written', () => {
    const build = newBuild('Pizza line');
    build.clarifier.state = { brief: pizza };
    const line = { meta: { id: 'pizza', name: 'Pizza line', status: 'draft', revision: 1 }, stations: [{ id: 'pizza-dough' }, { id: 'pizza-oven' }], assumptions: [{ id: 'a', text: 'Belt at 0.9 m.', refs: ['/meta/name'] }] };
    const stationSpec = (id, code) => ({ meta: { id, code, name: code, status: 'draft', revision: 1 }, assumptions: [] });
    build.spec = { kind: 'line', runsOn: 'sandbox', current: line, lineProblems: [], lineWarnings: [], stations: [{ id: 'pizza-dough', code: 'ST1', current: stationSpec('pizza-dough', 'ST1'), problems: [], warnings: [] }], problems: [], warnings: [], history: [], proposal: null, thread: [], costUsd: 0 };
    const shown = view(build).spec;
    expect(shown.kind).toBe('line');
    expect(shown.documents.map((doc) => doc.code)).toEqual(['Line', 'ST1']);
    expect(shown.documents[0].assumptions[0].refLabels).toEqual(['Station › Name']);
    expect(shown.approvable).toBe(false);
    build.spec.stations.push({ id: 'pizza-oven', code: 'ST2', current: stationSpec('pizza-oven', 'ST2'), problems: [], warnings: [] });
    expect(view(build).spec.approvable).toBe(true);
  });
});

// Step 1.4: a line is built station after station (line-build.mjs): the product, each station, the line.
describe('a line build', () => {
  const approvedLine = () => {
    const line = structuredClone(toyCarSpecs.line);
    line.meta.status = 'approved';
    return {
      kind: 'line',
      current: line,
      stations: toyCarSpecs.stations.map((station) => ({ id: station.id, code: station.code, current: { ...station.spec, meta: { ...station.spec.meta, status: 'approved' } } })),
    };
  };

  it('plans the product, each station in line order with its folder and id, then the line', () => {
    const steps = lineSteps(approvedLine(), 'toy-car-line-sonnet');
    expect(steps.map((step) => step.code)).toEqual(['Product', 'ST1', 'ST2', 'ST3', 'Line']);
    expect(steps[2]).toMatchObject({ key: 'toy-car-line-axle', name: 'Insert axles', folder: 'st2', id: 'toy-car-line-sonnet-st2', status: 'waiting' });
    expect(steps[0].name).toBe('Wooden toy car');
  });

  it('replays on Mock the saved live toy-car build: each step its own transcript and real result, the real line', async () => {
    const build = newBuild('Wooden toy car line');
    build.spec = approvedLine();
    build.build = LineBuild.start(build, { runsOn: 'mock', model: 'sonnet', effort: null, mock: 'toy-car-line' });
    const seen = [];
    const ledger = [];
    const pipeline = {
      progress: (_, text) => seen.push(text),
      publish: () => {},
      pushEvent: (_, record, event) => record.events.push(event),
      ledger: (_, entry) => ledger.push(entry),
    };
    await new LineBuild(pipeline, build, { pace: 0 }).replay();
    const record = build.build;
    expect(record.status).toBe('passed');
    expect(record.steps.map((step) => step.status)).toEqual(['passed', 'passed', 'passed', 'passed', 'passed']);
    expect(seen[0]).toBe('Building the product (1 of 5).');
    expect(seen[2]).toBe('Building ST2 Insert axles (3 of 5).');
    expect(record.steps[0].result.report.stages).toEqual(['body', 'drilled', 'axled', 'checked']);
    // ST1 is the real drill station: its own notes, criteria and screenshots, and what it cost live.
    expect(record.steps[1].result).toMatchObject({ replayOf: 'toy-car-line', report: { passed: true } });
    expect(record.steps[1].result.notes).toMatch(/drill/i);
    expect(record.steps[1].result.shots[0].file).toMatch(/^agent\/mock\/builder\/toy-car-line\/st1\//);
    expect(record.steps[1].result.recordedCostUsd).toBeGreaterThan(0);
    expect(record.steps[1].events.length).toBeGreaterThan(0);
    const line = record.steps.at(-1).result;
    expect(line.replayOf).toBe('toy-car-line');
    // The real line check: 20 cars, 2 of them rejected by ST3 (D44).
    expect(line.report.line).toMatchObject({ finished: true, completed: 18, rejected: 2, runSize: 20 });
    expect(line.data.belts).toHaveLength(2);
    expect(record.station).toBe('toy-car-line-sonnet');
    // The saved build has no saved review yet: its reviews are skipped, and say why.
    expect(record.steps.slice(1).map((step) => step.review?.status)).toEqual(['skipped', 'skipped', 'skipped', 'skipped']);
    expect(ledger).toEqual([expect.objectContaining({ role: 'builder', runsOn: 'mock', costUsd: 0 })]);
    expect(stageOf({ ...build, clarifier: { done: true }, spec: { ...build.spec, current: { meta: { status: 'approved' } } } })).toBe('done');
  });

  it('ends a Mock line build with the saved line chosen in Crew', async () => {
    const build = newBuild('Wooden toy car line');
    build.spec = approvedLine();
    build.build = LineBuild.start(build, { runsOn: 'mock', model: 'sonnet', effort: null, mock: 'toy-car-line' });
    expect(build.build.station).toBe('toy-car-line-sonnet');
    const pipeline = { progress() {}, publish() {}, pushEvent() {}, ledger() {} };
    await new LineBuild(pipeline, build, { pace: 0 }).replay();
    expect(build.build.steps.at(-1).result).toMatchObject({ replayOf: 'toy-car-line', report: { passed: true, line: { completed: 18, rejected: 2, runSize: 20 } } });
  });

  it('replays the car paint line (D52): ST3 and the line check, fixed after the run, pass on the real line', async () => {
    const saved = (await import('../mock/spec-writer/car-paint-line.json')).default;
    const build = newBuild('Car paint shop line');
    build.spec = {
      kind: 'line',
      current: { ...saved.line, meta: { ...saved.line.meta, status: 'approved' } },
      stations: saved.stations.map((station) => ({ id: station.id, code: station.code, current: { ...station.spec, meta: { ...station.spec.meta, status: 'approved' } } })),
    };
    build.build = LineBuild.start(build, { runsOn: 'mock', model: 'sonnet', effort: null, mock: 'car-paint-line' });
    expect(build.build.station).toBe('car-paint-line-sonnet-3');
    await new LineBuild({ progress() {}, publish() {}, pushEvent() {}, ledger() {} }, build, { pace: 0 }).replay();
    expect(build.build.steps.map((step) => step.status)).toEqual(['passed', 'passed', 'passed', 'passed', 'passed']);
    expect(build.build.steps[3].result.fixedAfter).toMatch(/cc8be57/);
    expect(build.build.status).toBe('passed');
  }, 120_000);

  it('stops where the user stopped it, and marks the rest', async () => {
    const build = newBuild('Wooden toy car line');
    build.spec = approvedLine();
    build.build = LineBuild.start(build, { runsOn: 'mock', model: 'sonnet', effort: null, mock: 'toy-car-line' });
    const pipeline = {
      progress: () => {},
      publish: () => {},
      pushEvent: (_, record) => { if (record.now === 2) record.status = 'stopped'; },
      ledger: () => {},
    };
    await new LineBuild(pipeline, build, { pace: 0 }).replay();
    expect(build.build.status).toBe('stopped');
    expect(build.build.steps.map((step) => step.status)).toEqual(['passed', 'passed', 'stopped', 'skipped', 'skipped']);
  });

  describe('the simulation of a line (simulation crew, batch 5)', () => {
    const onMock = (mock) => ({ runsOn: 'mock', model: 'sonnet', effort: null, mock });
    const live = { runsOn: 'subscription', model: 'sonnet', effort: null, mock: null };
    const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
    /** The pipeline of a replay, with the real script runner (npm run sim -- --record-3d runs for real). */
    const simPipeline = (folder, seen = [], ledger = []) => ({
      progress: (_, text) => seen.push(text),
      publish: () => {},
      pushEvent: (_, record, event) => record.events.push(event),
      ledger: (_, entry) => ledger.push(entry),
      preparing: () => () => {},
      store: { folder: () => folder },
      spawnScript: (build, _, args, env) => new Promise((resolve) => {
        const child = spawn('bash', args, { cwd: REPO_ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
        const take = (chunk) => build.build.lines.push(...String(chunk).split('\n').filter(Boolean));
        child.stdout.on('data', take);
        child.stderr.on('data', take);
        child.on('close', resolve);
      }),
    });

    it('runs on the Sim modeller and fixer: both on Mock, or both on a model', () => {
      expect(simSettings(onMock('toy-car-one-fix'), onMock('toy-car-one-fix'))).toMatchObject({ on: true, runsOn: 'mock', mock: 'toy-car-one-fix' });
      expect(simSettings(live, live)).toMatchObject({ on: true, runsOn: 'subscription', modeller: 'sonnet', fixer: 'sonnet', mock: null });
      expect(simSettings(live, onMock(null))).toMatchObject({ on: false, why: expect.stringMatching(/both be on Mock, or both on a model/) });
      expect(simSettings(null, null)).toMatchObject({ on: false, why: expect.stringMatching(/no Sim modeller/) });
    });

    it('replays a saved set\'s answers, built from the repo\'s model files', async () => {
      const calls = mockSimCalls({ setId: 'toy-car-one-fix', line: 'toy-car-line-sonnet', pace: 0 });
      const first = await calls.write();
      expect(first.output).toMatch(/^```python\n"""Planted defect/);
      expect(first.output).toMatch(/Notes:\n- ST3 is a station of its own/);
      expect((await calls.fix()).output).toContain(readFileSync(path.join(REPO_ROOT, 'sim/models/toy-car-line-sonnet/model.py'), 'utf8'));
      expect((await calls.fix()).output).toMatch(/no more fixes/);
    });

    it('is skipped, saying why, when no simulation crew is chosen or the line didn\'t pass', async () => {
      const build = newBuild('Wooden toy car line');
      build.spec = approvedLine();
      build.build = LineBuild.start(build, { runsOn: 'mock', model: 'sonnet', effort: null, mock: 'toy-car-line' });
      expect(build.build.sim).toMatchObject({ status: 'waiting', on: false });
      await new LineBuild(simPipeline(os.tmpdir()), build, { pace: 0 }).replay();
      expect(build.build.sim).toMatchObject({ status: 'skipped', why: expect.stringMatching(/No Sim modeller/) });
      build.build.steps.at(-1).status = 'failed';
      expect(LineBuild.simRefusal(build, simSettings(live, live))).toMatch(/hasn't passed its check/);
    });

    describe.skipIf(!hasLocalPython())('on Mock, with the Sim validator for real', () => {
      it('models the replayed toy car line after its steps: the validator finds the break problem, the fixer mends it', async () => {
        const folder = mkdtempSync(path.join(os.tmpdir(), 'sim-build-'));
        const generated = path.join(REPO_ROOT, 'src/station/generated/toy-car-line-sonnet/sim');
        const before = existsSync(generated);
        try {
          const build = newBuild('Wooden toy car line');
          build.spec = approvedLine();
          build.build = LineBuild.start(build, { runsOn: 'mock', model: 'sonnet', effort: null, mock: 'toy-car-line' }, { simModeller: onMock('toy-car-one-fix'), simFixer: onMock('toy-car-one-fix') });
          const seen = [];
          const ledger = [];
          await new LineBuild(simPipeline(folder, seen, ledger), build, { pace: 0 }).replay();
          const { sim } = build.build;
          expect(build.build.status).toBe('passed');
          expect(sim).toMatchObject({ status: 'accepted', runsOn: 'mock', mock: 'toy-car-one-fix', tries: 1, saved: null });
          expect(sim.twin).toMatchObject({ recorded: true, exited: 20 });
          expect(sim.params.stations.map((station) => station.idealCycle)).toEqual([12, 10, 15]);
          expect(sim.params.target.perShift).toBe(1530);
          expect(sim.rounds.map((round) => [round.role, round.ok])).toEqual([['simModeller', false], ['simFixer', true]]);
          expect(sim.rounds[0].problems.map((item) => item.check)).toContain('shift');
          expect(sim.validation.runs.shift.exited).toBeGreaterThan(1500);
          expect(sim.validation.conformance.every((row) => row.ok)).toBe(true);
          expect(sim.model).toContain('Station(env, rec, params, check');
          expect(readJson(path.join(folder, 'sim/validation.json')).ok).toBe(true);
          expect(seen).toContain('Simulation: the 3D line runs once headless and records what it did.');
          expect(ledger.map((entry) => entry.role)).toEqual(['builder', 'simModeller', 'simFixer']);
          expect(ledger[1]).toMatchObject({ model: 'mock:toy-car-one-fix', runsOn: 'mock', costUsd: 0 });
          // Mock writes nothing beside the line.
          expect(existsSync(generated)).toBe(before);
          // Model again: refused while it runs, then once more on its own.
          expect(LineBuild.simRefusal({ ...build, build: { ...build.build, status: 'running' } }, simSettings(live, live))).toMatch(/still running/);
          expect(LineBuild.simRefusal(build, simSettings(onMock('toy-car-reference'), onMock('toy-car-reference')))).toBeNull();
          LineBuild.simStart(build, simSettings(onMock('toy-car-reference'), onMock('toy-car-reference')));
          expect(build.build).toMatchObject({ status: 'running', sim: { status: 'waiting', tries: 1 } });
          await new LineBuild(simPipeline(folder), build, { pace: 0 }).simAgain();
          expect(build.build.status).toBe('passed');
          expect(build.build.sim).toMatchObject({ status: 'accepted', mock: 'toy-car-reference', tries: 2 });
          expect(build.build.sim.rounds).toHaveLength(1);
        } finally {
          rmSync(folder, { recursive: true, force: true });
        }
      }, 120_000);
    });
  });

  describe('a failed step, again ("Try again" on its row)', () => {
    // A live build that has ended. `statuses`: each step's status, Product, ST1, ST2, ST3, Line.
    // Its folders are made in a temporary place; the Builder and npm run verify are stood in for.
    const ended = (statuses, overrides = {}) => {
      const build = newBuild('Wooden toy car line');
      build.spec = approvedLine();
      build.build = LineBuild.start(build, { runsOn: 'local', model: 'sonnet', effort: null, mock: null });
      build.build.line = 'toy-car-test';
      build.build.steps.forEach((step, i) => {
        const ran = !['skipped', 'waiting'].includes(statuses[i]);
        Object.assign(step, { status: statuses[i], costUsd: ran && step.key !== 'line' ? 1 : 0, startedAt: ran ? new Date().toISOString() : null });
      });
      Object.assign(build.build, { status: 'failed', finishedAt: new Date().toISOString(), costUsd: build.build.steps.reduce((sum, step) => sum + step.costUsd, 0) }, overrides);
      return build;
    };
    const temp = (stations = true) => {
      const root = mkdtempSync(path.join(os.tmpdir(), 'twingen-retry-'));
      const generated = path.join(root, 'generated');
      mkdirSync(path.join(generated, 'toy-car-test', 'product'), { recursive: true });
      if (stations) toyCarSpecs.stations.forEach((station) => writeStation(generated, station.code));
      return { root, generated, runs: path.join(root, 'runs') };
    };
    // What writeLineFiles reads from each station folder: its <Name>Station.js class line.
    const writeStation = (generated, code) => {
      const folder = path.join(generated, 'toy-car-test', code.toLowerCase());
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, `${code}Station.js`), `export class ${code}Station extends StationController {}\n`);
    };
    /** The pipeline, with npm run verify standing in: it writes the report it would write. */
    const pipelineFor = (linePasses, calls) => ({
      progress: () => {},
      publish: () => {},
      ledger: () => {},
      store: { folder: () => os.tmpdir() },
      compactReport: (report) => ({ passed: report.passed, problems: report.problems }),
      reportShots: () => [],
      spawnScript: async (_, __, args) => {
        calls.push('verify');
        const out = args[args.indexOf('--out') + 1];
        mkdirSync(path.join(out, 'toy-car-test'), { recursive: true });
        writeFileSync(path.join(out, 'toy-car-test', 'report.json'), JSON.stringify({ passed: linePasses, problems: linePasses ? [] : [{ check: 'lineRun', message: 'still lost' }] }));
        return linePasses ? 0 : 1;
      },
    });
    /** A LineBuild whose Builder runs are stood in for: each writes its folder and passes ($2). */
    const standIn = (pipeline, build, { generated, runs }, calls) => {
      const line = new LineBuild(pipeline, build, { generated, runs });
      line.pilot = async (step, args) => {
        calls.push(step.code);
        const runDir = path.join(runs, `${step.code}-try`);
        mkdirSync(path.join(runDir, 'verify-out', 'product'), { recursive: true });
        if (args.includes('--product')) {
          mkdirSync(path.join(generated, 'toy-car-test', 'product'), { recursive: true });
          writeFileSync(path.join(runDir, 'verify-out/product/report.json'), JSON.stringify({ passed: true, problems: [], stages: [] }));
        } else {
          writeStation(generated, step.code);
          mkdirSync(path.join(runDir, 'verify-out', step.id), { recursive: true });
          writeFileSync(path.join(runDir, 'verify-out', step.id, 'report.json'), JSON.stringify({ passed: true, problems: [] }));
        }
        step.run = path.relative(REPO_ROOT, runDir);
        step.costUsd = 2;
        return { summary: { exitStatus: 0 }, runDir, code: 0 };
      };
      return line;
    };

    it('is offered only for a failed or stopped step of a live build that has ended, past the product only once it passed', () => {
      const lineFailed = ['passed', 'passed', 'passed', 'passed', 'failed'];
      expect(LineBuild.retryRefusal(ended(lineFailed), 'line')).toBeNull();
      expect(LineBuild.retryRefusal(ended(lineFailed), 'toy-car-line-axle')).toMatch(/only a failed or stopped step/);
      expect(LineBuild.retryRefusal(ended(lineFailed, { runsOn: 'mock' }), 'line')).toMatch(/Mock/);
      expect(LineBuild.retryRefusal(ended(lineFailed, { status: 'running' }), 'line')).toMatch(/still running/);
      expect(LineBuild.retryRefusal(ended(lineFailed), 'nope')).toMatch(/no step/);
      const productFailed = ['failed', 'skipped', 'skipped', 'skipped', 'skipped'];
      expect(LineBuild.retryRefusal(ended(productFailed), 'product')).toBeNull();
      expect(LineBuild.retryRefusal(ended(['failed', 'skipped', 'skipped', 'skipped', 'failed']), 'line')).toMatch(/product hasn't passed/);
      expect(LineBuild.retryRefusal(ended(['passed', 'passed', 'stopped', 'skipped', 'skipped'], { status: 'stopped' }), 'toy-car-line-axle')).toBeNull();
    });

    it('plans the step, the later steps that never ran, and the line', () => {
      const codes = (build, key) => LineBuild.retryPlan(build.build, key).map((i) => build.build.steps[i].code);
      expect(codes(ended(['passed', 'passed', 'passed', 'passed', 'failed']), 'line')).toEqual(['Line']);
      expect(codes(ended(['passed', 'failed', 'passed', 'failed', 'failed']), 'toy-car-line-drill')).toEqual(['ST1', 'Line']);
      expect(codes(ended(['failed', 'skipped', 'skipped', 'skipped', 'skipped']), 'product')).toEqual(['Product', 'ST1', 'ST2', 'ST3', 'Line']);
      expect(codes(ended(['passed', 'passed', 'stopped', 'skipped', 'skipped']), 'toy-car-line-axle')).toEqual(['ST2', 'ST3', 'Line']);
    });

    it('checks the line again alone, free, keeping every other step, and passes the build', async () => {
      const dirs = temp();
      try {
        const build = ended(['passed', 'passed', 'passed', 'passed', 'failed']);
        const before = structuredClone(build.build.steps.slice(0, -1));
        LineBuild.retryStart(build, 'line');
        expect(build.build).toMatchObject({ status: 'running', retry: { key: 'line' } });
        const calls = [];
        await standIn(pipelineFor(true, calls), build, dirs, calls).retry();
        expect(calls).toEqual(['verify']);
        expect(build.build.steps.slice(0, -1)).toEqual(before);
        expect(build.build.steps.at(-1)).toMatchObject({ status: 'passed', tries: 2, result: { report: { passed: true } } });
        expect(build.build.status).toBe('passed');
        expect(build.build.costUsd).toBe(4);
        expect(existsSync(path.join(dirs.generated, 'toy-car-test/line/manifest.js'))).toBe(true);
      } finally {
        rmSync(dirs.root, { recursive: true, force: true });
      }
    });

    it('leaves the build failed when the line fails again', async () => {
      const dirs = temp();
      try {
        const build = ended(['passed', 'passed', 'passed', 'passed', 'failed']);
        LineBuild.retryStart(build, 'line');
        await standIn(pipelineFor(false, []), build, dirs, []).retry();
        expect(build.build.steps.at(-1).status).toBe('failed');
        expect(build.build.status).toBe('failed');
      } finally {
        rmSync(dirs.root, { recursive: true, force: true });
      }
    });

    it('builds a failed station again, its earlier files moved into its earlier run, then checks the line', async () => {
      const dirs = temp();
      try {
        const build = ended(['passed', 'passed', 'failed', 'passed', 'failed']);
        const st2 = build.build.steps[2];
        st2.run = path.relative(REPO_ROOT, path.join(dirs.runs, 'st2-first'));
        writeFileSync(path.join(dirs.generated, 'toy-car-test/st2/NOTES.md'), 'the first try\n');
        LineBuild.retryStart(build, 'toy-car-line-axle');
        const calls = [];
        await standIn(pipelineFor(true, calls), build, dirs, calls).retry();
        expect(calls).toEqual(['ST2', 'verify']);
        expect(readFileSync(path.join(dirs.runs, 'st2-first/replaced-output/NOTES.md'), 'utf8')).toBe('the first try\n');
        expect(existsSync(path.join(dirs.generated, 'toy-car-test/st2/NOTES.md'))).toBe(false);
        expect(st2).toMatchObject({ status: 'passed', tries: 2, earlierCostUsd: 1, costUsd: 2 });
        expect(build.build.status).toBe('passed');
        // Product, ST1, ST3 (1 each), ST2's two tries (1 + 2), the line (free).
        expect(build.build.costUsd).toBe(6);
      } finally {
        rmSync(dirs.root, { recursive: true, force: true });
      }
    });

    it('builds a failed product again, then the stations it skipped, then the line', async () => {
      const dirs = temp(false);
      try {
        const build = ended(['failed', 'skipped', 'skipped', 'skipped', 'skipped']);
        LineBuild.retryStart(build, 'product');
        const calls = [];
        await standIn(pipelineFor(true, calls), build, dirs, calls).retry();
        expect(calls).toEqual(['Product', 'ST1', 'ST2', 'ST3', 'verify']);
        expect(build.build.steps.map((step) => step.status)).toEqual(['passed', 'passed', 'passed', 'passed', 'passed']);
        expect(build.build.steps[1].tries).toBe(1);
        expect(build.build.status).toBe('passed');
      } finally {
        rmSync(dirs.root, { recursive: true, force: true });
      }
    });

    describe('the visual review of a line (step 1.6)', () => {
      const crew = { reviewer: { runsOn: 'local', model: 'opus', effort: null }, fixer: { runsOn: 'local', model: 'sonnet', effort: null } };
      /**
       * The pipeline, with run-loop.sh stood in for: each loop ends as `outcomes[slug]` says
       * ({ accepted, fixRounds }; accepted at once by default) and costs $0.5.
       */
      const reviewingPipeline = (calls, loops, outcomes = {}) => ({
        ...pipelineFor(true, calls),
        runReviewLoop: async (build, stage, record, slug, env) => {
          calls.push(`review ${slug}`);
          loops.push({ slug, env, stage });
          const { accepted = true, fixRounds = 0 } = outcomes[slug] ?? {};
          record.rounds.push({ kind: 'review', round: 0, accepted: accepted && fixRounds === 0, fix: null });
          record.end = { kind: 'end', accepted, fixRounds };
          record.costUsd += 0.5;
          return 0;
        },
      });

      it('reviews each station right after its build, then the whole line after its check; a fixed line is checked again', async () => {
        const dirs = temp(false);
        try {
          const build = newBuild('Wooden toy car line');
          build.spec = approvedLine();
          build.build = LineBuild.start(build, { runsOn: 'local', model: 'sonnet', effort: null, mock: null }, crew);
          expect(build.build.reviews).toMatchObject({ on: true, reviewer: 'opus', fixer: 'sonnet' });
          build.build.line = 'toy-car-test';
          const [, st1, st2, st3] = build.build.steps;
          const calls = [];
          const loops = [];
          const outcomes = { [st2.id]: { accepted: false, fixRounds: 2 }, 'toy-car-test': { accepted: true, fixRounds: 1 } };
          await standIn(reviewingPipeline(calls, loops, outcomes), build, dirs, calls).live();
          expect(calls).toEqual(['Product', 'ST1', `review ${st1.id}`, 'ST2', `review ${st2.id}`, 'ST3', `review ${st3.id}`, 'verify', 'review toy-car-test', 'verify']);
          // A station: found by its id, at most 2 views a moment, the fixer in its own folder.
          expect(loops[0].env).toMatchObject({ FIX_FOLDER: 'toy-car-test/st1', FIX_LINE: 'toy-car-test' });
          expect(loops[0].env.REVIEW_VERIFY_ARGS).toMatch(/^--review-views 2/);
          expect(loops[0].env.REVIEW_SPEC).toBeUndefined();
          // The whole line: its review document, the whole run, one fix round, the line's folder.
          const whole = loops.at(-1).env;
          expect(whole).toMatchObject({ MAX_FIX_ROUNDS: '1', FIX_FOLDER: 'toy-car-test', FIX_LINE: 'toy-car-test' });
          expect(whole.REVIEW_SPEC).toBe(path.join(dirs.generated, 'toy-car-test/line/review/line.json'));
          expect(whole.REVIEW_VERIFY_ARGS).toMatch(/--review-criteria \S+line\/review\/line\.json --review-views 2 --run \d+/);
          const document = JSON.parse(readFileSync(whole.REVIEW_SPEC, 'utf8'));
          expect(document.acceptance.map((entry) => entry.id)).toEqual(expect.arrayContaining(['LINE-layout', 'LINE-flow', 'LINE-belt-1', 'LINE-belt-2', 'LINE-contact']));
          // A review not accepted doesn't stop the line: the station stays built.
          expect(st2).toMatchObject({ status: 'passed', review: { status: 'handedOver', end: { fixRounds: 2 } } });
          expect(st1.review.status).toBe('accepted');
          expect(build.build.steps.at(-1)).toMatchObject({ status: 'passed', review: { status: 'accepted' } });
          expect(build.build.status).toBe('passed');
          // 4 builds at $2, 4 reviews at $0.5.
          expect(build.build.costUsd).toBe(10);
        } finally {
          rmSync(dirs.root, { recursive: true, force: true });
        }
      });

      it('skips the reviews when the reviewer or the fixer is on Mock, or the build is a replay', async () => {
        expect(reviewSettings({ runsOn: 'local' }, { ...crew.reviewer, runsOn: 'mock' }, crew.fixer)).toMatchObject({ on: false, why: expect.stringMatching(/on Mock/) });
        expect(reviewSettings({ runsOn: 'mock' }, crew.reviewer, crew.fixer)).toMatchObject({ on: false, why: expect.stringMatching(/replays/) });
        expect(reviewSettings({ runsOn: 'local' }, crew.reviewer, crew.fixer).on).toBe(true);
        const dirs = temp(false);
        try {
          const build = newBuild('Wooden toy car line');
          build.spec = approvedLine();
          build.build = LineBuild.start(build, { runsOn: 'local', model: 'sonnet', effort: null, mock: null }, { ...crew, reviewer: { ...crew.reviewer, runsOn: 'mock' } });
          build.build.line = 'toy-car-test';
          const calls = [];
          await standIn(reviewingPipeline(calls, []), build, dirs, calls).live();
          expect(calls).toEqual(['Product', 'ST1', 'ST2', 'ST3', 'verify']);
          expect(build.build.steps.slice(1).map((step) => step.review.status)).toEqual(['skipped', 'skipped', 'skipped', 'skipped']);
          expect(build.build.status).toBe('passed');
        } finally {
          rmSync(dirs.root, { recursive: true, force: true });
        }
      });

      it('reviews a step again on its own (Review again), then checks the line again when the fixer changed it', async () => {
        const dirs = temp();
        try {
          const build = ended(['passed', 'passed', 'passed', 'passed', 'passed'], { status: 'passed' });
          const on = reviewSettings(build.build, crew.reviewer, crew.fixer);
          const [product, st1, st2, , lineStep] = build.build.steps;
          st1.review = { status: 'accepted', costUsd: 0.5 };
          st2.review = { status: 'handedOver', costUsd: 0.5, tries: 1 };
          lineStep.review = { status: 'accepted', costUsd: 0.5 };
          expect(LineBuild.reviewRefusal(build, st2.key, on)).toBeNull();
          expect(LineBuild.reviewRefusal(build, st1.key, on)).toMatch(/accepted/);
          expect(LineBuild.reviewRefusal(build, product.key, on)).toMatch(/every station/);
          expect(LineBuild.reviewRefusal(build, st2.key, reviewSettings(build.build, { ...crew.reviewer, runsOn: 'mock' }, crew.fixer))).toMatch(/on Mock/);
          LineBuild.retryStart(build, st2.key, { review: true, settings: on });
          const calls = [];
          const loops = [];
          await standIn(reviewingPipeline(calls, loops, { [st2.id]: { accepted: true, fixRounds: 1 } }), build, dirs, calls).retry();
          expect(calls).toEqual([`review ${st2.id}`, 'verify']);
          expect(st2).toMatchObject({ status: 'passed', review: { status: 'accepted', tries: 2, earlierCostUsd: 0.5, costUsd: 0.5 } });
          // The line was checked again; its own review is kept.
          expect(lineStep).toMatchObject({ status: 'passed', review: { status: 'accepted' } });
          expect(build.build.status).toBe('passed');
        } finally {
          rmSync(dirs.root, { recursive: true, force: true });
        }
      });
    });
  });
});

describe('the Simulation step (simulation crew, batches 6 and 7)', () => {
  const MODEL_DIR = path.join(REPO_ROOT, 'sim/models/toy-car-line-sonnet');
  const params = JSON.parse(readFileSync(path.join(MODEL_DIR, 'params.json'), 'utf8'));
  /** A build whose line's model was accepted, its files in `folder` (a copy of the toy line's reference model). */
  const acceptedBuild = (folder) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'model.py'), readFileSync(path.join(MODEL_DIR, 'model.py')));
    writeFileSync(path.join(folder, 'params.json'), JSON.stringify(params));
    const build = newBuild('Wooden toy car line');
    build.spec = { kind: 'line' };
    build.build = { line: 'toy-car-line-sonnet', status: 'passed', sim: { status: 'accepted', runsOn: 'mock', folder: path.relative(REPO_ROOT, folder), finishedAt: '2026-12-16T10:00:00.000Z' } };
    return build;
  };
  const stubPipeline = (ledger = [], analyst = { runsOn: 'mock', model: 'sonnet', effort: null, mock: null }) => ({
    publish: () => {}, progress: () => {}, ledger: (_, entry) => ledger.push(entry), preparing: () => () => {}, config: () => analyst,
  });

  it('opens once the line\'s model is accepted', () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'sim-step-'));
    try {
      const build = acceptedBuild(folder);
      expect(simulationRefusal(build)).toBeNull();
      expect(simulationView(build)).toMatchObject({ ready: true, mode: 'local', rev: 0, overview: null, whatIfs: [], analyst: null, effective: { operations: { target: 1530, assumed: true }, economics: { currency: 'EUR', assumed: true } } });
      expect(simulationView(build).effective.economics.investments).toEqual([{ id: 'second-st3', name: 'Second ST3 Check wheels machine', price: 20000, playable: false }]);
      build.build.sim.status = 'needsAttention';
      expect(simulationRefusal(build)).toMatch(/Model the line first/);
      expect(simulationView(build)).toMatchObject({ ready: false });
      expect(simulationRefusal({ ...build, spec: { kind: 'station' } })).toMatch(/for a line/);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('checks the settings by code; what the user sets is no longer assumed', () => {
    const good = checkSettings({
      operations: { lengthHours: 8, breaks: [{ name: 'Lunch', afterHours: 4, minutes: 30 }, { name: 'Tea', afterHours: 2, minutes: 15 }], shiftsPerWeek: 15, start: 'running', target: '' },
      economics: { currency: 'egp', marginPerUnit: 40, scrapCostPerUnit: 10, downtimeCostPerHour: 1500, prices: { 'second-st3': 500000 } },
    }, params);
    expect(good.problems).toEqual([]);
    expect(good.settings.operations.breaks.map((b) => b.name)).toEqual(['Tea', 'Lunch']);
    const applied = applySettings(params, good.settings);
    // The target follows the shift (85 % of 435 planned minutes ÷ ST3's 15 s) until the user sets one.
    expect(applied.operations).toMatchObject({ shiftsPerWeek: 15, start: 'running', target: { perShift: 1479, assumed: true }, assumed: false });
    expect(applied.economics).toMatchObject({ currency: 'EGP', marginPerUnit: 40, assumed: false, investments: [{ id: 'second-st3', price: 500000 }] });
    expect(applySettings(params, { operations: { ...good.settings.operations, target: 1400 } }).operations.target).toEqual({ perShift: 1400, assumed: false });
    // A section not sent stays the default.
    expect(applySettings(params, { operations: null, economics: null })).toEqual(params);

    const bad = checkSettings({ operations: { lengthHours: 8, breaks: [{ name: 'A', afterHours: 2, minutes: 60 }, { name: 'B', afterHours: 2.5, minutes: 10 }, { name: 'C', afterHours: 9, minutes: 5 }], shiftsPerWeek: 0, target: 2.5 }, economics: { currency: 'euro', marginPerUnit: -1, scrapCostPerUnit: 0, downtimeCostPerHour: 0, prices: { 'second-st3': 0 } } }, params);
    expect(bad.problems).toEqual([
      'C: it starts inside the shift (after more than 0 and less than 8 hours).',
      'B starts before A ends.',
      'Shifts a week: a whole number from 1 to 21.',
      'The target is a whole number of good units a shift (or empty for the default).',
      'The currency is a three-letter code (EUR, USD, EGP).',
      'The margin a good unit is a number of at least 0.',
      'Second ST3 Check wheels machine: the price is more than 0.',
    ]);
  });

  it('makes a what-if from the form, and plays in 3D only what the 3D line can show', () => {
    expect(whatIfOptions(params)[1].fields.map((f) => [f.key, f.value])).toEqual([['machines', 1], ['workTime', 7.6], ['scrapRate', 0], ['mtbf:0', 500], ['mttr:0', 30]]);
    expect(whatIfSet(params, { station: 1, field: 'mttr:0', value: 15 })).toEqual({ name: 'ST2 Jammed insertion: MTTR 30 s → 15 s', set: { '/stations/1/breakdowns/0/mttr': 15 } });
    expect(whatIfSet(params, { station: 2, field: 'scrapRate', value: 2 })).toEqual({ name: 'ST3 scrap rate 5 % → 2 %', set: { '/stations/2/scrapRate': 0.02 } });
    // A phase time moves its whole spread.
    expect(whatIfSet(params, { station: 1, field: 'workTime', value: 3.8 }).set).toEqual({ '/stations/1/phases/work/min': 3.8, '/stations/1/phases/work/typical': 3.8, '/stations/1/phases/work/max': 3.99 });
    expect(whatIfSet(params, { station: 2, field: 'machines', value: 2 }).set).toEqual({ '/stations/2/resources/cell/capacity': 2 });
    expect(whatIfSet(params, { station: 2, field: 'machines', value: 1 }).problem).toMatch(/already 1/);
    expect(whatIfSet(params, { station: 2, field: 'machines', value: 1.5 }).problem).toMatch(/whole number/);
    expect(whatIfSet(params, { station: 7, field: 'machines', value: 2 }).problem).toMatch(/Choose a station/);
    expect(playable({ '/stations/1/breakdowns/0/mttr': 15, '/stations/2/scrapRate': 0.02 })).toBe(true);
    expect(playable({ '/stations/2/resources/cell/capacity': 2 })).toBe(false);
    expect(playable({ '/stations/1/phases/work/typical': 6 })).toBe(false);
  });

  it('replays the Analyst\'s saved plan, then its report', async () => {
    const { call, suggestion } = mockAnalystCall({ line: 'toy-car-line-sonnet', pace: 0 });
    expect(suggestion).toBe('Should we buy a second ST3 machine?');
    expect(JSON.parse((await call('<line>…</line>')).output)).toMatchObject({ reply: 'plan', plan: { scenarios: [{ investment: 'second-st3' }] } });
    expect(JSON.parse((await call('<results>…</results>')).output).answer).toMatch(/^Yes/);
  });

  it('settles what was running when a job ended without finishing', () => {
    const build = { simulation: { overview: { status: 'running' }, whatIfs: [{ status: 'done' }, { status: 'running' }], analyst: { status: 'writing', thread: [] } } };
    settleSimulation(build, 'the agent server stopped while it ran.');
    expect(build.simulation.overview).toMatchObject({ status: 'failed', error: 'the agent server stopped while it ran.' });
    expect(build.simulation.whatIfs.map((w) => w.status)).toEqual(['done', 'failed']);
    expect(build.simulation.analyst.status).toBe('failed');
    expect(build.simulation.analyst.thread[0].text).toMatch(/Something went wrong/);
  });

  describe.skipIf(!hasLocalPython())('on Mock, with the experiments for real', () => {
    it('runs the overview, a what-if, the Analyst\'s plan and report, and a run to play in 3D', async () => {
      const folder = mkdtempSync(path.join(os.tmpdir(), 'sim-step-'));
      try {
        const build = acceptedBuild(folder);
        const ledger = [];
        const sim = new Simulation(stubPipeline(ledger), build, { pace: 0 });

        await sim.overview();
        const { overview } = build.simulation;
        expect(overview.status).toBe('done');
        expect(overview.results.scenarios.map((s) => [s.id, s.kpis.output.mean])).toEqual([['base', 1666.1667], ['second-st3', 2093.8], ['no-breakdowns', 1684.9333]]);

        const item = await sim.whatIf({ station: 1, field: 'mttr:0', value: 15 });
        expect(item).toMatchObject({ id: 'what-if-1', status: 'done', playable: true, name: 'ST2 Jammed insertion: MTTR 30 s → 15 s' });
        expect(item.scenario.vsBase.output.mean).toBeGreaterThan(0);
        await expect(sim.whatIf({ station: 2, field: 'machines', value: 1 })).rejects.toThrow(/already 1/);

        // The Analyst: refused with no plan, then the saved question → a plan that passes its checklist.
        expect(sim.analystRefusal('run')).toMatch(/no plan to run/);
        await sim.analystMessage('Should we buy a second ST3 machine?');
        const { analyst } = build.simulation;
        expect(analyst).toMatchObject({ status: 'planned', mock: 'toy-car-second-st3', problems: [], playable: { 'second-st3': false } });
        expect(analyst.checks.every((c) => c.ok)).toBe(true);
        await sim.analystRun();
        expect(analyst).toMatchObject({ status: 'reported', unknown: [], rounds: 1 });
        expect(analyst.thread.map((t) => [t.role, t.kind ?? null])).toEqual([['user', null], ['analyst', 'plan'], ['analyst', 'report']]);
        expect(sim.analystRefusal('run')).toMatch(/already run/);
        expect(existsSync(path.join(folder, 'analyst/report-1.json'))).toBe(true);
        expect(ledger.map((e) => [e.role, e.what, e.model, e.costUsd])).toEqual([['analyst', 'plan an experiment', 'mock:toy-car-second-st3', 0], ['analyst', 'write the report', 'mock:toy-car-second-st3', 0]]);

        // Play in 3D: a what-if that only changes a repair time plays; a second machine doesn't.
        const log = await sim.log({ scenario: 'what-if-1', seed: 2 });
        expect(log).toMatchObject({ format: 'twinlog', scenario: 'what-if-1', seed: 2 });
        expect(log.summary.exited).toBe(20);
        expect(existsSync(path.join(folder, 'logs/r0-what-if-1-seed2.log.json'))).toBe(true);
        await expect(sim.log({ scenario: 'second-st3' })).rejects.toThrow(/can't show/);
        await expect(sim.log({ scenario: 'nothing' })).rejects.toThrow(/No scenario/);

        // Any other question goes to the plain rules (D52): a plan, the real run, a report the check reads whole.
        sim.analystRestart();
        await sim.analystMessage('What if repairs at ST2 took half as long?');
        expect(build.simulation.analyst).toMatchObject({ status: 'planned', mock: 'toy-car-second-st3', answeredBy: 'rules', problems: [] });
        await sim.analystRun();
        expect(build.simulation.analyst).toMatchObject({ status: 'reported', unknown: [], rounds: 1 });
        expect(build.simulation.analyst.report.answer).toMatch(/quicker repairs at ST2/);
        sim.analystRestart();

        // New settings: the numbers are stale (a new rev); the Mock's report then finds numbers it can't.
        sim.saveSettings({ economics: { currency: 'EUR', marginPerUnit: 8, scrapCostPerUnit: 2, downtimeCostPerHour: 200 } });
        expect(simulationView(build)).toMatchObject({ rev: 1, effective: { economics: { marginPerUnit: 8, assumed: false } } });
        await sim.analystMessage('Should we buy a second ST3 machine?');
        expect(build.simulation.overview.rev).toBe(1);
        await sim.analystRun();
        expect(build.simulation.analyst.status).toBe('reported');
        expect(build.simulation.analyst.unknown).toContain('10,249.5');
        expect(build.simulation.analyst.rounds).toBe(3);

        // A new model starts the step afresh, keeping the settings.
        build.build.sim.finishedAt = '2026-12-16T11:00:00.000Z';
        expect(simulationView(build)).toMatchObject({ overview: null, whatIfs: [], analyst: null });
        sim.record();
        expect(build.simulation).toMatchObject({ rev: 2, overview: null, settings: { economics: { marginPerUnit: 8 } } });
        expect(MAX_WHAT_IFS).toBe(6);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    }, 180_000);

    it('watches a whole shift (batch 8): the log, its KPIs minute by minute, saved scenarios', async () => {
      const folder = mkdtempSync(path.join(os.tmpdir(), 'sim-step-'));
      try {
        const build = acceptedBuild(folder);
        const sim = new Simulation(stubPipeline(), build, { pace: 0 });
        const shift = await sim.shift({ scenario: 'base', seed: 3 });
        expect(shift).toMatchObject({ scenario: { id: 'base', name: 'Base case', playable: true }, seed: 3, log: { format: 'twinlog', seed: 3, shift: { start: 0, end: 28800 } }, timeline: { format: 'twinsim-timeline', step: 60 } });
        // The overlay's last minute is SimPy's own KPIs of the shift.
        expect(shift.timeline.series.good.at(-1)).toBe(shift.timeline.final.output.good);
        expect(shift.timeline.series.t).toHaveLength(480);
        expect(existsSync(path.join(folder, 'logs/r0-base-shift2-seed3.json'))).toBe(true);
        // A second machine can't be built in 3D, but its shift still has numbers and lanes.
        const two = await sim.shift({ scenario: 'second-st3', seed: 3 });
        expect(two.scenario.playable).toBe(false);
        expect(two.timeline.final.output.good).toBeGreaterThan(shift.timeline.final.output.good);

        // Saved scenarios: from a scenario's changes or a set, checked by code, then offered everywhere.
        expect(() => sim.saveScenario({ name: '', scenario: 'second-st3' })).toThrow(/Name/);
        expect(() => sim.saveScenario({ name: 'Nothing', scenario: 'base' })).toThrow(/at least one change/);
        expect(() => sim.saveScenario({ name: 'Bad', set: { '/stations/9/scrapRate': 0.1 } })).toThrow(/names nothing/);
        const saved = sim.saveScenario({ name: 'Two ST3s', scenario: 'second-st3' });
        expect(saved).toMatchObject({ id: 'saved-1', name: 'Two ST3s', playable: false, set: { '/stations/2/resources/cell/capacity': 2 } });
        sim.saveScenario({ name: 'Quick repairs', set: { '/stations/1/breakdowns/0/mttr': 10 } });
        expect(() => sim.saveScenario({ name: 'two st3s', scenario: 'second-st3' })).toThrow(/already/);
        expect(simulationView(build).scenarios.map((c) => [c.id, c.kind, c.playable])).toEqual([['base', 'base', true], ['second-st3', 'investment', false], ['saved-1', 'saved', false], ['saved-2', 'saved', true]]);
        expect((await sim.shift({ scenario: 'saved-2', seed: 3 })).scenario).toMatchObject({ name: 'Quick repairs', playable: true });
        const item = await sim.whatIf({ saved: 'saved-2' });
        expect(item).toMatchObject({ name: 'Quick repairs', saved: 'saved-2', status: 'done', playable: true });
        sim.forgetScenario({ id: 'saved-1' });
        expect(build.simulation.saved.map((x) => x.id)).toEqual(['saved-2']);
        expect(() => sim.forgetScenario({ id: 'saved-1' })).toThrow(/No saved/);
        // A new model keeps the saved scenarios.
        build.build.sim.finishedAt = '2026-12-16T12:00:00.000Z';
        sim.record();
        expect(build.simulation.saved.map((x) => x.name)).toEqual(['Quick repairs']);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    }, 180_000);
  });
});
