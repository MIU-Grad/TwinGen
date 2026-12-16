// Meet the crew: what one crew looks like. A crew is drawn as a small production line, so what is
// an AI agent and what is not reads at a glance:
//   agent pod      a role a model runs: a glowing core in its model's hue, the model picker
//                  (tier bars, untested models locked) and the Runs on switch (Live / Replay)
//   station        plain code or your own gate, no AI: flat, dashed, blueprint-like, on the line
//   link           the hand-over between two units: what passes along the wire
//   bench          roles not built yet, as ghosts below the line
// The Pipeline (plain code that runs every crew) gets its own view: the module and the ledger it
// writes. Everything here only draws; crew-view.js owns the data and saving.
import { money } from './api.js';
import { h, icon } from './dom.js';
import { FLOW, REPLAY_HUE, crewMakeup, mockProblems, modelLineup, modelLook, roleChoices, sandboxProblem } from './model.js';

/**
 * The order each crew's line runs in: role ids, the links between them (what is handed over) and
 * the gate where you approve. A role missing from a line is appended; a role not built goes to the bench.
 */
const LINES = {
  spec: ['clarifier', { link: 'brief' }, 'specWriter', { link: 'spec' }, { gate: true }],
  scene: ['builder', { link: 'code' }, 'checks', { link: 'passed' }, 'reviewer', { link: 'findings', loop: 'max 2 rounds' }, 'fixer'],
};

/** What a plain-code step runs, shown on its station. */
const STEP_PARTS = { checks: ['Spec validator', 'Scene checks', 'Code criteria'] };

/** The makeup of a crew as short chips: the same shapes as on the line, so they double as its legend. */
export function makeupChips(list) {
  const { agents, steps } = crewMakeup(list);
  const chip = (kind, n, one, many) => n > 0 && h('span', { class: `ag-makeup-chip is-${kind}` }, h('i', { 'aria-hidden': 'true' }), h('b', {}, n), n === 1 ? one : many);
  return h('div', { class: 'ag-makeup', 'aria-label': 'Who is in this crew' },
    chip('agent', agents.length, 'AI agent', 'AI agents'),
    chip('code', steps.length, 'plain-code step', 'plain-code steps'),
    agents.length === 0 && h('span', { class: 'ag-makeup-chip is-none' }, icon('cpu', 13), 'No AI in this crew'));
}

/** One short line for the lineup under each crew's bot: "2 agents", "3 agents + checks", "Plain code". */
export function makeupLine(list) {
  const { agents, steps } = crewMakeup(list);
  if (!agents.length) return 'Plain code';
  return `${agents.length} agent${agents.length === 1 ? '' : 's'}${steps.length ? ` + ${steps.length} step${steps.length === 1 ? '' : 's'}` : ''}`;
}

/**
 * One crew's line: its agents and steps in working order with the hand-overs between them (the
 * roles still to come sit on the bench, in the crew's header: crewBench).
 *   ctx: { data, health, setRole, auto, members }
 */
export function crewLine(group, list, ctx) {
  const byId = Object.fromEntries(list.map((m) => [m.id, m]));
  const plan = LINES[group.id] ?? [];
  const placed = new Set(plan.filter((x) => typeof x === 'string'));
  const extra = list.filter((m) => m.built && !placed.has(m.id));
  // Drop roles this crew doesn't have, then any link left without a unit on both sides.
  const kept = [...plan, ...extra.flatMap((m) => [{ link: '' }, m.id])].filter((x) => typeof x !== 'string' || byId[x]?.built);
  const isLink = (x) => typeof x === 'object' && 'link' in x; // not x.link: strings have a .link() method
  const items = kept.filter((x, i) => !isLink(x) || (i > 0 && i < kept.length - 1 && !isLink(kept[i - 1]) && !isLink(kept[i + 1])));
  let unit = 0;
  return h('div', { class: `ag-crewline is-${group.id}` },
    h('div', { class: 'ag-line' },
      items.map((x) => {
        if (typeof x === 'string') {
          const m = byId[x];
          const el = m.llm ? agentPod(m, ctx) : station(m);
          el.style.setProperty('--u', unit++);
          return el;
        }
        if (x.gate) {
          const el = gate(ctx.auto);
          el.style.setProperty('--u', unit++);
          return el;
        }
        return link(x);
      })));
}

/** An AI agent: its core, its name and job, then the model it thinks with and where it runs. */
function agentPod(m, ctx) {
  const { data, health } = ctx;
  const c = roleChoices(m, data);
  const onMock = c.runsOnValue === 'mock';
  const prices = data.prices?.models ?? {};
  const look = onMock ? { hue: REPLAY_HUE, tier: 0 } : modelLook(c.modelValue, prices);
  const spent = data.spent.roles[m.id]?.totalUsd ?? 0;
  const runs = data.spent.roles[m.id]?.runs?.length ?? 0;
  const clash = mockProblems(data).some((p) => p.roles.includes(m.id));
  const problem = !onMock ? sandboxProblem(health) : null;
  return h('article', {
    class: `ag-agent${onMock ? ' is-replay' : ' is-live'}${clash ? ' is-clash' : ''}${m.id === 'builder' ? ' is-lead' : ''}`,
    style: { '--hue': look.hue }, 'aria-label': `${m.name}, AI agent`,
  },
    h('header', { class: 'ag-agent-head' },
      core(m, onMock),
      h('div', { class: 'ag-agent-id' },
        h('span', { class: 'ag-kind is-agent' }, icon('sparkles', 11), 'AI agent'),
        h('strong', {}, m.name)),
      h('span', { class: `ag-agent-spent${spent > 0 ? ' has-spend' : ''}`, title: `Spent at API prices, ${runs} run${runs === 1 ? '' : 's'} on this machine` },
        h('small', {}, 'spent'), money(spent))),
    h('p', { class: 'ag-agent-job' }, m.job),
    m.id === 'builder' && builderPhases(),
    clash && h('small', { class: 'ag-clash', title: 'This role doesn’t match the other agents’ saved runs: see the alert at the top' }, icon('triangle-alert', 12), 'Doesn’t match the others'),
    onMock ? replayPanel(m, c, ctx) : modelPanel(m, c, ctx),
    powerSwitch(m, c, ctx, problem),
    data.crew.advanced && effortRow(m, c, ctx));
}

/** The agent's core: its role icon inside a ring that turns in its model's hue (still and dashed on Replay). */
function core(m, onMock) {
  return h('span', { class: 'ag-core', 'aria-hidden': 'true' },
    h('span', { class: 'ag-core-ring' }),
    h('span', { class: 'ag-core-face' }, icon(m.icon, 20)),
    h('span', { class: 'ag-core-dot', title: onMock ? 'Replays a saved run' : 'Runs live' }));
}

/** Signal bars for a model's tier: one for Haiku, two for Sonnet, three for Opus. */
const bars = (tier) => h('span', { class: 'ag-bars', 'data-tier': tier, 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));

/** The model picker: every known model by tier, the chosen one lit in its hue, untested ones locked. No prices or benchmark figures: those stay out of sight. */
function modelPanel(m, c, { data, setRole }) {
  const lineup = modelLineup(m, data);
  return h('div', { class: 'ag-brain' },
    h('div', { class: 'ag-brain-head' },
      h('span', { class: 'ag-brain-label' }, icon('brain-circuit', 13), 'Model')),
    h('div', { class: 'ag-models', role: 'radiogroup', 'aria-label': `${m.name}: model` },
      lineup.map((x) => h('button', {
        type: 'button', role: 'radio', class: 'ag-model', style: { '--hue': x.hue },
        'aria-checked': String(x.id === c.modelValue), disabled: !x.tested,
        title: x.tested ? x.name : `${x.name}: not yet tested in this role, so it can’t be chosen`,
        onclick: () => x.id !== c.modelValue && setRole(m.id, { model: x.id }),
      }, x.tested ? bars(x.tier) : icon('lock', 12), h('span', { class: 'ag-model-name' }, x.short, x.version && h('small', {}, x.version))))));
}

/** On Replay the agent plays back a saved run instead of thinking: which one, and that it is free. */
function replayPanel(m, c, { setRole }) {
  return h('div', { class: 'ag-brain is-replay' },
    h('div', { class: 'ag-brain-head' },
      h('span', { class: 'ag-brain-label' }, icon('history', 13), 'Saved run'),
      h('small', { class: 'ag-brain-price' }, 'free, no Claude call')),
    h('span', { class: 'ag-tape' },
      h('span', { class: 'ag-tape-reels', 'aria-hidden': 'true' }, h('i'), h('i')),
      // The name is cut with "…" in the narrower cards; the tooltip shows it whole.
      h('select', { 'aria-label': `${m.name}: saved run`, title: c.models.find((o) => o.value === c.modelValue)?.label ?? null, onchange: (e) => setRole(m.id, { mock: e.target.value }) },
        c.models.map((o) => h('option', { value: o.value, selected: o.value === c.modelValue }, o.label))),
      icon('chevron-down', 14)));
}

/** Where the agent runs: Live on your subscription, or Replay a saved run; the later options are named in the tooltip. */
function powerSwitch(m, c, { setRole }, problem) {
  const soon = c.runsOn.filter((r) => r.disabled).map((r) => r.label.replace(/ \(.*\)$/, ''));
  const label = { subscription: ['zap', 'Live', 'Subscription'], mock: ['flask-conical', 'Replay', 'Mock'] };
  return h('div', { class: 'ag-power' },
    h('span', { class: 'ag-power-label', title: soon.length ? `${soon.join(' and ')} arrive with step 12` : null }, 'Runs on'),
    h('div', { class: 'ag-power-switch', role: 'radiogroup', 'aria-label': `${m.name}: runs on` },
      c.runsOn.filter((r) => !r.disabled).map((r) => {
        const [ic, big, small] = label[r.value] ?? ['cloud', r.label, ''];
        return h('button', {
          type: 'button', role: 'radio', class: `is-${r.value}`, 'aria-checked': String(r.value === c.runsOnValue), title: r.detail,
          onclick: () => r.value !== c.runsOnValue && setRole(m.id, { runsOn: r.value }),
        }, icon(ic, 13), h('span', {}, big, small && h('small', {}, small)));
      })),
    problem && h('small', { class: 'ag-nokey', title: 'agent/pilot/README.md has the one-time setup' }, icon('key-round', 12), problem));
}

/** Effort, behind Advanced: the model's default or one of the levels Claude Code takes. */
function effortRow(m, c, { data, setRole }) {
  const levels = [{ value: null, label: 'Auto' }, ...data.efforts.map((e) => ({ value: e, label: e[0].toUpperCase() + e.slice(1) }))];
  return h('div', { class: 'ag-effort', role: 'radiogroup', 'aria-label': `${m.name}: effort` },
    h('span', { class: 'ag-power-label' }, 'Effort'),
    h('div', { class: 'ag-effort-steps' },
      levels.map((l, i) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String((c.effort ?? null) === l.value), style: { '--i': i },
        title: l.value ? `${l.label} effort` : 'The model’s own default',
        onclick: () => setRole(m.id, { effort: l.value }),
      }, l.label))));
}

/** What the Builder does in its sandbox: read, write, verify. */
function builderPhases() {
  const steps = [['book-open', 'Read'], ['pencil-ruler', 'Write'], ['shield-check', 'Verify']];
  return h('ol', { class: 'ag-agent-phases', title: 'In the sandbox: offline but for Claude, 4 cores, 6 GB, 45 minutes at most' },
    steps.map(([ic, name], i) => h('li', { style: { '--i': i } }, icon(ic, 13), name)),
    h('li', { class: 'is-sandbox' }, icon('lock', 12), h('span', {}, 'sandbox')));
}

/** A plain-code step: no AI, no model, nothing to choose; it runs locally and costs nothing. */
function station(m) {
  const parts = STEP_PARTS[m.id] ?? [];
  return h('article', { class: 'ag-codestep', 'aria-label': `${m.name}, plain code` },
    h('span', { class: 'ag-codestep-icon' }, icon(m.icon, 18)),
    h('span', { class: 'ag-kind is-code' }, icon('code-xml', 11), 'Plain code'),
    h('strong', {}, m.name),
    parts.length ? h('ul', {}, parts.map((p) => h('li', {}, p))) : h('p', {}, m.job),
    h('small', { class: 'ag-codestep-foot' }, icon('cpu', 12), 'No AI · free'));
}

/** Your gate: nothing is built before you approve the spec (or Autopilot does, once its checks pass). */
function gate(auto) {
  return h('article', { class: `ag-codestep is-gate${auto ? ' is-auto' : ''}`, 'aria-label': auto ? 'Autopilot approves' : 'You approve' },
    h('span', { class: 'ag-codestep-icon' }, icon(auto ? 'zap' : 'user', 18)),
    h('span', { class: 'ag-kind is-gate' }, icon('lock', 11), auto ? 'Autopilot' : 'Your gate'),
    h('strong', {}, auto ? 'Autopilot approves' : 'You approve'),
    h('p', {}, auto ? 'Once the spec’s checks pass, the crew approves it itself.' : 'Nothing is built before you approve the spec.'),
    h('small', { class: 'ag-codestep-foot' }, icon('arrow-right', 12), 'Next: Scene crew'));
}

/** A hand-over on the line: what passes along the wire; a loop goes both ways. */
function link({ link: label, loop }) {
  return h('div', { class: `ag-link${loop ? ' is-loop' : ''}`, 'aria-hidden': 'true' },
    label && h('small', { class: 'ag-link-label' }, label),
    h('span', { class: 'ag-link-wire' }, h('i')),
    loop && h('span', { class: 'ag-link-wire is-back' }, h('i')),
    loop && h('small', { class: 'ag-link-note' }, icon('refresh-ccw', 11), loop));
}

/** Roles that will join the crew later, as ghosts on a bench; null when there are none. */
export function crewBench(list) {
  const { later } = crewMakeup(list);
  if (!later.length) return null;
  return h('div', { class: 'ag-bench' },
    h('span', { class: 'ag-bench-label' }, icon('hourglass', 13), 'Joining later'),
    later.map((m) => h('div', { class: 'ag-ghost', title: m.job },
      h('span', { class: 'ag-ghost-icon' }, icon(m.icon, 14)),
      h('strong', {}, m.name),
      h('small', {}, m.notBuilt ?? 'Not built yet'))));
}

/**
 * The Pipeline, which is not an agent: the module (plain code in the agent server, free) beside
 * the ledger it writes for every build, each line naming who did the step and with what.
 */
export function pipelineView(m, { data, members, auto }) {
  const byId = Object.fromEntries(members.map((x) => [x.id, x]));
  const prices = data.prices?.models ?? {};
  const facts = [
    ['server', 'Runs in', 'the agent server, on this machine'],
    ['coins', 'Costs', 'nothing: no model, no tokens'],
    ['file-text', 'Writes', 'every call to the build’s ledger'],
  ];
  const row = (s, i) => {
    const who = s.by ? byId[s.by] : null;
    const choice = who ? data.crew.roles[who.id] : null;
    const kind = s.gate ? 'gate' : who?.llm ? 'agent' : 'code';
    const look = choice?.runsOn === 'mock' ? { hue: REPLAY_HUE, short: 'replay' } : choice ? modelLook(choice.model, prices) : null;
    return h('li', { class: `is-${kind}`, style: { '--i': i, '--hue': look?.hue ?? null } },
      h('span', { class: 'ag-ledger-mark' }, s.loopsTo ? '↺' : kind === 'gate' ? '◆' : kind === 'agent' ? '●' : '◇'),
      h('code', { class: 'ag-ledger-node' }, s.node),
      h('span', { class: 'ag-ledger-who' }, s.gate ? (auto ? 'Autopilot' : 'You') : who?.name ?? s.label),
      h('span', { class: 'ag-ledger-with' },
        kind === 'agent' ? [h('i'), look?.short?.toLowerCase(), look?.version && ` ${look.version}`]
          : kind === 'gate' ? 'approval' : 'plain code'),
      h('span', { class: 'ag-ledger-ok' }, icon('check', 12)));
  };
  return h('div', { class: 'ag-pipeline' },
    h('article', { class: 'ag-module', 'aria-label': `${m.name}, plain code` },
      h('div', { class: 'ag-module-top' },
        h('span', { class: 'ag-codestep-icon' }, icon('workflow', 20)),
        h('span', { class: 'ag-kind is-code' }, icon('code-xml', 11), 'Plain code · not an agent')),
      h('h3', {}, m.name),
      h('p', {}, m.job),
      h('dl', {}, facts.map(([ic, k, v]) => h('div', {}, h('dt', {}, icon(ic, 13), k), h('dd', {}, v)))),
      m.note && h('small', { class: 'ag-module-note' }, icon('info', 12), m.note)),
    h('figure', { class: 'ag-ledger' },
      h('figcaption', {},
        h('span', { class: 'ag-ledger-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
        h('code', {}, 'build ledger'),
        h('span', { class: 'ag-ledger-legend' }, h('span', { class: 'is-agent' }, '● AI agent'), h('span', { class: 'is-code' }, '◇ plain code'), h('span', { class: 'is-gate' }, '◆ gate'))),
      h('ol', {}, FLOW.map(row))));
}
