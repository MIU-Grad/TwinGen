// What the Station Builder page shows, worked out from what the agent server sends (agent/server/):
// plain functions, no DOM, so they are tested on their own (model.test.js). The screens draw these;
// the server stays the one source of truth for the crew, the builds and the spec.

// ---------- the crew ----------

/** The crews the page walks through, and which role belongs to which. */
export const GROUPS = [
  { id: 'spec', name: 'Spec extraction crew', summary: 'Talks the station through with you and writes the spec you approve.' },
  { id: 'scene', name: 'Scene crew', summary: 'Builds the 3D station from the approved spec, checks it, and fixes what the review finds.' },
  { id: 'simulation', name: 'Simulation crew', summary: 'Once a line is built, writes its SimPy model, proves it matches the specs and the 3D line, and fixes it; then the Analyst answers your questions with shift experiments, every number computed by code.' },
  { id: 'running', name: 'Running everything', summary: 'Moves the work from one crew member to the next, and keeps the record of every call.' },
];
const GROUP_OF = {
  clarifier: 'spec', specWriter: 'spec', planner: 'scene', builder: 'scene', checks: 'scene', reviewer: 'scene', fixer: 'scene', partEditor: 'scene',
  simModeller: 'simulation', simValidator: 'simulation', simFixer: 'simulation', analyst: 'simulation',
};
const ICON_OF = {
  clarifier: 'message-circle-question-mark', specWriter: 'scroll-text', planner: 'layers', builder: 'hammer', checks: 'shield-check', reviewer: 'scan-eye', fixer: 'wrench', partEditor: 'pencil-ruler', orchestrator: 'workflow',
  simModeller: 'chart-network', simValidator: 'shield-check', simFixer: 'bandage', analyst: 'chart-column',
};
/** The order inside a crew: the one who makes leads, the rest follow the work. */
const SCENE_ORDER = ['builder', 'checks', 'reviewer', 'fixer', 'planner', 'partEditor'];
const SIM_ORDER = ['simModeller', 'simValidator', 'simFixer', 'analyst'];

const PIPELINE = {
  id: 'orchestrator',
  name: 'Pipeline',
  job: 'Plain code in the agent server: clarify, spec, your approval, build, checks, review and fix, with every call in the build’s ledger.',
  built: true,
  local: true,
  note: 'LangGraph replaces it with step 12 (D22); the screens stay.',
};

/** The pipeline as the flow strip shows it. */
export const FLOW = [
  { node: 'clarify', label: 'Clarify', by: 'clarifier' },
  { node: 'spec', label: 'Spec', by: 'specWriter' },
  { node: 'approve', label: 'You approve', by: null, gate: true },
  { node: 'build', label: 'Build', by: 'builder' },
  { node: 'checks', label: 'Checks', by: 'checks' },
  { node: 'review', label: 'Visual review', by: 'reviewer' },
  { node: 'fix', label: 'Fix', by: 'fixer', loopsTo: 'review' },
];

export const PRESET_ICONS = { balanced: 'scale', quality: 'sparkles', budget: 'wallet', mock: 'flask-conical', custom: 'settings-2' };

/** The crew members in page order, each with its group, icon and whether a model runs it. */
export function crewMembers(roles) {
  const members = [...roles, PIPELINE].map((role) => ({
    ...role,
    group: role.id === 'orchestrator' ? 'running' : GROUP_OF[role.id] ?? 'scene',
    icon: ICON_OF[role.id] ?? 'bot',
    llm: Boolean(role.built && !role.local),
  }));
  const rank = (m) => (m.group === 'scene' ? SCENE_ORDER.indexOf(m.id) : m.group === 'simulation' ? SIM_ORDER.indexOf(m.id) : 0);
  return members.sort((a, b) => GROUPS.findIndex((g) => g.id === a.group) - GROUPS.findIndex((g) => g.id === b.group) || rank(a) - rank(b));
}

/**
 * One role's choices as the role card offers them: where it can run, the models (benchmarked
 * only, D17) or saved runs (Mock, D18) it can use, and what the chosen one costs.
 */
export function roleChoices(role, payload) {
  const choice = payload.crew.roles[role.id];
  const onMock = choice.runsOn === 'mock';
  const sets = payload.mockSets[role.id] ?? [];
  const prices = payload.prices?.models ?? {};
  const models = onMock
    ? sets.map((set) => ({ value: set.id, label: set.name }))
    : Object.keys(role.tested ?? {}).map((id) => ({ value: id, label: prices[id]?.name ?? id }));
  const value = onMock ? choice.mock ?? sets[0]?.id ?? null : choice.model;
  const tested = onMock ? null : role.tested?.[choice.model] ?? null;
  const price = prices[choice.model];
  return {
    runsOn: payload.runsOn.map((r) => ({ value: r.id, label: r.available ? r.name : `${r.name} (step 12)`, disabled: !r.available, detail: r.detail })),
    runsOnValue: choice.runsOn,
    models,
    modelValue: value,
    modelLabel: onMock ? 'Saved run' : 'Model',
    price: onMock ? 'Replays a saved run, free' : price ? `$${price.input} in / $${price.output} out` : '',
    tested: tested ? `${tested.result}; ${tested.cost}` : null,
    untested: onMock ? [] : (role.untested ?? []).map((id) => prices[id]?.name ?? id),
    effort: choice.effort,
  };
}

/**
 * How each model looks on the crew page: its tier (1 to 3, drawn as signal bars) and its hue, so a
 * role's model reads at a glance. A model the page doesn't know gets tier 2 and the accent.
 */
const MODEL_LOOKS = {
  haiku: { tier: 1, hue: '#7cc8ff' },
  sonnet: { tier: 2, hue: '#2ee0d4' },
  opus: { tier: 3, hue: '#c3a4ff' },
};
export const REPLAY_HUE = '#a9b6c6';

/** A model's look: { id, tier, hue, short, version, name } from its price entry ("Opus 5.5"). */
export function modelLook(id, prices = {}) {
  const name = prices[id]?.name ?? id ?? '';
  const [short, ...rest] = String(name).split(' ');
  return { id, tier: 2, hue: '#2ee0d4', ...MODEL_LOOKS[id], short: short || String(id), version: rest.join(' '), name };
}

/**
 * Every model the page knows for one role, cheapest tier first, each marked tested (choosable) or
 * not, as the model picker shows them: untested models stay visible but locked (D17).
 */
export function modelLineup(role, payload) {
  const prices = payload.prices?.models ?? {};
  const ids = [...new Set([...Object.keys(prices), ...Object.keys(role.tested ?? {})])];
  return ids.map((id) => ({ ...modelLook(id, prices), tested: Boolean(role.tested?.[id]), proof: role.tested?.[id] ?? null }))
    .sort((a, b) => a.tier - b.tier);
}

/** A crew's members split the way the page draws them: AI agents, plain-code steps, and roles still to come. */
export function crewMakeup(list) {
  return {
    agents: list.filter((m) => m.llm),
    steps: list.filter((m) => m.built && !m.llm),
    later: list.filter((m) => !m.built),
  };
}

/** The crew settings with one role changed, as PUT /crew takes them. */
export function withRole(crew, id, patch) {
  const current = crew.roles[id];
  const next = { ...current, ...patch };
  if (patch.runsOn && patch.runsOn !== current.runsOn && patch.runsOn !== 'mock') next.mock = current.mock ?? null;
  return { ...crew, roles: { ...crew.roles, [id]: next } };
}

// ---------- Mock for the whole crew ----------

/** The roles a model runs (the ones with Runs on, a model and saved runs), from the crew payload. */
const modelRoles = (payload) => payload.roles.filter((role) => role.built && !role.local);

/**
 * The roles that take part in a build. The part editor works on a line that is already built, so
 * running it live beside a saved build is no mismatch.
 */
const buildRoles = (payload) => modelRoles(payload).filter((role) => role.id !== 'partEditor');
/** Whether a saved run is of this scenario: its own id, or (the simulation crew's) `scenario`. */
const ofScenario = (set, scenarioId) => set.id === scenarioId || set.scenario === scenarioId;

/** The saved run a role on Mock replays: its own choice, else the first saved run it has. */
export const mockSetOf = (payload, roleId) => payload.crew.roles[roleId]?.mock ?? payload.mockSets[roleId]?.[0]?.id ?? null;

/**
 * The saved runs the whole crew can replay together, one per recorded station (the Clarifier's
 * saved conversations name them). For each, which roles replay that same station and which fall
 * back to another saved run (the builder and the review only have one each).
 */
export function mockScenarios(payload) {
  const roles = buildRoles(payload);
  return (payload.mockSets.clarifier ?? []).map((set) => {
    const own = roles.filter((role) => (payload.mockSets[role.id] ?? []).some((s) => ofScenario(s, set.id))).map((role) => role.id);
    const rest = roles.filter((role) => !own.includes(role.id) && !set.liveRoles?.includes(role.id));
    // Another saved run of the same kind stands in; a role with none of this kind has no part in it
    // (the review of a line isn't offered yet: the Visual reviewer and Fixer sit a line out).
    const other = rest.filter((role) => sameKind(payload.mockSets[role.id] ?? [], set)).map((role) => ({ role: role.id, name: role.name, set: sameKind(payload.mockSets[role.id], set).name }));
    const none = rest.filter((role) => !sameKind(payload.mockSets[role.id] ?? [], set)).map((role) => ({ role: role.id, name: role.name }));
    return { id: set.id, name: set.name, kind: set.kind ?? 'station', quickOpen: set.quickOpen, own, other, none, complete: other.length === 0 };
  });
}

/**
 * Whether a Mock scenario's saved runs include a real visual review of it, for the page to say
 * plainly: null when the Visual reviewer and the Fixer replay this scenario's own review; else
 * { kind: 'none' | 'other', title, text }. 'none': they were never used on it (a line: its build
 * ends after the code checks and the line check). 'other': they replay another station's review,
 * as an example of what a review looks like.
 */
export function mockReviewNote(scenario) {
  if (!scenario) return null;
  const roles = ['reviewer', 'fixer'];
  if (roles.every((role) => scenario.own.includes(role))) return null;
  const subject = scenario.name.split(/[,(:]/)[0].trim().toLowerCase();
  const other = scenario.other.find((o) => roles.includes(o.role));
  if (other) {
    return {
      kind: 'other',
      title: `No visual review of the ${subject} was saved.`,
      text: `The Visual reviewer and the Fixer were never run on it. On Mock they replay the saved review of another station (“${other.set}”), as an example of what a review looks like: its rounds and pictures are not of this station.`,
    };
  }
  return {
    kind: 'none',
    title: `No visual reviewer or fixer was used in this saved run.`,
    text: `The ${subject} was built and checked by code only (each station's own checks, then the line's whole run). Nobody looked at the pictures and nothing was fixed after the build, so every step shows “Not reviewed”.`,
  };
}

/** A role's saved run for a scenario that has none of its own: one of the same kind (a line's for a line, step 1.4), or null. */
const sameKind = (sets, scenario) => sets.find((s) => (s.kind === 'line') === (scenario?.kind === 'line')) ?? null;

/** Every role on Mock, each replaying the saved run of `scenarioId` (or one of the same kind). */
export function mockAllCrew(payload, scenarioId) {
  const crew = structuredClone(payload.crew);
  const scenario = (payload.mockSets.clarifier ?? []).find((s) => s.id === scenarioId);
  for (const role of modelRoles(payload)) {
    if (scenario?.liveRoles?.includes(role.id)) {
      crew.roles[role.id] = { ...crew.roles[role.id], runsOn: 'subscription', mock: null };
      continue;
    }
    const sets = payload.mockSets[role.id] ?? [];
    // A role with no saved run of this kind still goes on Mock (on its first saved run): it has no
    // part in this scenario (the review of a line), so nothing of it is replayed.
    crew.roles[role.id] = { ...crew.roles[role.id], runsOn: 'mock', mock: (sets.find((s) => ofScenario(s, scenarioId)) ?? sameKind(sets, scenario) ?? sets[0] ?? null)?.id ?? null };
  }
  return crew;
}

/** A preset's models for every role, all of them live again (Runs on: Subscription). */
export function presetCrew(payload, presetId) {
  const preset = payload.presets.find((p) => p.id === presetId);
  const crew = structuredClone(payload.crew);
  for (const role of modelRoles(payload)) {
    crew.roles[role.id] = { ...crew.roles[role.id], runsOn: 'subscription', model: preset?.models[role.id] ?? crew.roles[role.id].model, effort: null };
  }
  return crew;
}

/**
 * How the crew runs: 'mock' when every role replays a saved run, 'live' when none does, 'mixed'
 * otherwise; with the saved run the Clarifier replays (the one the others should match).
 */
export function mockMode(payload) {
  const selected = payload.mockSets.clarifier?.find((s) => s.id === payload.crew.roles.clarifier?.mock);
  const roles = buildRoles(payload).filter((role) => !selected?.liveRoles?.includes(role.id));
  const onMock = roles.filter((role) => payload.crew.roles[role.id]?.runsOn === 'mock');
  const mode = onMock.length === 0 ? 'live' : onMock.length === roles.length ? 'mock' : 'mixed';
  return { mode, scenario: mode === 'live' ? null : mockSetOf(payload, 'clarifier'), onMock: onMock.map((role) => role.id) };
}

/**
 * What goes wrong with the crew's saved runs as they are set: each { roles, text }. The case that
 * fails for sure is a Spec writer replaying a spec for another station than the brief: its checks
 * then find the brief's numbers missing (unit interval, footprint, product size) and it can't be
 * approved.
 */
export function mockProblems(payload) {
  const { mode, onMock } = mockMode(payload);
  if (mode === 'live') return [];
  const problems = [];
  const name = (roleId, setId) => (payload.mockSets[roleId] ?? []).find((s) => s.id === setId)?.name ?? setId;
  const clarifierMock = onMock.includes('clarifier');
  const writerMock = onMock.includes('specWriter');
  if (clarifierMock && writerMock && mockSetOf(payload, 'clarifier') !== mockSetOf(payload, 'specWriter')) {
    problems.push({ roles: ['specWriter'], text: `The Clarifier replays “${name('clarifier', mockSetOf(payload, 'clarifier'))}” but the Spec writer replays “${name('specWriter', mockSetOf(payload, 'specWriter'))}”: the spec won’t match the brief, so its checks will fail and it can’t be approved.` });
  } else if (writerMock && !clarifierMock) {
    problems.push({ roles: ['specWriter'], text: 'The Spec writer is on Mock but the Clarifier is live: the saved spec won’t match your brief, so its checks will fail and it can’t be approved.' });
  }
  if (mode === 'mixed') {
    const live = buildRoles(payload).filter((role) => !onMock.includes(role.id)).map((role) => role.name);
    problems.push({ roles: buildRoles(payload).filter((role) => !onMock.includes(role.id)).map((role) => role.id), text: `Changed by hand: ${live.join(', ')} ${live.length === 1 ? 'runs' : 'run'} live while the rest replay saved runs.` });
  }
  return problems;
}

/** Why a role on the subscription could not run right now, or null. */
export function sandboxProblem(health) {
  if (!health) return null;
  if (!health.docker) return 'Docker is not running';
  if (!health.image) return health.imageBuilding ? 'The sandbox image is being built' : 'The sandbox image is not built';
  if (!health.token) return 'Not signed in';
  return null;
}

const WAITING_ROLE = { clarifier: 'Clarifier', specWriter: 'Spec writer' };

/**
 * What the working views say while a step waits for the sandbox image (the server's
 * busy.preparing): Docker rebuilds it after the project's packages change, which takes minutes.
 * Null when nothing waits for it.
 */
export function preparingNote(build) {
  if (!build?.busy?.preparing) return null;
  const who = WAITING_ROLE[build.busy.role] ?? 'agent';
  return {
    title: 'Preparing the sandbox',
    lede: `Docker is updating the sandbox the ${who} runs in. That happens once after the project's packages change and takes a few minutes; the ${who} starts as soon as it is ready.`,
    lines: ['Docker is updating the sandbox', 'Once after a package change, a few minutes', `The ${who} starts as soon as it is ready`],
  };
}

// ---------- the spec being written (the Documents step's writing screen) ----------

const clockOf = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
/** Repair rounds the writers allow (agent/spec-writer/writer.mjs MAX_REPAIRS). */
const REPAIR_ROUNDS = 3;

/**
 * The server's writing progress (pipeline.mjs writingProgress) as checklist rows: each document
 * with its status, what it is doing in words, how long it took, and the problems being fixed.
 */
export function writingRows(progress) {
  return (progress?.items ?? []).map((item) => {
    const took = item.startedAt && item.endedAt ? clockOf(Date.parse(item.endedAt) - Date.parse(item.startedAt)) : null;
    const label = {
      writing: 'The model is writing it',
      checking: 'Plain code is checking it',
      repairing: `The checks found ${item.problems} problem${item.problems === 1 ? '' : 's'}: the model is fixing ${item.problems === 1 ? 'it' : 'them'} (round ${item.rounds} of ${REPAIR_ROUNDS})`,
    }[item.status] ?? null;
    return { ...item, took, label, found: item.found ?? [] };
  });
}

/** What the writing screen's status line says now, and how long a station has taken so far. */
export function writingNow(progress) {
  const rows = writingRows(progress);
  const active = rows.find((row) => ['writing', 'checking', 'repairing'].includes(row.status));
  const stations = rows.filter((row) => !['Line', 'Layout'].includes(row.key));
  const place = stations.indexOf(active) >= 0 && stations.length > 1 ? ` (${stations.indexOf(active) + 1} of ${stations.length} stations)` : '';
  const what = !active ? null : active.key === 'Line' ? 'the line spec' : active.key === 'Layout' ? 'the line on the floor' : `${active.code} ${active.name}`;
  const text = !active
    ? (rows.length && rows.every((row) => row.status === 'done') ? 'Every document is written' : 'Starting')
    : active.status === 'writing' ? `Writing ${what}${place}`
      : active.status === 'checking' ? `Checking ${what}${place}`
        : `Fixing ${active.problems} problem${active.problems === 1 ? '' : 's'} in ${what}${place}`;
  const done = stations.filter((row) => row.status === 'done' && row.startedAt && row.endedAt);
  const average = done.length ? done.reduce((sum, row) => sum + Date.parse(row.endedAt) - Date.parse(row.startedAt), 0) / done.length : null;
  const typical = average && stations.length > 1 ? `A station has taken about ${clockOf(average)} so far` : null;
  return { text, typical, active };
}

// ---------- a line build (step 1.4) ----------
// A line is built one step at a time: the product, each station, then the line the program joins
// (agent/server/line-build.mjs). The record's steps carry each one's status, times and result.

/** What one finished (or skipped) step of a line build came to, in a line. */
function stepOutcome(step) {
  const result = step.result ?? {};
  if (step.status === 'stopped') return 'Stopped';
  if (step.status === 'skipped' || (result.why && !result.report)) return result.why ?? 'Not built';
  if (step.key === 'product') {
    const report = result.report;
    if (!report) return 'No product check report';
    return report.passed ? `Checked: ${report.stages.length} stages made, named and disposed` : `The product check found ${report.problems.length} problem${report.problems.length === 1 ? '' : 's'}`;
  }
  if (step.key === 'line') {
    const run = result.report?.line;
    if (result.report?.error) return `The line didn't open: ${result.report.error}`;
    if (run?.finished) return `Ran the whole run: ${run.completed} of ${run.runSize} done${run.rejected ? `, ${run.rejected} rejected` : ''} within ${run.seconds} s`;
    if (run) return `The run didn't finish in ${run.seconds} s: ${run.completed} of ${run.runSize} done`;
    return result.report?.passed ? 'The line passed its checks' : 'The line check found problems';
  }
  const c = criteriaOf(result.report);
  if (!result.report) return 'No verify report';
  const problems = result.report.problems?.length ?? 0;
  return `${c.passed} of ${c.code.length} code criteria pass${problems ? `, ${problems} check problem${problems === 1 ? '' : 's'}` : ''}`;
}

/**
 * What a step's visual review came to (step 1.6), in the page's words, or null when it has none:
 * { status, text }. Each built station is reviewed after its build, the whole line after its check.
 */
export function reviewOutcome(review) {
  if (!review) return null;
  const rounds = review.end?.fixRounds ?? Math.max(0, (review.rounds?.length ?? 1) - 1);
  const fixes = `${rounds} fix round${rounds === 1 ? '' : 's'}`;
  const text = {
    running: review.rounds?.length ? `Being reviewed: ${review.rounds.length} round${review.rounds.length === 1 ? '' : 's'} judged` : 'Being reviewed: taking the screenshots',
    accepted: rounds ? `Review accepted after ${fixes}` : 'Review accepted as built',
    handedOver: `Review not accepted after ${fixes}: built, with the review's findings`,
    failed: review.why ?? 'The review stopped early',
    stopped: 'Review stopped',
    skipped: `Not reviewed: ${review.why ?? 'no reviewer'}`,
  }[review.status];
  return text ? { status: review.status, text } : null;
}

/** A line build's steps for the page: each with how long it took, what it came to and its review. */
export function lineBuildRows(record) {
  return (record?.steps ?? []).map((step) => ({
    ...step,
    took: step.startedAt && step.finishedAt ? clockOf(Date.parse(step.finishedAt) - Date.parse(step.startedAt)) : null,
    outcome: ['waiting', 'running'].includes(step.status) ? null : stepOutcome(step),
    reviewed: reviewOutcome(step.review),
  }));
}

// ---------- the line's simulation (simulation crew, batch 5) ----------
// After the line passes, the build models it: params.json, the 3D line's own run, then the Sim
// modeller → Sim validator → Sim fixer loop (record.sim; agent/server/line-build.mjs simulate).

const SIM_PHASES = {
  params: 'writing params.json from the specs',
  recording: 'the 3D line records its own run',
  modelling: 'the Sim modeller is writing model.py',
  validating: 'the Sim validator is running the model five times',
  fixing: 'the Sim fixer is correcting model.py',
};

/**
 * What a line's simulation came to, in the page's words, or null before the build has one:
 * { status, text, rounds, fixRounds, shift, problems, warnings, conformance }.
 * `shift`: the shift run's output, units out and rejected, when it ran.
 */
export function simOutcome(sim) {
  if (!sim) return null;
  const rounds = sim.rounds?.length ?? 0;
  const fixRounds = Math.max(0, rounds - 1);
  const fixes = `${fixRounds} fix round${fixRounds === 1 ? '' : 's'}`;
  const validation = sim.validation;
  const shiftRun = validation?.runs?.shift ?? null;
  const text = {
    waiting: 'Waits for the line to pass',
    running: sim.phase ? `Modelling: ${SIM_PHASES[sim.phase] ?? sim.phase}${sim.phase === 'fixing' || (sim.phase === 'validating' && sim.round) ? ` (round ${sim.round} of 2)` : ''}` : 'Modelling',
    accepted: fixRounds ? `Model accepted after ${fixes}` : 'Model accepted first time',
    needsAttention: `Needs attention: ${validation?.problems?.length ?? 0} problem${validation?.problems?.length === 1 ? '' : 's'} left after ${fixes}`,
    failed: sim.why ?? 'The simulation stopped early',
    stopped: 'Simulation stopped',
    skipped: `Not modelled: ${sim.why ?? 'no Sim modeller'}`,
  }[sim.status] ?? sim.status;
  return {
    status: sim.status,
    text,
    rounds,
    fixRounds,
    shift: shiftRun ? { out: shiftRun.exited, rejected: shiftRun.rejected, hours: sim.params?.shift?.lengthHours ?? null, target: sim.params?.target?.perShift ?? null } : null,
    problems: validation?.problems ?? [],
    warnings: validation?.warnings ?? [],
    conformance: validation?.conformance ?? null,
  };
}

/** Whether the line can be modelled again (LineBuild.simRefusal, but for the crew, which the server checks). */
export function lineSimAgain(record) {
  if (record?.kind !== 'line' || record.status === 'running' || !record.sim) return false;
  return record.steps?.at(-1)?.status === 'passed';
}

/** The line build's status line, and the step at work. */
export function lineBuildNow(record) {
  const steps = record?.steps ?? [];
  if (record?.sim?.status === 'running') {
    return { text: `Simulation: ${SIM_PHASES[record.sim.phase] ?? 'modelling the line'}`, active: null, index: steps.length, done: steps.length, total: steps.length, reviewing: false, simulating: true };
  }
  // At work: a step being built, or a built one being reviewed (its review running).
  const index = steps.findIndex((step) => step.status === 'running' || step.review?.status === 'running');
  const active = index >= 0 ? steps[index] : null;
  const reviewing = active?.status !== 'running' && active?.review?.status === 'running';
  const failed = steps.filter((step) => step.status === 'failed');
  let text;
  if (reviewing) text = `Reviewing ${active.key === 'line' ? 'the whole line' : `${active.code} ${active.name}`} (${index + 1} of ${steps.length})`;
  else if (active) {
    const what = active.key === 'product' ? `the product, ${active.name}` : active.key === 'line' ? 'the line: joining the stations and running it' : `${active.code} ${active.name}`;
    text = `${active.key === 'line' ? 'Checking' : 'Building'} ${what} (${index + 1} of ${steps.length})`;
  } else if (record?.status === 'passed') text = 'The line is built: every step passed';
  else if (record?.status === 'stopped') text = 'The build was stopped';
  else if (record?.status === 'failed') text = failed.length ? `Built with problems in ${failed.map((step) => step.code).join(', ')}` : 'The build stopped early';
  else text = 'Starting';
  const done = steps.filter((step) => step.status === 'passed' || step.status === 'failed').length;
  return { text, active, index, done, total: steps.length, reviewing, simulating: false };
}

/**
 * Whether step `key`'s review can run again (LineBuild.reviewRefusal, but for the crew, which the
 * server checks): a station or the line that was built and whose review was not accepted, of a
 * live build that has ended.
 */
export function lineReviewable(record, key) {
  if (record?.kind !== 'line' || record.status === 'running' || record.runsOn === 'mock' || key === 'product') return false;
  const step = record.steps?.find((item) => item.key === key);
  return Boolean(step && step.status === 'passed' && step.review && step.review.status !== 'accepted');
}

/**
 * Whether step `key` of a line build can be tried again, as the server decides it
 * (LineBuild.retryRefusal): a failed or stopped step of a live build that has ended, and past the
 * product only once the product passed.
 */
export function lineRetryable(record, key) {
  if (record?.kind !== 'line' || record.status === 'running' || record.runsOn === 'mock') return false;
  const step = record.steps?.find((item) => item.key === key);
  if (!step || !['failed', 'stopped'].includes(step.status)) return false;
  return key === 'product' || record.steps[0].status === 'passed';
}

/**
 * What a try of step `key` runs (LineBuild.retryPlan): it, the later steps that never ran because
 * of it, then the line check. `paid`: the Builder runs among them (the product and stations).
 */
export function lineRetryPlan(record, key) {
  const steps = record?.steps ?? [];
  const index = steps.findIndex((step) => step.key === key);
  const last = steps.length - 1;
  const plan = steps.filter((step, i) => i === index || i === last || (i > index && ['skipped', 'stopped', 'waiting'].includes(step.status)));
  return { steps: plan, paid: plan.filter((step) => step.key !== 'line') };
}

/** The question asked before a paid try (a free one, the line check alone, isn't asked about). */
export function lineRetryQuestion(record, key) {
  const { paid } = lineRetryPlan(record, key);
  if (!paid.length) return null;
  const step = record.steps.find((item) => item.key === key);
  const what = paid.map((item) => (item.key === 'product' ? 'the product' : item.code)).join(', ');
  const spent = step.costUsd || step.earlierCostUsd ? ` Its last try cost $${((step.costUsd ?? 0) + (step.earlierCostUsd ?? 0)).toFixed(2)}.` : '';
  return `Build ${what} again? ${paid.length === 1 ? 'It is a new Builder run' : `They are ${paid.length} new Builder runs, one after another`} in the sandbox, about ${paid.length === 1 && key !== 'product' ? '25–35' : `${paid.length * 25}–${paid.length * 35}`} minutes, paid.${spent}`
    + ' The earlier files are kept in the earlier run\'s record. The line is checked again after it.';
}

// ---------- the brief (clarifier) ----------

/** The conversation for the thread: what you wrote and what the clarifier replied. */
export function clarifierThread(clarifier) {
  return clarifier.log.flatMap((entry) => [
    { from: 'you', text: entry.user },
    { from: 'clarifier', text: entry.turn?.reply ?? '' },
  ]);
}

/** The last reply of the clarifier, or null before the first one. */
export const lastTurn = (clarifier) => clarifier.log.at(-1)?.turn ?? null;

// ---------- topics of a line brief (D42) ----------
// A brief is a line: 8 line topics (station '') and 14 topics per station, so a topic id like
// 'cycleTime' repeats once per station. Everything below keys a topic by id and station together,
// the way the clarifier does (agent/clarifier/brief.mjs topicKey).

/** One topic's key: 'layout' for a line topic, 'st2/cycleTime' for a station's. */
export const topicKey = (id, station = '') => (station ? `${station}/${id}` : id);

/** The brief's stations by id ({ id, code, name }), in line order. */
export const stationsOf = (brief) => new Map((brief?.stations ?? []).map((s) => [s.id, s]));

/** How the page names a station: "ST2 Oven", or the code or name alone when that is all it has. */
export const stationLabel = (station) => [station?.code, station?.name].filter(Boolean).join(' ') || station?.id || '';

/**
 * A topic's title as the page shows it. In a line of several stations a station topic says
 * which station it belongs to ("ST2 Oven · Cycle time"); a line of one needs no prefix.
 */
export function topicTitle(brief, titles, id, station = '') {
  const title = titles?.[id] ?? id;
  const stations = stationsOf(brief);
  if (!station || stations.size <= 1) return title;
  return `${stationLabel(stations.get(station) ?? { id: station })} · ${title}`;
}

/** The most questions the clarifier may ask this line: 10, and 3 more per extra station (D42). */
export const questionLimit = (brief) => 10 + 3 * Math.max(0, (brief?.stations?.length ?? 1) - 1);

/**
 * Every question asked so far, one per topic of one station (the latest wording), in the order
 * first asked. A question is open while the last reply still asks it; the others show the brief's value.
 */
export function questionsOf(clarifier) {
  const brief = clarifier.brief;
  const topics = new Map((brief?.topics ?? []).map((topic) => [topicKey(topic.id, topic.station), topic]));
  const keyOf = (q) => topicKey(q.topic, q.station);
  const last = lastTurn(clarifier);
  const stillAsked = new Set(['questions', 'answer', 'redirect'].includes(last?.kind) ? (last.questions ?? []).map(keyOf) : []);
  const byTopic = new Map();
  clarifier.log.forEach((entry) => (entry.turn?.questions ?? []).forEach((q) => byTopic.set(keyOf(q), q)));
  return [...byTopic.entries()].map(([key, q]) => {
    const topic = topics.get(key);
    const open = stillAsked.has(key) || !topic || topic.source === 'open';
    return {
      id: key,
      topic: q.topic,
      station: q.station ?? '',
      title: topicTitle(brief, clarifier.topicTitles, q.topic, q.station),
      text: q.question,
      defaultLabel: q.default,
      answered: !open,
      answer: open ? null : topic.value,
      by: topic?.source === 'accepted' ? 'default' : topic?.source ?? null,
    };
  });
}

/** One message from the answers given on the cards, so a whole turn costs one reply. */
export function answersMessage(questions, answers) {
  const lines = questions.filter((q) => answers[q.id]).map((q) => {
    const a = answers[q.id];
    return a.byDefault ? `- ${q.title}: your default is fine (${q.defaultLabel}).` : `- ${q.title}: ${a.text}`;
  });
  return lines.length === 1 ? lines[0].slice(2) : lines.join('\n');
}

/** The brief's topics by where their value came from, for the progress bar. */
export function topicCounts(brief) {
  const counts = { user: 0, accepted: 0, assumed: 0, open: 0 };
  (brief?.topics ?? []).forEach((topic) => { counts[topic.source] = (counts[topic.source] ?? 0) + 1; });
  return { ...counts, total: brief?.topics?.length ?? 0, settled: (brief?.topics?.length ?? 0) - counts.open };
}

// ---------- where the work has got ----------

/** 2 Brief, 3 Documents (the brief is confirmed), 4 Build (the spec is approved). */
export function reachOf(build) {
  if (!build) return 2;
  if (build.simulation?.ready) return 5;
  if (build.spec?.current?.meta?.status === 'approved') return 4;
  if (build.clarifier?.done) return 3;
  return 2;
}

/** The station the builder wrote (a replay names the saved one), once the build has finished. */
export function builtStation(build) {
  const b = build?.build;
  return b && ['passed', 'failed'].includes(b.status) ? b.station : null;
}

// ---------- the spec (station spec, D27) ----------

const kpi = (spec, id) => spec.kpis?.find((k) => k.id === id)?.target ?? null;

/**
 * The time per unit the station is held to. Specs name the figure in their own words, so: the
 * cycle-time KPI, else the unit-interval acceptance criterion, else any KPI given in seconds.
 */
export function cycleOf(spec) {
  return kpi(spec, 'cycleTime')
    ?? spec.acceptance?.find((a) => a.check?.kind === 'unitInterval')?.check.target
    ?? spec.kpis?.find((k) => k.unit === 's')?.target
    ?? null;
}

/** Units per hour: the throughput KPI, else worked out from the time per unit. */
function perHourOf(spec) {
  const given = kpi(spec, 'throughput') ?? spec.kpis?.find((k) => k.unit === '1/h')?.target ?? null;
  const cycle = cycleOf(spec);
  return given ?? (cycle ? Math.round(3600 / cycle) : null);
}

/** The spec's headline figures. */
export function specNumbers(spec) {
  const equipment = (spec.equipment ?? []).filter((e) => e.kind !== 'floor');
  const [w, d] = spec.layout?.footprint?.size ?? [];
  return {
    perHour: perHourOf(spec),
    cycle: cycleOf(spec),
    equipment: equipment.length,
    custom: equipment.filter((e) => !e.kit).length,
    footprint: w && d ? `${round(w, 1)} × ${round(d, 1)}` : null,
    maxHeight: spec.layout?.maxHeight ?? null,
  };
}

const round = (v, digits = 2) => Math.round(v * 10 ** digits) / 10 ** digits;

/**
 * The process as a timeline: each step's start and length in the cycle. Steps marked `onlyFor`
 * are branches (another path), so they sit outside the cycle's running time.
 */
export function timelineOf(spec) {
  const steps = spec.process?.steps ?? [];
  let at = 0;
  const rows = steps.map((step, index) => {
    const duration = Number(step.duration) || 0;
    const branch = Boolean(step.onlyFor);
    const row = { index, id: step.id, name: step.name, phase: step.phase, state: step.state, duration, start: branch ? null : at, branch, onlyFor: step.onlyFor ?? null, equipment: step.equipment ?? [] };
    if (!branch) at += duration;
    return row;
  });
  return { rows, total: round(at), cycle: cycleOf(spec) };
}

/** One line of a change ("label: before → after", "Added: …", "Removed: …") as table cells. */
export function changeRow(line) {
  const text = String(line);
  let m = /^Added: (.*?)(?: = (.*))?$/.exec(text);
  if (m) return { op: 'add', label: m[1], from: '', value: m[2] ?? '' };
  m = /^Removed: (.*?)(?: \(was (.*)\))?$/.exec(text);
  if (m) return { op: 'remove', label: m[1], from: m[2] ?? '', value: '' };
  m = /^(.*?): (.*) → (.*)$/.exec(text);
  if (m) return { op: 'replace', label: m[1], from: m[2], value: m[3] };
  return { op: 'replace', label: text, from: '', value: '' };
}

/** The spec writer's side of the change conversation, for the thread. */
export function specThread(spec) {
  const items = spec.message ? [{ from: 'specWriter', text: spec.message }] : [];
  for (const entry of spec.thread ?? []) {
    items.push({ from: 'you', text: entry.request });
    const outcome = entry.outcome === 'accepted' ? ` (applied as revision ${entry.revision})` : entry.outcome === 'rejected' ? ' (discarded)' : '';
    items.push({ from: 'specWriter', text: `${entry.message ?? ''}${outcome}` });
  }
  return items;
}

/** The revision before the current one, for Undo, or null. */
export function previousRevision(spec) {
  const current = spec.current?.meta?.revision;
  const earlier = (spec.history ?? []).map((h) => h.revision).filter((r) => r < current);
  return earlier.length ? Math.max(...earlier) : null;
}

// ---------- the build and the review ----------

const STAGE_ORDER = ['clarify', 'spec', 'approve', 'build', 'checks', 'review', 'fix', 'done'];

/** Which node of the pipeline the build is at. */
export function nodeOf(build) {
  const b = build.build;
  const r = build.review;
  if (!b || b.status === 'running' || b.status === 'stopped') return 'build';
  if (!r) return 'checks';
  if (r.status === 'running') return r.rounds?.some((round) => round.fix) || r.rounds?.length > 1 ? 'fix' : 'review';
  if (r.status === 'stopped') return 'review';
  return 'done';
}

export const nodeIndex = (node) => STAGE_ORDER.indexOf(node);

/** The builder's work in steps, lit from what it has done so far (its transcript's events). */
export const BUILD_STEPS = [
  ['read', 'book-open', 'Reading the handbook and the spec', 'The kit’s building blocks, the example stations, the approved spec'],
  ['write', 'pencil-ruler', 'Writing the station code', 'Its own folder in src/station/generated/, on top of the kit'],
  ['verify', 'shield-check', 'Running the automatic checks', 'npm run verify: screenshots, scene checks and the code criteria'],
  ['notes', 'scroll-text', 'Writing its notes', 'What it built, what it found unclear in the spec or the handbook'],
];

export function buildProgress(events = []) {
  let at = 0;
  for (const event of events) {
    const text = String(event.text ?? '');
    if (/NOTES\.md/.test(text) && /^(Wrote|Edited)/.test(text)) at = Math.max(at, 3);
    else if (/npm run verify|verify-station/.test(text)) at = Math.max(at, 2);
    else if (/^(Wrote|Edited) /.test(text)) at = Math.max(at, 1);
  }
  const finished = events.some((event) => event.kind === 'result');
  return { at, finished, last: [...events].reverse().find((event) => event.kind !== 'result') ?? null };
}

/** The code criteria and the ones left to the visual reviewer, from the verify report. */
export function criteriaOf(report) {
  const all = report?.criteria ?? [];
  const code = all.filter((c) => c.checkedBy !== 'reviewer');
  return {
    code,
    reviewer: all.filter((c) => c.checkedBy === 'reviewer'),
    passed: code.filter((c) => c.result === 'pass').length,
    failed: code.filter((c) => c.result === 'fail').length,
  };
}

/** Every problem of one review round, with its screenshots' files. */
export function roundProblems(round) {
  const review = round.review;
  if (!review) return [];
  const shot = (name) => round.shots?.[name] ?? round.shots?.[String(name).replace(/^shots\//, '')] ?? null;
  const fromCriteria = (review.criteria ?? []).flatMap((c) => (c.problems ?? []).map((p) => ({ ...p, criterion: c.id })));
  return [...fromCriteria, ...(review.otherProblems ?? []).map((p) => ({ ...p, criterion: null }))].map((p) => ({
    ...p,
    files: (p.screenshots ?? []).map((name) => ({ name, file: shot(name) })).filter((s) => s.file),
  }));
}

/** Seconds as m:ss. */
export function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---------- reading the brief and the spec ----------

/** A station's 14 topics in four groups, so each station reads as a few short sections (D33's checklist). */
export const TOPIC_GROUPS = [
  { id: 'station', name: 'The station', icon: 'factory', topics: ['purpose', 'product', 'parts', 'space'] },
  { id: 'work', name: 'How it works', icon: 'workflow', topics: ['operations', 'handling', 'tooling', 'transport', 'supply'] },
  { id: 'quality', name: 'Speed and quality', icon: 'gauge', topics: ['cycleTime', 'outcomes', 'kpis', 'mustShow', 'variation'] },
  { id: 'around', name: 'Looks and surroundings', icon: 'layers', topics: ['looks', 'controls', 'neighbours'] },
];

/** The line's 8 topics (D42) in two groups. */
export const LINE_TOPIC_GROUPS = [
  { id: 'what', name: 'What the line makes', icon: 'box', topics: ['stations', 'product', 'stages', 'runSize'] },
  { id: 'where', name: 'Layout and belts', icon: 'layout-grid', topics: ['layout', 'floor', 'transfer', 'looks'] },
];

/** Where a topic's value came from, as the page names it. */
export const SOURCES = {
  user: { label: 'From you', short: 'You' },
  accepted: { label: 'Defaults you took', short: 'Default' },
  assumed: { label: 'Assumed', short: 'Assumed' },
  open: { label: 'Still open', short: 'Open' },
};

/**
 * Topics in their groups, each with its title; a topic the groups don't name goes in the last
 * group, so a new checklist topic still shows. `filter` keeps one source only. Pass the topics of
 * one part of the brief (the line, or one station): ids repeat across stations.
 */
export function topicGroups(brief, titles = {}, filter = 'all', { topics = brief?.topics ?? [], groups = TOPIC_GROUPS } = {}) {
  const named = new Set(groups.flatMap((g) => g.topics));
  const byId = new Map(topics.map((t) => [t.id, t]));
  const item = (t) => ({ id: topicKey(t.id, t.station), title: titles[t.id] ?? t.id, value: t.value ?? '', source: t.source });
  return groups.map((group, i) => {
    const ids = [...group.topics, ...(i === groups.length - 1 ? topics.map((t) => t.id).filter((id) => !named.has(id)) : [])];
    const items = ids.map((id) => byId.get(id)).filter(Boolean).map(item).filter((t) => filter === 'all' || t.source === filter);
    return { ...group, items };
  }).filter((g) => g.items.length);
}

/**
 * The brief as the page reads it: the line first, then one part per station in line order, each
 * with its topics in groups, its own counts and a one-line lede; `code`/`stationName` are the station's
 * code and bare name (null for the line). A station the topics name but the list doesn't
 * still gets a part, so no topic is ever hidden. An empty part (all filtered away) is dropped.
 */
export function briefSections(brief, titles = {}, filter = 'all') {
  const topics = brief?.topics ?? [];
  const stations = stationsOf(brief);
  const ids = [...stations.keys(), ...new Set(topics.map((t) => t.station).filter((id) => id && !stations.has(id)))];
  // `lede` is the one line that says what the part is about: the product for the line, what it does for a station.
  const valueOf = (own, id) => own.find((t) => t.id === id)?.value ?? '';
  const part = (id, info, own, groups, ledeTopic) => ({
    id, ...info, lede: valueOf(own, ledeTopic), counts: topicCounts({ topics: own }), groups: topicGroups(brief, titles, filter, { topics: own, groups }),
  });
  const line = topics.filter((t) => !t.station);
  return [
    part('line', { name: ids.length > 1 ? 'The line' : 'The line (one station)', code: null, stationName: null, icon: 'route' }, line, LINE_TOPIC_GROUPS, 'product'),
    ...ids.map((id) => {
      const station = stations.get(id) ?? { id };
      const info = { name: stationLabel(station), code: station.code ?? id.toUpperCase(), stationName: station.name ?? null, icon: 'factory' };
      return part(id, info, topics.filter((t) => t.station === id), TOPIC_GROUPS, 'purpose');
    }),
  ].filter((p) => p.groups.length);
}

/** Every topic of the brief as one flat list for the topic map: key, short title, section. */
export function topicCells(brief, titles = {}) {
  const stations = stationsOf(brief);
  return (brief?.topics ?? []).map((t) => ({
    key: topicKey(t.id, t.station),
    station: t.station ?? '',
    code: t.station ? stations.get(t.station)?.code ?? t.station : 'Line',
    title: titles[t.id] ?? t.id,
    fullTitle: topicTitle(brief, titles, t.id, t.station),
    source: t.source,
  }));
}

/**
 * What the Clarifier says around its questions, without the numbered list that repeats them
 * (the question cards show those). Falls back to the whole reply when it has no list.
 */
export function replyIntro(text) {
  const blocks = String(text ?? '').trim().split(/\n\s*\n/).filter((b) => b.trim());
  const isList = (block) => block.split('\n').map((l) => l.trim()).filter(Boolean).every((l) => /^(\d+[.)]|[-*•])\s+/.test(l));
  const first = blocks.findIndex(isList);
  if (first < 0) return { before: blocks, after: [] };
  return { before: blocks.slice(0, first), after: blocks.slice(first).filter((b) => !isList(b)) };
}

/** The spec's sections, as the guesses name them first ("Process › Steps › …"). */
const GUESS_SECTIONS = {
  Process: 'workflow', Equipment: 'wrench', Products: 'box', Layout: 'layout-grid', States: 'gauge', Connections: 'chart-network',
  KPIs: 'chart-column', Acceptance: 'shield-check', Simulation: 'flask-conical',
};
/** Field names at the end of a reference; the part before them is what the guess is about. */
const FIELD_WORDS = new Set(['Duration', 'Target', 'Looks', 'Details', 'Grip width', 'Start', 'End', 'Position', 'Size', 'Parts']);

/** One reference ("Products › Smart thermostat › Parts › Lid › Looks") as the thing it is about ("Lid"). */
export function guessSubject(label) {
  const parts = String(label).split('›').map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? '';
  const rest = parts.slice(1);
  while (rest.length > 1 && FIELD_WORDS.has(rest.at(-1))) rest.pop();
  return rest.at(-1);
}

/** The Spec writer's guesses, each with its section and the few things it is about. */
export function guessesOf(assumptions = []) {
  return assumptions.map((g, index) => {
    const labels = g.refLabels ?? [];
    const section = String(labels[0] ?? '').split('›')[0].trim() || 'Other';
    const subjects = [...new Set(labels.map(guessSubject).filter(Boolean))];
    return { index, section, icon: GUESS_SECTIONS[section] ?? 'lightbulb', subjects, text: g.text, confirmed: Boolean(g.confirmed) };
  });
}

/** The sections the guesses fall in, with their counts, in the spec's order. */
export function guessSections(guesses) {
  const order = Object.keys(GUESS_SECTIONS);
  const counts = new Map();
  guesses.forEach((g) => counts.set(g.section, (counts.get(g.section) ?? 0) + 1));
  return [...counts.entries()].map(([name, count]) => ({ name, count, icon: GUESS_SECTIONS[name] ?? 'lightbulb' }))
    .sort((a, b) => (order.indexOf(a.name) + 1 || 99) - (order.indexOf(b.name) + 1 || 99));
}

/**
 * The layout as the top view draws it, in metres (x right, z towards the operator): the floor,
 * every piece of equipment numbered left to right, and a marker for each that never sits on
 * another one (`radius` is a marker's size in metres). Big pieces come first so small ones are
 * drawn on top; overhead ones (gantries) are only outlined.
 */
export function layoutPlan(spec, { radius = 0.12 } = {}) {
  const fp = spec.layout?.footprint ?? {};
  const [cx, cz] = fp.center ?? [0, 0];
  const [fw, fd] = fp.size ?? [4, 3];
  const floor = { x0: cx - fw / 2, z0: cz - fd / 2, w: fw, d: fd };
  const raw = (spec.equipment ?? []).filter((e) => e.kind !== 'floor' && Array.isArray(e.position) && Array.isArray(e.size));
  const items = raw.map((e) => {
    const [x, , z] = e.position;
    const [w, hgt, d] = e.size;
    const overhead = /gantry/i.test(`${e.kind ?? ''} ${e.kit ?? ''}`);
    return { id: e.id ?? e.name, name: e.name, kit: e.kit ?? null, x, z, w, d, height: hgt, overhead, area: w * d };
  }).sort((a, b) => a.x - b.x || a.z - b.z).map((it, i) => ({ ...it, n: i + 1 }));

  // Markers start on their piece and are pushed apart until none overlaps (a few dozen passes).
  const markers = items.map((it) => ({ n: it.n, x: it.x, z: it.z, ox: it.x, oz: it.z }));
  const min = radius * 2.3;
  const clamp = (m) => {
    m.x = Math.min(floor.x0 + floor.w - radius, Math.max(floor.x0 + radius, m.x));
    m.z = Math.min(floor.z0 + floor.d - radius, Math.max(floor.z0 + radius, m.z));
  };
  markers.forEach(clamp);
  for (let pass = 0; pass < 80; pass += 1) {
    let moved = false;
    for (let i = 0; i < markers.length; i += 1) {
      for (let j = i + 1; j < markers.length; j += 1) {
        const a = markers[i];
        const b = markers[j];
        let dx = b.x - a.x;
        let dz = b.z - a.z;
        let dist = Math.hypot(dx, dz);
        if (dist >= min) continue;
        if (dist < 1e-6) { dx = (j - i) % 2 ? 1 : -1; dz = 0.37; dist = Math.hypot(dx, dz); }
        const push = (min - dist) / 2 + 1e-4;
        a.x -= (dx / dist) * push; a.z -= (dz / dist) * push;
        b.x += (dx / dist) * push; b.z += (dz / dist) * push;
        clamp(a); clamp(b);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const byN = new Map(markers.map((m) => [m.n, m]));
  const ports = spec.layout?.ports ?? {};
  const at = (p) => (Array.isArray(p?.at) ? { x: p.at[0], z: p.at[2] } : null);
  const edge = (p) => (Array.isArray(p?.edge) ? { x: p.edge[0], z: p.edge[2] } : at(p));
  return {
    floor,
    items: items.map((it) => ({ ...it, marker: { x: byN.get(it.n).x, z: byN.get(it.n).z, moved: Math.hypot(byN.get(it.n).x - it.x, byN.get(it.n).z - it.z) > radius * 0.6 } })),
    drawOrder: [...items].sort((a, b) => Number(a.overhead) - Number(b.overhead) || b.area - a.area).map((it) => it.n),
    zones: (spec.layout?.zones ?? []).map((z) => ({ name: z.name, x0: z.x[0], z0: z.z[0], w: z.x[1] - z.x[0], d: z.z[1] - z.z[0] })),
    input: at(ports.input) && { at: at(ports.input), edge: edge(ports.input) },
    output: at(ports.output) && { at: at(ports.output), edge: edge(ports.output) },
  };
}

/** The process steps grouped by phase, each group with its running time. */
export function phasesOf(timeline) {
  const groups = [];
  for (const row of timeline.rows) {
    const name = row.phase || 'steps';
    let group = groups.at(-1);
    if (!group || group.name !== name) { group = { name, rows: [], seconds: 0 }; groups.push(group); }
    group.rows.push(row);
    if (!row.branch) group.seconds = round(group.seconds + row.duration);
  }
  return groups;
}
