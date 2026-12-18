/*
 * The Sim modeller → Sim validator → Sim fixer loop (simulation crew, batch 5; D46, SimPlan.md):
 * a line's SimPy model.py, written by an agent and accepted only by plain code.
 *
 *   parseAnswer(text) → { code, notes, error }
 *       An answer is one ```python block (the whole model.py), then "Notes:" with a line per
 *       assumption or fix. No python block is an error; so is one without def build(.
 *   modelAndValidate({ write, fix, lineSpec, stationSpecs, params, twinLog, folder, mode,
 *                      maxFixRounds, onRound, stopped }) → result
 *       write(text) and fix(text): a model call, → { output, costUsd, ms, usage } (sandboxCall,
 *       or the Mock's saved answers). Round 0 asks the modeller; while the Sim validator finds
 *       problems, the fixer gets them, at most maxFixRounds (2) times. An answer that can't be
 *       read counts as a problem the fixer is shown. The validator runs each model in `mode`:
 *       'sandbox' (no network) for an agent's model, 'local' for a Mock's team-made one.
 *       Writes into `folder`: round-<n>.model.py for each round, then model.py (the last one),
 *       MODEL-NOTES.md, validation.json and params.json.
 *       result: { status: 'accepted' | 'needsAttention' | 'stopped', rounds, model, notes,
 *                 validation, costUsd }
 *       Each round: { n, role ('simModeller' | 'simFixer'), costUsd, ms, recordedCostUsd, notes,
 *                    parseError, ok, problems, warnings, runs, conformance, file }
 *   summaryOf(summary)  the few numbers of a run's summary the page shows
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fixerInput, modellerInput } from './prompt.mjs';
import { validateModel } from './validator.mjs';

export const MAX_FIX_ROUNDS = 2;

/** The model and the notes out of an answer. */
export function parseAnswer(text) {
  const answer = String(text ?? '');
  const blocks = [...answer.matchAll(/```(?:python|py)[^\n]*\n([\s\S]*?)```/g)].map((match) => match[1]);
  if (!blocks.length) return { code: null, notes: [], error: 'the answer has no ```python block with model.py in it' };
  // The longest block is the model (an answer may quote a line of code in its notes).
  const code = blocks.reduce((a, b) => (b.length > a.length ? b : a));
  if (!/^def build\(/m.test(code)) return { code, notes: [], error: 'the ```python block has no top-level def build(env, params, rec)' };
  const after = answer.slice(answer.lastIndexOf('```') + 3);
  const notesAt = after.search(/notes\s*:/i);
  const notes = notesAt < 0 ? [] : after.slice(notesAt).replace(/^[^\n]*notes\s*:/i, '').split('\n')
    .map((line) => line.replace(/^\s*[-*•]\s*/, '').trim())
    .filter((line) => line && !/^none\.?$/i.test(line));
  return { code: code.endsWith('\n') ? code : `${code}\n`, notes, error: null };
}

/** The numbers of a run the page shows. */
export function summaryOf(summary) {
  if (!summary) return null;
  const { finished, makespan, exited, rejected, throughputPerHour, steadyPerHour, bottleneck } = summary;
  return { finished, makespan, exited, rejected, throughputPerHour, steadyPerHour, bottleneck };
}

const notesFile = (rounds, params) => [
  `# ${params.name}: the SimPy model's notes`,
  '',
  'Written by the simulation crew (docs/STATION_BUILDER_AGENT.md section 27). model.py is the',
  'model the Sim validator saw last; validation.json is what it found.',
  '',
  ...rounds.flatMap((round) => [
    `## Round ${round.n}: the ${round.role === 'simModeller' ? 'Sim modeller' : 'Sim fixer'}${round.ok ? ' (accepted)' : ''}`,
    '',
    ...(round.notes.length ? round.notes.map((note) => `- ${note}`) : ['- (no notes)']),
    ...(round.parseError ? ['', `The answer could not be read: ${round.parseError}.`] : []),
    ...(round.problems.length ? ['', 'The Sim validator found:', '', ...round.problems.map((item) => `- [${item.check}] ${item.where}: ${item.message}`)] : []),
    '',
  ]),
].join('\n');

export async function modelAndValidate({
  write, fix, lineSpec, stationSpecs, params, twinLog = null, folder, mode = 'sandbox',
  maxFixRounds = MAX_FIX_ROUNDS, onRound = () => {}, stopped = () => false,
}) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'params.json'), `${JSON.stringify(params, null, 2)}\n`);
  const rounds = [];
  let model = null;
  let last = null;
  for (let n = 0; n <= maxFixRounds; n += 1) {
    const role = n === 0 ? 'simModeller' : 'simFixer';
    onRound({ n, role, phase: 'asking' });
    const text = n === 0
      ? modellerInput({ lineSpec, stationSpecs, params })
      : fixerInput({ model: model ?? '(no model.py could be read from the last answer)', problems: last.problems, warnings: last.warnings, params });
    const reply = await (n === 0 ? write : fix)(text);
    const round = {
      n, role, costUsd: reply.costUsd ?? 0, ms: reply.ms ?? 0, recordedCostUsd: reply.recordedCostUsd ?? null,
      notes: [], parseError: null, ok: false, problems: [], warnings: [], runs: {}, conformance: null, file: null,
    };
    rounds.push(round);
    if (stopped()) return { status: 'stopped', rounds, model, notes: round.notes, validation: last, costUsd: cost(rounds) };
    const parsed = parseAnswer(reply.output);
    round.notes = parsed.notes;
    if (parsed.code) model = parsed.code;
    if (parsed.error) {
      round.parseError = parsed.error;
      round.problems = [{ check: 'answer', where: 'the answer', message: `${parsed.error}: answer with the whole model.py in one \`\`\`python block, then Notes:` }];
    } else {
      const file = path.join(folder, `round-${n}.model.py`);
      writeFileSync(file, model);
      round.file = path.basename(file);
      onRound({ n, role, phase: 'validating' });
      const checked = await validateModel({ modelPath: file, params, twinLog, mode });
      Object.assign(round, {
        ok: checked.ok, problems: checked.problems, warnings: checked.warnings, conformance: checked.conformance,
        runs: Object.fromEntries(Object.entries(checked.runs).map(([name, summary]) => [name, summaryOf(summary)])),
      });
    }
    last = round;
    onRound({ n, role, phase: 'done', round });
    if (round.ok || stopped()) break;
  }
  if (model) writeFileSync(path.join(folder, 'model.py'), model);
  writeFileSync(path.join(folder, 'MODEL-NOTES.md'), notesFile(rounds, params));
  const validation = { ok: last.ok, problems: last.problems, warnings: last.warnings, runs: last.runs, conformance: last.conformance, round: last.n };
  writeFileSync(path.join(folder, 'validation.json'), `${JSON.stringify(validation, null, 2)}\n`);
  const status = stopped() && !last.ok ? 'stopped' : last.ok ? 'accepted' : 'needsAttention';
  return { status, rounds, model, notes: last.notes, validation, costUsd: cost(rounds) };
}

const cost = (rounds) => rounds.reduce((sum, round) => sum + round.costUsd, 0);
