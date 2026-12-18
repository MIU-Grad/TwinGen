// The Sim modeller → Sim validator → Sim fixer loop (agent/sim/modeller.mjs) and what the two
// agents are told (prompt.mjs). The model calls are stood in for; the validator runs for real on
// this computer (sim/.venv), so the loop tests need Python with SimPy.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { modelAndValidate, parseAnswer, summaryOf } from './modeller.mjs';
import { REPO } from './params.mjs';
import { fixerInput, fixerPrompt, modellerInput, modellerPrompt, stationBrief } from './prompt.mjs';
import { hasLocalPython } from './python.mjs';

const MODEL_DIR = path.join(REPO, 'sim/models/toy-car-line-sonnet');
const LINE = path.join(REPO, 'src/station/generated/toy-car-line-sonnet/line');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const params = readJson(path.join(MODEL_DIR, 'params.json'));
const twinLog = readJson(path.join(MODEL_DIR, 'twin-nominal.log.json'));
const reference = readFileSync(path.join(MODEL_DIR, 'model.py'), 'utf8');
const ignoresBreaks = readFileSync(path.join(REPO, 'agent/sim/fixtures/planted/ignores-breaks.py'), 'utf8');
const lineSpec = readJson(path.join(LINE, 'line-spec.json'));
const stationSpecs = Object.fromEntries(['st1', 'st2', 'st3'].map((code, i) => [params.stations[i].id, readJson(path.join(LINE, 'stations', `${code}.json`))]));
const answer = (code, notes = ['- a note']) => `Here it is.\n\n\`\`\`python\n${code}\`\`\`\n\nNotes:\n${notes.join('\n')}\n`;

describe('reading an answer', () => {
  it('takes the whole model.py from the python block and one note a line', () => {
    const parsed = parseAnswer(answer(reference, ['- A plain flow line.', '* Rejects from scrapRate.']));
    expect(parsed.error).toBeNull();
    expect(parsed.code).toBe(reference);
    expect(parsed.notes).toEqual(['A plain flow line.', 'Rejects from scrapRate.']);
  });

  it('takes the longest block when the notes quote a line of code, and reads "- none" as no notes', () => {
    const text = `${answer(reference, ['- none'])}\n\`\`\`python\nx = 1\n\`\`\`\n`;
    expect(parseAnswer(text).code).toBe(reference);
    expect(parseAnswer(answer(reference, ['- none'])).notes).toEqual([]);
  });

  it('says what is wrong with an answer it can\'t use', () => {
    expect(parseAnswer('I would wire the stations with belts.').error).toMatch(/no ```python block/);
    expect(parseAnswer(answer('import simpy\n')).error).toMatch(/no top-level def build/);
  });

  it('keeps the few numbers of a run the page shows', () => {
    expect(Object.keys(summaryOf(twinLog.summary))).toEqual(['finished', 'makespan', 'exited', 'rejected', 'throughputPerHour', 'steadyPerHour', 'bottleneck']);
  });
});

describe('what the modeller and the fixer are told', () => {
  it('both read the handbook: the rules, the API, the shift rule and the reference model', () => {
    for (const prompt of [modellerPrompt(), fixerPrompt()]) {
      expect(prompt).toMatch(/only `simpy`, `twinsim` and `math`/);
      expect(prompt).toMatch(/params\.calendar\.hold\(env\)/);
      expect(prompt).toMatch(/def build\(env, params, rec\):/);
    }
    expect(modellerPrompt()).toMatch(/Sim modeller/);
    expect(fixerPrompt()).toMatch(/Sim fixer/);
  });

  it('gives the modeller the line, each station in line order and params.json', () => {
    const text = modellerInput({ lineSpec, stationSpecs, params });
    expect(text).toMatch(/Write model\.py for the line "Wooden toy car line"/);
    const stations = JSON.parse(text.split('<station_specs>')[1].split('</station_specs>')[0]);
    expect(stations.map((station) => station.id)).toEqual(params.stations.map((station) => station.id));
    expect(stations[0].steps[0]).toMatchObject({ phase: 'intake', state: 'INFEED' });
    expect(stations[0].simulation).toBeTruthy();
    expect(JSON.parse(text.split('<params_json>')[1].split('</params_json>')[0])).toEqual(params);
    expect(stationBrief(null)).toMatchObject({ id: null, steps: [] });
  });

  it('gives the fixer the problems, the model and params.json', () => {
    const text = fixerInput({ model: ignoresBreaks, problems: [{ check: 'shift', where: 'shift', message: 'ST3 started unit 900 at 14 400 s, in the break' }], params });
    expect(text).toMatch(/has 1 problem\./);
    expect(text).toMatch(/- \[shift\] shift: ST3 started unit 900/);
    expect(text).toContain('class NoBreaks(Station)');
  });
});

describe.skipIf(!hasLocalPython())('the loop, with the Sim validator for real', () => {
  const folders = [];
  const folder = () => {
    const made = mkdtempSync(path.join(os.tmpdir(), 'sim-loop-'));
    folders.push(made);
    return made;
  };
  afterAll(() => folders.forEach((made) => rmSync(made, { recursive: true, force: true })));
  /** A model call that answers from this list, in order, and keeps what it was asked. */
  const calls = (answers, asked) => async (text) => {
    asked.push(text);
    return { output: answers.shift(), costUsd: 0.1, ms: 5 };
  };

  it('accepts the reference model first time, and writes the files', async () => {
    const asked = [];
    const dir = folder();
    const result = await modelAndValidate({ write: calls([answer(reference)], asked), fix: calls([], asked), lineSpec, stationSpecs, params, twinLog, folder: dir, mode: 'local' });
    expect(result.status).toBe('accepted');
    expect(result.rounds).toHaveLength(1);
    expect(result.rounds[0]).toMatchObject({ n: 0, role: 'simModeller', ok: true, problems: [], file: 'round-0.model.py' });
    expect(result.validation.runs.shift.finished).toBe(true);
    expect(result.validation.runs.shift.exited).toBeGreaterThan(1500);
    expect(result.validation.conformance.every((row) => row.ok)).toBe(true);
    expect(readFileSync(path.join(dir, 'model.py'), 'utf8')).toBe(reference);
    expect(readJson(path.join(dir, 'validation.json')).ok).toBe(true);
    expect(readFileSync(path.join(dir, 'MODEL-NOTES.md'), 'utf8')).toMatch(/Round 0: the Sim modeller \(accepted\)/);
    expect(asked).toHaveLength(1);
  }, 60_000);

  it('hands the validator\'s problems to the fixer, and accepts the fixed model', async () => {
    const asked = [];
    const result = await modelAndValidate({ write: calls([answer(ignoresBreaks)], asked), fix: calls([answer(reference)], asked), lineSpec, stationSpecs, params, twinLog, folder: folder(), mode: 'local' });
    expect(result.status).toBe('accepted');
    expect(result.rounds.map((round) => [round.role, round.ok])).toEqual([['simModeller', false], ['simFixer', true]]);
    expect(result.rounds[0].problems.map((item) => item.check)).toContain('shift');
    expect(asked[1]).toContain('[shift]');
    expect(asked[1]).toContain('class NoBreaks(Station)');
    expect(result.costUsd).toBeCloseTo(0.2);
  }, 90_000);

  it('stops after 2 fix rounds and says the model needs attention; an unreadable answer is a problem too', async () => {
    const result = await modelAndValidate({
      write: calls(['No code, sorry.'], []), fix: calls([answer(ignoresBreaks), answer(ignoresBreaks)], []),
      lineSpec, stationSpecs, params, twinLog, folder: folder(), mode: 'local',
    });
    expect(result.status).toBe('needsAttention');
    expect(result.rounds).toHaveLength(3);
    expect(result.rounds[0]).toMatchObject({ parseError: expect.stringMatching(/no ```python block/), problems: [expect.objectContaining({ check: 'answer' })] });
    expect(result.validation.problems.map((item) => item.check)).toContain('shift');
  }, 120_000);
});
