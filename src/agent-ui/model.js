// What the Station Builder page shows, worked out from what the agent server sends (agent/server/):
// plain functions, no DOM, so they are tested on their own (model.test.js). The screens draw these;
// the server stays the one source of truth for the crew, the builds and the spec.

// ---------- the crew ----------

/** The crews the page walks through, and which role belongs to which. */
export const GROUPS = [
  { id: 'spec', name: 'Spec extraction crew', summary: 'Talks the station through with you and writes the spec you approve.' },
  { id: 'scene', name: 'Scene crew', summary: 'Builds the 3D station from the approved spec, checks it, and fixes what the review finds.' },
  { id: 'running', name: 'Running everything', summary: 'Moves the work from one crew member to the next, and keeps the record of every call.' },
];
const GROUP_OF = { clarifier: 'spec', specWriter: 'spec', planner: 'scene', builder: 'scene', checks: 'scene', reviewer: 'scene', fixer: 'scene', partEditor: 'scene' };
const ICON_OF = { clarifier: 'message-circle-question-mark', specWriter: 'scroll-text', planner: 'layers', builder: 'hammer', checks: 'shield-check', reviewer: 'scan-eye', fixer: 'wrench', partEditor: 'pencil-ruler', orchestrator: 'workflow' };
/** The order inside the Scene crew: the builder leads, the rest follow the work. */
const SCENE_ORDER = ['builder', 'checks', 'reviewer', 'fixer', 'planner', 'partEditor'];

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

export const PRESET_ICONS = { balanced: 'scale', quality: 'sparkles', budget: 'wallet', custom: 'settings-2' };

/** The crew members in page order, each with its group, icon and whether a model runs it. */
export function crewMembers(roles) {
  const members = [...roles, PIPELINE].map((role) => ({
    ...role,
    group: role.id === 'orchestrator' ? 'running' : GROUP_OF[role.id] ?? 'scene',
    icon: ICON_OF[role.id] ?? 'bot',
    llm: Boolean(role.built && !role.local),
  }));
  const rank = (m) => (m.group === 'scene' ? SCENE_ORDER.indexOf(m.id) : 0);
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

/** The crew settings with one role changed, as PUT /crew takes them. */
export function withRole(crew, id, patch) {
  const current = crew.roles[id];
  const next = { ...current, ...patch };
  if (patch.runsOn && patch.runsOn !== current.runsOn && patch.runsOn !== 'mock') next.mock = current.mock ?? null;
  return { ...crew, roles: { ...crew.roles, [id]: next } };
}

/** Why a role on the subscription could not run right now, or null. */
export function sandboxProblem(health) {
  if (!health) return null;
  if (!health.docker) return 'Docker is not running';
  if (!health.image) return 'The sandbox image is not built';
  if (!health.token) return 'Not signed in';
  return null;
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

/**
 * Every question asked so far, one per topic (the latest wording), in the order first asked.
 * A question is open while the last reply still asks it; the others show the brief's value.
 */
export function questionsOf(clarifier) {
  const topics = new Map((clarifier.brief?.topics ?? []).map((topic) => [topic.id, topic]));
  const last = lastTurn(clarifier);
  const stillAsked = new Set(['questions', 'answer', 'redirect'].includes(last?.kind) ? (last.questions ?? []).map((q) => q.topic) : []);
  const byTopic = new Map();
  clarifier.log.forEach((entry) => (entry.turn?.questions ?? []).forEach((q) => byTopic.set(q.topic, q)));
  return [...byTopic.values()].map((q) => {
    const topic = topics.get(q.topic);
    const open = stillAsked.has(q.topic) || !topic || topic.source === 'open';
    return {
      id: q.topic,
      title: clarifier.topicTitles?.[q.topic] ?? q.topic,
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
