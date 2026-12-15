// The agent server's plain-code parts: the crew rules (D17), the record readers, the transcript
// reader, the mock replays (D18) through the real clarifier and spec checks, and the stages.
import { describe, expect, it } from 'vitest';
import { stationBrief } from '../clarifier/brief.mjs';
import { Conversation } from '../clarifier/conversation.mjs';
import { existingStations } from '../spec-writer/prompt.mjs';
import st2Loop from '../mock/review/st2-loop.json';
import labellingClarifier from '../mock/clarifier/labelling.json';
import { applyPreset, defaultCrew, MODEL_ROLES, PRESETS, presetOf, ROLES, validateCrew } from './crew.mjs';
import { MockSpecWriter, mockClarifierEngine, mockSets } from './mock.mjs';
import { Pipeline, stageOf, summary, view } from './pipeline.mjs';
import { readLoop, readLoopLine, readSummary, stampOf } from './records.mjs';
import { spentByRole } from './spent.mjs';
import { newBuild } from './store.mjs';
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
    const { crew, problems } = validateCrew({ roles: { clarifier: { runsOn: 'mock', mock: 'labelling' } } }, { mockSets: mockSets() });
    expect(problems).toEqual([]);
    expect(crew.roles.clarifier).toMatchObject({ runsOn: 'mock', mock: 'labelling' });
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
    const conversation = new Conversation({ engine: mockClarifierEngine({ setId: 'labelling', delayMs: 0 }) });
    for (const entry of labellingClarifier.log) await conversation.send(entry.user);
    expect(conversation.done).toBe(true);
    expect(conversation.brief.station).toBe('ST7 carton labelling station');
    // Recorded before D40 as one station; stored as a line of one (make-mock-set.mjs, brief.mjs).
    expect(conversation.brief.stations).toEqual([{ id: 'st1', code: 'ST1', name: 'ST7 carton labelling station' }]);
    expect(conversation.log.every((entry) => entry.costUsd === 0)).toBe(true);
  });

  it('replays the saved spec and its recorded change through the real spec checks', async () => {
    const conversation = new Conversation({ engine: mockClarifierEngine({ setId: 'labelling', delayMs: 0 }) });
    for (const entry of labellingClarifier.log) await conversation.send(entry.user);
    const writer = new MockSpecWriter({ setId: 'labelling', delayMs: 0, brief: stationBrief(conversation.brief, 'st1'), stations: existingStations() });
    const written = await writer.write();
    expect(written.problems).toEqual([]);
    const change = await writer.propose('Make it faster: one carton every 10 seconds.');
    expect(change.kind).toBe('changes');
    expect(change.problems).toEqual([]);
    expect(change.lines.some((line) => line.startsWith('Process › Steps'))).toBe(true);
    writer.accept();
    expect(writer.spec.meta.revision).toBe(2);
    // The next two recorded requests were declined by the spec writer, then the recording ends.
    expect((await writer.propose('another')).kind).toBe('noChange');
    expect((await writer.propose('another')).kind).toBe('noChange');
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

  it('says plainly that a line has no Mock recording yet', () => {
    expect(() => pipeline.writer(buildWith(pizza, { runsOn: 'mock' }))).toThrow(/no Mock recording of a line of several stations yet/);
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
