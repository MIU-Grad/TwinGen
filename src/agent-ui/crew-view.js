// Meet the crew, step 1: a guided walkthrough. How a station gets built, then one crew at a time,
// each a card per role (Runs on, Model or saved run, Effort behind Advanced, Spent); the lineup of
// crew bots at the top shows where you are. Choices are saved through PUT /agent-api/crew into
// agent/config/crew.json; Claude runs in the sandbox on the subscription (D28), with no key here.
import markUrl from '../assets/twingen-mark.png';
import { api, ApiUnavailable, money } from './api.js';
import { h, icon, notice, toast } from './dom.js';
import { FLOW, GROUPS, PRESET_ICONS, crewMembers, mockAllCrew, mockMode, mockProblems, mockScenarios, presetCrew, roleChoices, sandboxProblem, withRole } from './model.js';
import { approvalsMode, setApprovalsMode } from './autopilot.js';

const STAGE_KEY = 'twingen.agent.crewStage';

/** TwinGen's mark and what it does, at the start of the page. */
function intro() {
  const steps = [['message-circle-question-mark', 'Describe it'], ['scroll-text', 'Approve the spec'], ['hammer', 'Watch it build'], ['scan-eye', 'Checked in 3D']];
  return h('section', { class: 'ag-intro', 'aria-label': 'TwinGen' },
    h('div', { class: 'ag-intro-art' }, h('img', { src: markUrl, alt: 'TwinGen', width: 596, height: 360 })),
    h('div', { class: 'ag-intro-copy' },
      h('p', { class: 'ag-intro-tag' }, 'AI-generated digital twins for industry'),
      h('h2', {}, 'From one sentence to a ', h('span', {}, 'working 3D station.')),
      h('p', { class: 'ag-intro-lede' }, 'Describe the station in plain words. Crews of AI agents ask what matters, write a spec you approve, then build it and check it in 3D.'),
      h('ol', { class: 'ag-intro-steps' }, steps.map(([ic, label], i) => h('li', { style: { '--i': i } }, icon(ic, 14), label)))));
}

export async function renderCrew(root, { refreshSpend, setNav = () => {} }) {
  root.append(skeleton());
  let data;
  let health = null;
  try {
    [data, health] = await Promise.all([api('/crew'), api('/health').catch(() => null)]);
  } catch (error) {
    root.replaceChildren(notice({
      iconName: error instanceof ApiUnavailable ? 'cloud' : 'circle-alert',
      title: 'The crew could not be loaded',
      body: error.message,
    }));
    return;
  }

  const state = { saving: Promise.resolve() };
  const members = crewMembers(data.roles);
  const memberById = Object.fromEntries(members.map((m) => [m.id, m]));
  const presetTiles = [...data.presets,
    { id: 'mock', name: 'Mock', detail: 'Every agent replays the same saved run: free, no Claude call (D18).' },
    { id: 'custom', name: 'Custom', detail: 'Pick where each role runs, its model and effort below.' }];
  /** The tile that is on: Mock when every agent replays, Custom when only some do. */
  const currentTile = () => ({ mock: 'mock', mixed: 'custom' }[mockMode(data).mode] ?? data.preset);
  /** A saved run's short name: "Bearing press, with two injection attempts" → "Bearing press". */
  const scenarioName = (id) => (mockScenarios(data).find((x) => x.id === id)?.name ?? id ?? '').split(/[,(:]/)[0].trim();

  async function save(next, message = `Saved to ${data.savedTo}`) {
    data = { ...data, crew: next };
    paint();
    state.saving = state.saving.then(async () => {
      try {
        data = await api('/crew', { method: 'PUT', body: next });
        toast(message);
        refreshSpend();
      } catch (error) {
        toast(error.message, 'error');
        data = await api('/crew');
      }
      paint();
    });
  }

  const setRole = (id, patch) => save(withRole(data.crew, id, patch));
  /** Every agent on Mock, all replaying the saved run of one station. */
  const useMock = (scenarioId) => save(mockAllCrew(data, scenarioId), `Every agent on Mock: “${scenarioName(scenarioId)}”`);

  async function choosePreset(id) {
    if (id === currentTile()) return;
    if (id === 'custom') return toast('Custom: change any role below');
    if (id === 'mock') return useMock(mockMode(data).scenario ?? mockScenarios(data).find((x) => x.complete)?.id ?? mockScenarios(data)[0]?.id);
    // From Mock (all or some), a preset puts every agent back on the subscription with its models.
    if (mockMode(data).mode !== 'live') return save(presetCrew(data, id), `${presetTiles.find((t) => t.id === id).name} applied: every agent runs live`);
    state.saving = state.saving.then(async () => {
      try {
        data = await api('/crew', { method: 'PUT', body: { preset: id } });
        toast(`${presetTiles.find((t) => t.id === id).name} applied`);
      } catch (error) {
        toast(error.message, 'error');
      }
      paint();
    });
  }

  const view = h('section', { class: 'ag-crew' });
  root.replaceChildren(view);

  // A guided walkthrough: first how a station gets built, then each crew in turn. Back and Next in
  // the step footer move between stages; past the last crew, Next goes on to the brief. The lineup at
  // the top shows which crew is on screen. The stage is kept for the session.
  const stages = [{ id: 'flow', label: 'How a station gets built', short: 'Overview' }, ...GROUPS.map((g) => ({ id: g.id, label: g.name, short: g.name, group: g }))];
  const kept = Number(sessionStorage.getItem(STAGE_KEY));
  state.stage = Number.isInteger(kept) && kept >= 0 && kept < stages.length ? kept : 0;
  let enter = 'is-enter-first';
  let painted = false;

  function goStage(i) {
    if (i < 0 || i >= stages.length || i === state.stage) return;
    enter = i > state.stage ? 'is-enter-next' : 'is-enter-back';
    state.stage = i;
    sessionStorage.setItem(STAGE_KEY, String(i));
    paint();
  }

  // Arrow keys walk the stages too, unless you are typing or choosing.
  const onKey = (e) => {
    if (!view.isConnected) return document.removeEventListener('keydown', onKey);
    if (e.target.closest?.('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight') goStage(state.stage + 1);
    if (e.key === 'ArrowLeft') goStage(state.stage - 1);
  };
  document.addEventListener('keydown', onKey);

  function paint() {
    if (painted) view.classList.add('is-settled'); // the lineup's entrance plays once
    painted = true;
    const stage = stages[state.stage];
    view.replaceChildren(
      ...(stage.id === 'flow' ? [intro()] : []),
      h('header', { class: 'ag-crew-hero' },
        h('div', { class: 'ag-crew-hero-text' },
          h('h1', {}, 'Meet the crew'),
          h('p', { class: 'ag-lede' }, 'Three crews of bots turn your request into a working station.'),
          presetBar()),
        roster()),
      h('div', { class: `ag-stage is-${stage.id} ${enter ?? ''}`.trim(), 'aria-live': 'polite' },
        stage.id === 'flow'
          ? h('div', { class: 'ag-stage-flow' }, flowStrip(FLOW, memberById, approvalsMode() === 'auto'), approvals(), totals())
          : bay(stage.group)),
    );
    enter = null;
    const prev = stages[state.stage - 1];
    const next = stages[state.stage + 1];
    setNav({
      prev: prev ? { label: prev.short, onClick: () => goStage(state.stage - 1) } : null,
      next: next ? { label: `Next: ${next.short}`, onClick: () => goStage(state.stage + 1) } : null,
      pips: { labels: stages.map((x) => x.label), at: state.stage, onPick: goStage },
    });
  }

  /** The presets as one compact switch, with Advanced beside it; the chosen one is described below. */
  function presetBar() {
    const on = currentTile();
    const chosen = presetTiles.find((t) => t.id === on) ?? presetTiles.at(-1);
    return h('div', { class: 'ag-preset-bar' },
      h('div', { class: 'ag-segment', role: 'radiogroup', 'aria-label': 'Preset' },
        presetTiles.map((t) => h('button', { type: 'button', role: 'radio', class: t.id === 'mock' ? 'is-mock' : null, 'aria-checked': String(t.id === on), title: t.detail, onclick: () => choosePreset(t.id) },
          icon(PRESET_ICONS[t.id] ?? 'settings-2', 15), t.name))),
      h('button', {
        type: 'button', class: 'ag-switch', 'aria-pressed': String(Boolean(data.crew.advanced)),
        title: 'Show the effort level of every role',
        onclick: () => save({ ...data.crew, advanced: !data.crew.advanced }, data.crew.advanced ? 'Effort hidden' : 'Effort shown'),
      }, h('span', { class: 'ag-switch-track' }, h('span', { class: 'ag-switch-thumb' })), 'Advanced'),
      h('small', { class: 'ag-preset-line' }, chosen.detail),
      mockBar());
  }

  /**
   * On Mock: which saved run every agent replays (one click puts them all on it), and a red alert
   * when the saved runs no longer go together, as when one role is changed by hand.
   */
  function mockBar() {
    const { mode, scenario } = mockMode(data);
    if (mode === 'live') return null;
    const scenarios = mockScenarios(data);
    const problems = mockProblems(data);
    const at = scenarios.find((x) => x.id === scenario);
    return h('div', { class: 'ag-mockbar' },
      h('div', { class: 'ag-mockbar-row' },
        h('span', { class: 'ag-mockbar-label' }, icon('flask-conical', 14), 'Saved run for every agent'),
        h('div', { class: 'ag-mockbar-sets', role: 'radiogroup', 'aria-label': 'Saved run for every agent' },
          scenarios.map((x) => h('button', {
            type: 'button', role: 'radio', 'aria-checked': String(mode === 'mock' && x.id === scenario && !problems.length),
            title: `${x.name}${x.other.length ? `. ${x.other.map((o) => `${o.name} replays “${o.set}”`).join('; ')}` : ''}`,
            onclick: () => useMock(x.id),
          }, scenarioName(x.id))))),
      at && at.other.length > 0 && h('small', { class: 'ag-mockbar-note' }, `${at.other.map((o) => o.name).join(', ')} only ${at.other.length === 1 ? 'has' : 'have'} one saved run each, so ${at.other.length === 1 ? 'it replays' : 'they replay'} ${[...new Set(at.other.map((o) => `“${o.set}”`))].join(' and ')}.`),
      problems.length > 0 && h('div', { class: 'ag-mock-alert', role: 'alert' },
        icon('triangle-alert', 15),
        h('div', {}, h('strong', {}, 'These saved runs don’t go together.'), problems.map((p) => h('p', {}, p.text))),
        h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => useMock(scenario ?? scenarios[0]?.id) }, icon('rotate-ccw', 14), `All on “${scenarioName(scenario ?? scenarios[0]?.id)}”`)));
  }

  const membersOf = (groupId) => members.filter((m) => m.group === groupId);
  const countOf = (n) => `Team of ${n}`;

  /** The lineup: one bot per crew on a floor line; the crew on screen steps forward. */
  function roster() {
    const at = stages[state.stage].id;
    return h('nav', { class: `ag-roster${at === 'flow' ? '' : ' has-current'}`, 'aria-label': 'The crews' },
      GROUPS.map((g, i) => h('button', {
        type: 'button', class: `ag-roster-unit is-${g.id}${g.id === at ? ' is-current' : ''}`, style: { '--i': i },
        'aria-current': g.id === at ? 'step' : null, onclick: () => goStage(i + 1),
      }, botHead(g.id), h('strong', {}, shortName(g)), h('small', {}, countOf(membersOf(g.id).length)))));
  }

  /** One crew: its bot large beside its name and team size, then its members in the layout that suits the crew. */
  function bay(group) {
    const list = membersOf(group.id);
    return h('section', { class: `ag-bay is-${group.id}`, 'aria-labelledby': `bay-${group.id}-name` },
      h('header', { class: 'ag-bay-head' },
        h('div', { class: 'ag-bay-bot' }, botHead(group.id)),
        h('div', { class: 'ag-bay-title' },
          h('h2', { id: `bay-${group.id}-name` }, group.name),
          h('p', {}, group.summary)),
        h('span', { class: 'ag-bay-status' }, icon('users', 14), countOf(list.length))),
      group.id === 'spec' ? specBay(list)
        : group.id === 'running' ? h('div', { class: 'ag-bay-body' }, list.map((m) => botCard(m, { wide: true })))
          : h('div', { class: 'ag-bay-body' }, list.map((m, i) => botCard(m, { lead: i === 0 }))));
  }

  /** Clarifier hands the brief to the Spec writer: two cards and the handover between them. */
  function specBay(list) {
    const [first, ...rest] = list;
    return h('div', { class: 'ag-bay-body' },
      botCard(first),
      rest.length > 0 && h('div', { class: 'ag-handover', 'aria-hidden': 'true' }, h('span', {}, icon('arrow-right', 16)), h('small', {}, 'hands over')),
      rest.map((m) => botCard(m)));
  }

  function botCard(m, { lead = false, wide = false } = {}) {
    const spent = data.spent.roles[m.id]?.totalUsd ?? 0;
    const runs = data.spent.roles[m.id]?.runs?.length ?? 0;
    return h('article', { class: `ag-bot${lead ? ' is-lead' : ''}${wide ? ' is-wide' : ''}${m.built ? '' : ' is-later'}` },
      h('div', { class: 'ag-bot-top' },
        h('span', { class: `ag-avatar is-${m.group}` }, icon(m.icon, 18)),
        h('div', { class: 'ag-bot-name' },
          h('strong', {}, m.name)),
        m.llm && h('span', { class: `ag-bot-spent${spent > 0 ? ' has-spend' : ''}`, title: `Spent at API prices, ${runs} run${runs === 1 ? '' : 's'} on this machine` }, money(spent))),
      h('p', { class: 'ag-bot-job' }, m.job),
      lead && phases(),
      wide ? h('div', { class: 'ag-bot-foot' }, config(m), flowTrace()) : config(m));
  }

  /** Runs on, model (or saved run) and (behind Advanced) effort; plain-code roles run locally for free. */
  function config(m) {
    if (!m.built) return h('div', { class: 'ag-bot-config is-local' }, h('span', { class: 'ag-local' }, icon('clock', 14), m.notBuilt ?? 'Not built yet'));
    if (!m.llm) return h('div', { class: 'ag-bot-config is-local' }, h('span', { class: 'ag-local' }, icon('cpu', 14), 'Local', h('span', { class: 'ag-local-sep' }), 'free'));
    const c = roleChoices(m, data);
    const problem = c.runsOnValue === 'subscription' ? sandboxProblem(health) : null;
    const clash = mockProblems(data).some((p) => p.roles.includes(m.id));
    return h('div', { class: `ag-bot-config${data.crew.advanced ? ' has-effort' : ''}${clash ? ' is-clash' : ''}` },
      clash && h('small', { class: 'ag-clash', title: 'This role doesn’t match the other agents’ saved runs: see the alert at the top' }, icon('triangle-alert', 12), 'Doesn’t match the others'),
      h('label', { class: 'ag-field' }, h('span', {}, 'Runs on'),
        select(`${m.name}: runs on`, c.runsOn, c.runsOnValue, (v) => setRole(m.id, { runsOn: v })),
        problem && h('small', { class: 'ag-nokey', title: problem === 'Not signed in' ? `No token in ${health.tokenFile} (agent/pilot/README.md)` : 'agent/pilot/README.md has the one-time setup' }, icon('key-round', 12), problem)),
      h('label', { class: 'ag-field' }, h('span', {}, c.modelLabel),
        select(`${m.name}: ${c.modelLabel.toLowerCase()}`, c.models, c.modelValue, (v) => setRole(m.id, c.runsOnValue === 'mock' ? { mock: v } : { model: v })),
        h('small', { class: 'ag-price', title: c.tested ? `Benchmark: ${c.tested}${c.untested.length ? `. Not yet tested here: ${c.untested.join(', ')}` : ''}` : 'USD per million tokens, input / output' }, c.tested ? `${c.price} · ${c.tested}` : c.price)),
      data.crew.advanced && h('label', { class: 'ag-field' }, h('span', {}, 'Effort'),
        select(`${m.name}: effort`, [{ value: '', label: 'Model default' }, ...data.efforts.map((e) => ({ value: e, label: e }))], c.effort ?? '', (v) => setRole(m.id, { effort: v || null }))));
  }

  /** The Builder's work, in the sandbox, from the approved spec to a checked station. */
  function phases() {
    const steps = [['book-open', 'Read', 'The handbook and the approved spec'], ['pencil-ruler', 'Write', 'The station’s code, on top of the kit'], ['shield-check', 'Verify', 'npm run verify until the code criteria pass']];
    return h('ol', { class: 'ag-phases', 'aria-label': 'What the Builder does' },
      steps.map(([ic, name, line], i) => h('li', { style: { '--i': i } },
        h('span', { class: 'ag-phase-icon' }, icon(ic, 15)),
        h('div', {}, h('strong', {}, name), h('small', {}, line)),
        h('span', { class: 'ag-phase-gate', title: 'In the sandbox: offline but for Claude, 4 cores, 6 GB, 45 minutes at most' }, icon('lock', 12)))));
  }

  /** The Pipeline's own card shows the nodes it moves the work through. */
  function flowTrace() {
    return h('ol', { class: 'ag-trace', 'aria-label': 'Nodes' }, FLOW.map((s) => h('li', { class: s.gate ? 'is-gate' : '' }, h('code', {}, s.node))));
  }

  /**
   * How the crew works: you approve each step (the brief, the spec, the build) or Autopilot takes
   * every step itself (autopilot.js). Kept in this browser; the server is the same either way.
   */
  function approvals() {
    const mode = approvalsMode();
    const live = mockMode(data).mode !== 'mock';
    // What a station costs at API prices with the models chosen now (the benchmark's figures).
    const perStation = members.filter((m) => m.llm && data.crew.roles[m.id]?.runsOn !== 'mock')
      .reduce((sum, m) => sum + (m.tested?.[data.crew.roles[m.id].model]?.perStation ?? 0), 0);
    const pick = (next) => {
      if (next === mode) return;
      setApprovalsMode(next);
      toast(next === 'auto' ? 'Autopilot on: the crew approves every step itself' : 'You approve each step');
      paint();
    };
    const option = (id, ic, title, lede, points, foot) => h('button', {
      type: 'button', role: 'radio', class: `ag-mode is-${id}`, 'aria-checked': String(mode === id), onclick: () => pick(id),
    },
      h('span', { class: 'ag-mode-check', 'aria-hidden': 'true' }, icon('check', 13)),
      h('span', { class: 'ag-mode-icon' }, icon(ic, 20)),
      h('strong', {}, title),
      h('span', { class: 'ag-mode-lede' }, lede),
      h('ul', {}, points.map((p) => h('li', {}, icon('circle-check', 13), p))),
      foot && h('small', { class: 'ag-mode-foot' }, foot));
    return h('section', { class: 'ag-modes', 'aria-labelledby': 'modes-title' },
      h('div', { class: 'ag-modes-head' },
        h('h2', { id: 'modes-title' }, 'How the crew works'),
        h('p', {}, 'Approve each step yourself, or let the crew run from your description to a reviewed station.')),
      h('div', { class: 'ag-modes-grid', role: 'radiogroup', 'aria-label': 'How the crew works' },
        option('manual', 'user', 'You approve each step', 'You stay in the loop at every gate.',
          ['Answer the Clarifier’s questions', 'Read the documents and approve the spec', 'Start the build and the visual review'], 'Nothing is built before you approve.'),
        option('auto', 'zap', 'Autopilot', 'Describe the station; the crew does the rest.',
          ['Takes the Clarifier’s suggested answers', 'Approves the spec once its checks pass', 'Builds and reviews the station by itself'],
          live ? `Runs on your plan without asking: about ${money(perStation)} a station at API prices.` : 'On Mock it is free: a whole saved run, start to finish.')));
  }

  /** What was spent, and whether the sandbox can run a live role right now. */
  function totals() {
    const total = data.spent.totalUsd;
    const runs = Object.values(data.spent.roles).reduce((n, r) => n + (r.runs?.length ?? 0), 0);
    const check = (ok, label, help) => h('div', { class: `ag-cap ag-check${ok ? ' is-ok' : ok === false ? ' is-bad' : ''}` },
      h('span', { class: 'ag-cap-label' }, icon(ok ? 'circle-check' : ok === false ? 'circle-x' : 'circle-alert', 14), label),
      h('small', {}, help));
    const mem = health?.freeMemoryGb;
    return h('footer', { class: 'ag-totals' },
      h('div', { class: 'ag-total' },
        h('span', { class: 'ag-total-label' }, 'Spent in total'),
        h('div', { class: 'ag-total-figure' }, h('strong', {}, money(total)), h('span', {}, 'at API prices')),
        h('small', {}, `${runs} agent run${runs === 1 ? '' : 's'} on this machine. On the subscription nothing is billed per token; each run's tokens are priced at the API rates (D28).`)),
      h('div', { class: 'ag-caps' },
        check(health?.docker, 'Docker', health?.docker ? 'Running: the sandbox can start' : 'Not running: live roles need it'),
        check(health ? health.image && health.token : null, 'Sandbox', !health ? 'Unknown' : !health.image ? (health.imageBuilding ? 'Image being built (a few minutes after a package change)' : 'Image not built (agent/pilot/README.md)') : health.token ? 'Image built, signed in' : `Not signed in: no token in ${health.tokenFile}`),
        check(mem == null ? null : mem >= health.needMemoryGb, 'Memory', mem == null ? 'Unknown' : `${mem} GB free; the Builder needs ${health.needMemoryGb} GB`)));
  }

  paint();
}

function select(label, options, value, onChange) {
  return h('span', { class: 'ag-select' },
    h('select', { 'aria-label': label, onchange: (e) => onChange(e.target.value) },
      options.map((o) => h('option', { value: o.value, selected: o.value === value, disabled: o.disabled, title: o.detail }, o.label))),
    icon('chevron-down', 14));
}

/** clarify → spec → approve (gate) → build → checks → review → fix ↺ review */
function flowStrip(flow, memberById, auto = false) {
  const fixAt = flow.findIndex((s) => s.loopsTo);
  const loopFrom = flow.findIndex((s) => s.node === flow[fixAt]?.loopsTo);
  return h('section', { class: 'ag-flow', 'aria-label': 'How a station gets built' },
    h('div', { class: 'ag-flow-head' },
      h('h2', {}, 'How a station gets built'),
      h('p', {}, auto ? 'Each crew hands its work to the next. On Autopilot the crew approves the spec itself once its checks pass.' : 'Each crew hands its work to the next. Nothing is built before you approve the spec.')),
    h('ol', { class: 'ag-flow-steps', style: { '--n': flow.length } },
      h('li', { class: 'ag-flow-track', 'aria-hidden': 'true' }),
      flow.map((s, i) => {
        const by = s.by ? memberById[s.by] : null;
        return h('li', { class: `ag-step${s.gate ? ' is-gate' : ''}`, style: { '--i': i } },
          h('span', { class: 'ag-step-dot' }, icon(s.gate ? (auto ? 'zap' : 'lock') : by?.icon ?? 'circle-check', 18)),
          h('strong', {}, s.gate && auto ? 'Autopilot approves' : s.label),
          h('small', {}, s.gate ? (auto ? 'Once the spec’s checks pass' : 'Nothing is built before this') : by?.name),
          h('code', {}, s.node));
      }),
      loopFrom >= 0 && h('li', { class: 'ag-flow-loop', style: { gridColumn: `${loopFrom + 1} / ${fixAt + 2}` }, 'aria-label': 'Fix loops back to the visual review', title: 'The Fixer applies the review’s findings and the station is reviewed again, at most two fix rounds, then it is handed to you' },
        icon('refresh-ccw', 13), 'Until the review accepts')));
}

const SHORT = { spec: 'Spec extraction', simulation: 'Simulation', scene: 'Scene', running: 'Pipeline' };
const shortName = (group) => SHORT[group.id] ?? group.name;

/**
 * A crew's bot, drawn from plain shapes so each crew reads differently at a glance:
 * spec talks (round head, eyes, a mouth that speaks), simulation scans (a wide visor with a sweep),
 * scene builds (square head, one camera lens, side bolts), running signals (a tower of lights).
 */
export function botHead(kind, size = '') {
  const face = {
    spec: [h('span', { class: 'bot-eyes' }, h('i'), h('i')), h('span', { class: 'bot-mouth' }, h('i'), h('i'), h('i'))],
    simulation: [h('span', { class: 'bot-scan' }, h('i'))],
    scene: [h('span', { class: 'bot-lens' }, h('i'))],
    running: [h('span', { class: 'bot-lights' }, h('i'), h('i'), h('i'))],
  }[kind] ?? [h('span', { class: 'bot-eyes' }, h('i'), h('i'))];
  return h('span', { class: `bot is-${kind} ${size}`.trim(), 'aria-hidden': 'true' },
    h('span', { class: 'bot-antenna' }),
    h('span', { class: 'bot-head' }, h('span', { class: 'bot-face' }, face)),
    h('span', { class: 'bot-neck' }));
}

function skeleton() {
  return h('section', { class: 'ag-crew is-loading', 'aria-busy': 'true' },
    h('div', { class: 'ag-skel ag-skel-title' }), h('div', { class: 'ag-skel ag-skel-flow' }),
    h('div', { class: 'ag-skel-row' }, [0, 1, 2].map(() => h('div', { class: 'ag-skel ag-skel-tile' }))),
    h('div', { class: 'ag-skel ag-skel-bay' }));
}
