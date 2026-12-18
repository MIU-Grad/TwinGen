/*
 * The crew: the agent roles, the models each has been benchmarked on, the presets, and the
 * user's choices (D17, D18, D29, D32, D33, D35). The settings page shows and edits this through
 * the agent server; the app never stores it (section 13: "saved in the agent's config in agent/,
 * never in src/").
 *
 *   ROLES                    every role, in the order the settings page lists them
 *   loadCrew() / saveCrew()  the user's choices, agent/config/crew.json (git-ignored)
 *   validateCrew(input)      { crew, problems }: only tested models, known efforts and runs-on
 *   presetOf(crew)           'balanced' | 'quality' | 'budget' | 'custom'
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CONFIG_DIR = path.resolve(HERE, '../config');
export const CREW_FILE = path.join(CONFIG_DIR, 'crew.json');

/** The effort levels Claude Code's --effort takes; null is the model's own default. */
export const EFFORTS = ['low', 'medium', 'high'];

/**
 * Where a role runs. Only the first two work today; the others arrive with step 12 (D22, D30)
 * and are listed so the settings page can say so.
 */
export const RUNS_ON = [
  { id: 'subscription', name: 'Subscription', detail: 'Claude Code in the sandbox, on your plan (D28)', available: true },
  { id: 'mock', name: 'Mock', detail: 'Replays a saved run: free, no Claude call (D18)', available: true },
  { id: 'api', name: 'Claude API', detail: 'Arrives with step 12 (D22)', available: false },
  { id: 'openrouter', name: 'OpenRouter', detail: 'Arrives with step 12 (D30)', available: false },
];

/**
 * tested: the models the benchmark has run in this role, with what it showed and the measured
 * cost (sections 21–24). A model appears in a role's list only once it is tested (D17).
 * untested: models known to exist but not yet benchmarked here (shown, not choosable).
 */
export const ROLES = [
  {
    id: 'clarifier',
    group: 'build',
    name: 'Clarifier',
    job: 'Talks through the station with you and writes the brief: every topic settled, asked or assumed.',
    built: true,
    effort: true,
    default: 'sonnet',
    tested: {
      sonnet: { result: '7 of 7 test conversations', cost: '$0.05–0.18 a conversation', perStation: 0.12 },
      opus: { result: '7 of 7 test conversations', cost: 'about $0.30 a conversation', perStation: 0.3 },
      haiku: { result: '6 of 7 test conversations', cost: 'about $0.01 a conversation', perStation: 0.01 },
    },
    untested: [],
    source: 'D33, section 23',
  },
  {
    id: 'specWriter',
    group: 'build',
    name: 'Spec writer',
    job: 'Turns the brief into the station spec, then makes the changes you ask for as a before/after.',
    built: true,
    effort: true,
    default: 'sonnet',
    tested: {
      sonnet: { result: '7 of 7 test briefs', cost: '$0.22–0.85 a spec', perStation: 0.55 },
    },
    untested: ['opus', 'haiku'],
    source: 'D35, section 24',
  },
  {
    id: 'planner',
    group: 'build',
    name: 'Planner',
    job: 'Plans the pieces before coding. With one builder it is a step of the builder, not its own agent.',
    built: false,
    notBuilt: 'Part of the builder for now (section 10)',
  },
  {
    id: 'builder',
    group: 'build',
    name: 'Builder',
    job: 'Writes the station code on top of the kit in the sandbox, and checks it with npm run verify.',
    built: true,
    effort: true,
    default: 'sonnet',
    tested: {
      sonnet: { result: 'ST2 and the bearing press, 10 of 10 code criteria', cost: '$1.04–1.82 a station', perStation: 1.43 },
      opus: { result: 'ST2, 10 of 10 code criteria', cost: '$3.45 a station', perStation: 3.45 },
    },
    untested: ['haiku'],
    source: 'D29, section 21',
  },
  {
    id: 'fixer',
    group: 'build',
    name: 'Fixer',
    job: 'Applies the visual reviewer’s findings to the station code, at most two rounds.',
    built: true,
    effort: true,
    default: 'sonnet',
    tested: {
      sonnet: { result: 'ST2 loop, accepted after 2 rounds', cost: '$0.20–0.30 a fix round', perStation: 0.5 },
    },
    untested: ['opus'],
    source: 'D32, section 22',
  },
  {
    id: 'partEditor',
    group: 'build',
    name: 'Part editor',
    job: 'Changes one clicked part of a built line from a sentence, or designs another kind of part in its place (Edit line in the 3D view).',
    built: true,
    effort: true,
    default: 'sonnet',
    tested: {
      sonnet: { result: '26 of 28 test edits on two lines: made as asked, or refused because they changed behaviour; 5 replacements of a part made and 1 rightly refused', cost: '$0.01–0.19 an edit, $0.15–1.15 a replacement', perStation: 0 },
    },
    untested: ['opus', 'haiku'],
    source: 'D46 and D47, sections 27 and 28',
  },
  {
    id: 'reviewer',
    group: 'oversight',
    name: 'Visual reviewer',
    job: 'Sees only the screenshots and the spec, and judges every reviewer criterion like a customer.',
    built: true,
    effort: true,
    default: 'opus',
    tested: {
      opus: { result: '6 of 6 planted faults, no false alarms', cost: 'about $0.85 a review', perStation: 2.55 },
      sonnet: { result: '5 of 6 planted faults', cost: 'about $0.35 a review', perStation: 1.05 },
    },
    untested: ['haiku'],
    source: 'D32, section 22',
  },
  {
    id: 'checks',
    group: 'oversight',
    name: 'Automatic checks',
    job: 'Plain code: the spec validator, the scene checks and the code criteria. No AI.',
    built: true,
    local: true,
  },
  // The simulation crew (D46, SimPlan.md batches 5–6): after the line passes, it writes the line's
  // SimPy model and checks it. The modeller and the fixer are provisional: Sonnet is their default
  // until the simulation benchmark has run them (batch 5 tests them on Mock only), and their cost
  // is an estimate from the size of their messages, not a measured one.
  {
    id: 'simModeller',
    group: 'simulation',
    name: 'Sim modeller',
    job: 'Writes the line’s SimPy model (model.py on the twinsim library) from the specs and params.json.',
    built: true,
    effort: true,
    provisional: true,
    default: 'sonnet',
    tested: {
      sonnet: { result: 'Provisional: not benchmarked yet (Mock runs only)', cost: 'about $0.15–0.30 a line (estimate)', perStation: 0.08 },
    },
    untested: ['opus', 'haiku'],
    source: 'D46, section 27',
  },
  {
    id: 'simValidator',
    group: 'simulation',
    name: 'Sim validator',
    job: 'Plain code: lints the model, runs it five times (one a shift) and checks every log against the specs and the 3D line. No AI.',
    built: true,
    local: true,
  },
  {
    id: 'simFixer',
    group: 'simulation',
    name: 'Sim fixer',
    job: 'Corrects the model from the Sim validator’s problems, at most two rounds.',
    built: true,
    effort: true,
    provisional: true,
    default: 'sonnet',
    tested: {
      sonnet: { result: 'Provisional: not benchmarked yet (Mock runs only)', cost: 'about $0.10–0.25 a fix round (estimate)', perStation: 0.03 },
    },
    untested: ['opus'],
    source: 'D46, section 27',
  },
  {
    id: 'analyst',
    group: 'simulation',
    name: 'Analyst',
    job: 'Plans an experiment for your question (you approve it), then explains the results; a number check rejects any number code didn’t compute.',
    built: true,
    effort: true,
    provisional: true,
    default: 'sonnet',
    tested: {
      sonnet: { result: 'Provisional: not benchmarked yet (Mock runs only)', cost: 'about $0.05–0.15 a question (estimate)', perStation: 0.03 },
    },
    untested: ['opus', 'haiku'],
    source: 'D48, section 27',
  },
];

export const MODEL_ROLES = ROLES.filter((role) => role.built && !role.local);

/** The roles added after crews were first saved (batches 5 and 6): a saved crew may not name them. */
const ADDED_LATER = ['simModeller', 'simFixer', 'analyst'];

export const PRESETS = [
  {
    id: 'balanced',
    name: 'Balanced',
    detail: 'The recommended defaults: Sonnet everywhere, Opus for the visual reviewer (D29, D32); the simulation crew on Sonnet.',
    models: { clarifier: 'sonnet', specWriter: 'sonnet', builder: 'sonnet', fixer: 'sonnet', partEditor: 'sonnet', reviewer: 'opus', simModeller: 'sonnet', simFixer: 'sonnet', analyst: 'sonnet' },
  },
  {
    id: 'quality',
    name: 'Best quality',
    detail: 'Opus wherever the benchmark has tested it; Sonnet where it is the only tested model.',
    models: { clarifier: 'opus', specWriter: 'sonnet', builder: 'opus', fixer: 'sonnet', partEditor: 'sonnet', reviewer: 'opus', simModeller: 'sonnet', simFixer: 'sonnet', analyst: 'sonnet' },
  },
  {
    id: 'budget',
    name: 'Budget',
    detail: 'The cheapest tested model in each role: Haiku asks the questions, Sonnet reviews.',
    models: { clarifier: 'haiku', specWriter: 'sonnet', builder: 'sonnet', fixer: 'sonnet', partEditor: 'sonnet', reviewer: 'sonnet', simModeller: 'sonnet', simFixer: 'sonnet', analyst: 'sonnet' },
  },
];

export function defaultCrew() {
  return {
    roles: Object.fromEntries(MODEL_ROLES.map((role) => [role.id, { model: role.default, effort: null, runsOn: 'subscription', mock: null }])),
    advanced: false,
  };
}

/** Checks a crew sent by the page; unknown or untested values are refused, never guessed. */
export function validateCrew(input, { mockSets = {} } = {}) {
  const crew = defaultCrew();
  const problems = [];
  const roles = input?.roles ?? {};
  for (const role of MODEL_ROLES) {
    const given = roles[role.id];
    if (!given) continue;
    const target = crew.roles[role.id];
    if (given.model !== undefined) {
      if (role.tested[given.model]) target.model = given.model;
      else problems.push(`${role.name}: "${given.model}" hasn't been benchmarked in this role, so it can't be chosen.`);
    }
    if (given.effort !== undefined) {
      if (given.effort === null || EFFORTS.includes(given.effort)) target.effort = given.effort;
      else problems.push(`${role.name}: unknown effort "${given.effort}".`);
    }
    if (given.runsOn !== undefined) {
      const option = RUNS_ON.find((entry) => entry.id === given.runsOn);
      if (option?.available) target.runsOn = given.runsOn;
      else problems.push(`${role.name}: it can't run on "${given.runsOn}" yet.`);
    }
    if (given.mock !== undefined) {
      const sets = mockSets[role.id] ?? [];
      if (given.mock === null || sets.some((set) => set.id === given.mock)) target.mock = given.mock;
      else problems.push(`${role.name}: no saved run "${given.mock}".`);
    }
  }
  // A whole crew saved before the simulation crew existed (it names every other role) and all on
  // Mock: the simulation crew goes on Mock too, so a Mock crew never makes a paid call it wasn't
  // set up for.
  const older = MODEL_ROLES.filter((role) => !ADDED_LATER.includes(role.id));
  if (older.every((role) => roles[role.id] && crew.roles[role.id].runsOn === 'mock')) {
    MODEL_ROLES.filter((role) => ADDED_LATER.includes(role.id) && !roles[role.id]).forEach((role) => { crew.roles[role.id].runsOn = 'mock'; });
  }
  crew.advanced = Boolean(input?.advanced);
  return { crew, problems };
}

export function presetOf(crew) {
  const match = PRESETS.find((preset) => MODEL_ROLES.every((role) => crew.roles[role.id]?.model === preset.models[role.id] && crew.roles[role.id]?.effort == null));
  return match?.id ?? 'custom';
}

export function applyPreset(crew, presetId) {
  const preset = PRESETS.find((entry) => entry.id === presetId);
  if (!preset) throw new Error(`no preset "${presetId}"`);
  const next = structuredClone(crew);
  for (const role of MODEL_ROLES) next.roles[role.id] = { ...next.roles[role.id], model: preset.models[role.id], effort: null };
  return next;
}

export function loadCrew(file = CREW_FILE, options = {}) {
  if (!existsSync(file)) return defaultCrew();
  try {
    return validateCrew(JSON.parse(readFileSync(file, 'utf8')), options).crew;
  } catch {
    return defaultCrew();
  }
}

export function saveCrew(crew, file = CREW_FILE) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(crew, null, 2)}\n`);
}

/** The short model name the run scripts take, and the full id the CLI takes. */
export const MODEL_IDS = { sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5', haiku: 'claude-haiku-5-5' };
