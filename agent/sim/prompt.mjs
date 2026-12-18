/*
 * What the Sim modeller and the Sim fixer are told (simulation crew, batch 5; D46, SimPlan.md).
 * Both read the same handbook (sim/twinsim/HANDBOOK.md): the rules, the twinsim API, the shift
 * rule, the reference model and what the validator checks. Their messages carry the line's
 * documents and params.json, never a file path: they answer with text, and the program writes it.
 *
 *   modellerPrompt()                                     the modeller's system prompt
 *   modellerInput({ lineSpec, stationSpecs, params })     its one message
 *   fixerPrompt()                                        the fixer's system prompt
 *   fixerInput({ model, problems, warnings, params })     one fix round's message
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const HANDBOOK = path.join(REPO, 'sim/twinsim/HANDBOOK.md');

let handbook = null;
const readHandbook = () => {
  handbook ??= readFileSync(HANDBOOK, 'utf8');
  return handbook;
};

const json = (value) => JSON.stringify(value, null, 1);

/** What of a station spec the model needs: what it does, its states, its ports and its simulation. */
export function stationBrief(spec) {
  return {
    id: spec?.meta?.id ?? null,
    name: spec?.meta?.name ?? null,
    summary: spec?.process?.summary ?? null,
    steps: (spec?.process?.steps ?? []).map(({ id, phase, state, name, duration }) => ({ id, phase, state, name, duration })),
    states: spec?.states ?? null,
    connections: spec?.connections ?? null,
    simulation: spec?.simulation ?? null,
  };
}

/** What of the line spec the model needs: its name, product and the stations in order. */
function lineBrief(lineSpec) {
  if (!lineSpec) return null;
  return {
    name: lineSpec.meta?.name ?? null,
    summary: lineSpec.meta?.summary ?? null,
    product: lineSpec.product?.name ?? null,
    stations: (lineSpec.stations ?? []).map(({ id, code, name, does, takes, gives }) => ({ id, code, name, does, takes, gives })),
    runSize: lineSpec.runSize ?? null,
    assumptions: lineSpec.assumptions ?? [],
  };
}

export function modellerPrompt() {
  return [
    'You are the Sim modeller of TwinGen\'s simulation crew. You write the SimPy model of a production line that',
    'TwinGen has already built in 3D, on the team\'s twinsim library. Follow the handbook below exactly.',
    'Answer with text only (no tools, no files): the program saves your model.py and runs the Sim validator on it.',
    '',
    readHandbook(),
  ].join('\n');
}

export function modellerInput({ lineSpec, stationSpecs, params }) {
  const stations = params.stations.map((station) => stationBrief(stationSpecs?.[station.id]));
  return [
    `Write model.py for the line "${params.name}".`,
    '',
    '<line_spec>',
    json(lineBrief(lineSpec)),
    '</line_spec>',
    '',
    '<station_specs>',
    json(stations),
    '</station_specs>',
    '',
    '<params_json>',
    json(params),
    '</params_json>',
    '',
    'Every number your model uses must come from params (the <params_json> above, read through the',
    'twinsim Params object). Answer with the ```python block of the whole model.py, then Notes:.',
  ].join('\n');
}

export function fixerPrompt() {
  return [
    'You are the Sim fixer of TwinGen\'s simulation crew. The Sim validator (plain code) found problems in a',
    'line\'s SimPy model. Correct model.py so that every problem is gone, changing nothing else. Keep to the',
    'handbook below exactly. Answer with text only (no tools, no files): the program saves your model.py and',
    'runs the Sim validator again.',
    '',
    readHandbook(),
  ].join('\n');
}

export function fixerInput({ model, problems, warnings = [], params }) {
  const line = (item) => `- [${item.check}] ${item.where}: ${item.message}`;
  return [
    `The model of the line "${params.name}" has ${problems.length} problem${problems.length === 1 ? '' : 's'}.`,
    '',
    '<problems>',
    ...problems.map(line),
    '</problems>',
    ...(warnings.length ? ['', '<warnings>', ...warnings.map(line), '</warnings>'] : []),
    '',
    '<model_py>',
    model,
    '</model_py>',
    '',
    '<params_json>',
    json(params),
    '</params_json>',
    '',
    'Answer with the ```python block of the whole corrected model.py, then Notes: with one line per problem.',
  ].join('\n');
}
