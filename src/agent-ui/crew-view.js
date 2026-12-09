// Meet the crew, step 1: a guided walkthrough. How a station gets built (with the spending caps),
// then one crew at a time, each a card per role (Runs on, Model, Effort behind Advanced, Spent);
// the lineup of crew bots at the top shows where you are. Choices are saved through
// PUT /api/crew into agent/config/crew.json; keys stay in .env on the server.
import { api, ApiUnavailable, money } from './api.js';
import { h, icon, notice, toast } from './dom.js';

const ADVANCED_KEY = 'twingen.agent.advanced';
const STAGE_KEY = 'twingen.agent.crewStage';

const PRESET_TILES = [
  { id: 'best', name: 'Best quality', icon: 'sparkles', line: 'Claude Opus 5.5 on every role, at the effort each job needs.' },
  { id: 'balanced', name: 'Balanced', icon: 'scale', line: 'Sonnet 5.5 builds and fixes. Haiku 5.5 does the talking.' },
  { id: 'nano', name: 'GPT-5.4 nano', icon: 'zap', line: 'OpenAI GPT-5.4 nano on every role at low effort. The cheapest live option.' },
  { id: 'custom', name: 'Custom', icon: 'settings-2', line: 'Pick the provider, model and effort per role below.' },
];

const AUTONOMY_LABEL = { talks: 'Talks with you', 'one step': 'One step', 'works in a loop': 'Works in a loop' };

export async function renderCrew(root, { refreshSpend, setNav = () => {} }) {
  root.append(skeleton());
  let data;
  let status;
  try {
    [data, status] = await Promise.all([api('/crew'), api('/llm/status')]);
  } catch (error) {
    root.replaceChildren(notice({
      iconName: error instanceof ApiUnavailable ? 'cloud' : 'circle-alert',
      title: 'The crew could not be loaded',
      body: error.message,
    }));
    return;
  }

  const state = {
    settings: data.settings,
    advanced: localStorage.getItem(ADVANCED_KEY) === '1',
    saving: Promise.resolve(),
  };
  const providers = Object.fromEntries(data.providers.map((p) => [p.id, p]));
  const memberById = Object.fromEntries(data.crew.map((m) => [m.id, m]));

  async function save(next, message = 'Saved to agent/config/crew.json') {
    state.settings = next;
    paint();
    state.saving = state.saving.then(async () => {
      try {
        const res = await api('/crew', { method: 'PUT', body: next });
        state.settings = res.settings;
        toast(message);
        refreshSpend();
      } catch (error) {
        toast(error.message, 'error');
        state.settings = (await api('/crew')).settings;
      }
      paint();
    });
  }

  function setRole(id, patch) {
    const current = state.settings.roles[id];
    let role = { ...current, ...patch };
    if (patch.provider && patch.provider !== current.provider) {
      const p = providers[patch.provider];
      const sameTier = p.models.find((m) => m.tier === memberTier(current)) ?? p.models[0];
      role = { provider: p.id, model: sameTier.id, effort: p.efforts.includes(current.effort) ? current.effort : p.efforts.at(-1) === 'low' ? 'low' : 'medium' };
    }
    save({ ...state.settings, preset: 'custom', roles: { ...state.settings.roles, [id]: role } });
  }

  const memberTier = (role) => providers[role.provider]?.models.find((m) => m.id === role.model)?.tier;

  async function choosePreset(id) {
    if (id === state.settings.preset) return;
    if (id === 'custom') return save({ ...state.settings, preset: 'custom' }, 'Custom: change any role below');
    const roles = data.presets[id];
    return save({ ...state.settings, preset: id, roles: { ...state.settings.roles, ...roles } }, `${PRESET_TILES.find((t) => t.id === id).name} applied`);
  }

  const view = h('section', { class: 'ag-crew' });
  root.replaceChildren(view);

  // A guided walkthrough: first how a station gets built, then each crew in turn. Back and Next in
  // the step footer move between stages; past the last crew, Next goes on to the brief. The lineup at
  // the top shows which crew is on screen. The stage is kept for the session.
  const stages = [{ id: 'flow', label: 'How a station gets built', short: 'Overview' }, ...data.groups.map((g) => ({ id: g.id, label: g.name, short: g.name, group: g }))];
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
      h('header', { class: 'ag-crew-hero' },
        h('div', { class: 'ag-crew-hero-text' },
          h('p', { class: 'ag-eyebrow' }, 'Step 1 of 4'),
          h('h1', {}, 'Meet the crew'),
          h('p', { class: 'ag-lede' }, 'Four crews of bots turn your request into a working station.'),
          presetBar()),
        roster()),
      h('div', { class: `ag-stage is-${stage.id} ${enter ?? ''}`.trim(), 'aria-live': 'polite' },
        stage.id === 'flow'
          ? h('div', { class: 'ag-stage-flow' }, flowStrip(data.flow, memberById), totals(status.spent.total))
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
    const chosen = PRESET_TILES.find((t) => t.id === state.settings.preset) ?? PRESET_TILES[2];
    return h('div', { class: 'ag-preset-bar' },
      h('div', { class: 'ag-segment', role: 'radiogroup', 'aria-label': 'Preset' },
        PRESET_TILES.map((t) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(t.id === state.settings.preset), title: t.line, onclick: () => choosePreset(t.id) },
          icon(t.icon, 15), t.name))),
      h('button', {
        type: 'button', class: 'ag-switch', 'aria-pressed': String(state.advanced),
        onclick: () => {
          state.advanced = !state.advanced;
          localStorage.setItem(ADVANCED_KEY, state.advanced ? '1' : '0');
          paint();
        },
      }, h('span', { class: 'ag-switch-track' }, h('span', { class: 'ag-switch-thumb' })), 'Advanced'),
      h('small', { class: 'ag-preset-line' }, chosen.line));
  }

  const membersOf = (groupId) => data.crew.filter((m) => m.group === groupId);
  const countOf = (n) => `${n} ${n === 1 ? 'bot' : 'bots'}`;

  /** The lineup: one bot per crew on a floor line; the crew on screen steps forward. */
  function roster() {
    const at = stages[state.stage].id;
    return h('nav', { class: `ag-roster${at === 'flow' ? '' : ' has-current'}`, 'aria-label': 'The crews' },
      data.groups.map((g, i) => h('button', {
        type: 'button', class: `ag-roster-unit is-${g.id}${g.id === at ? ' is-current' : ''}`, style: { '--i': i },
        'aria-current': g.id === at ? 'step' : null, onclick: () => goStage(i + 1),
      }, botHead(g.id), h('strong', {}, shortName(g)), h('small', {}, countOf(membersOf(g.id).length)))));
  }

  /** One crew: its bot, name and size, then its members in the layout that suits the crew. */
  function bay(group) {
    const members = membersOf(group.id);
    return h('section', { class: `ag-bay is-${group.id}`, 'aria-labelledby': `bay-${group.id}-name` },
      h('header', { class: 'ag-bay-head' },
        botHead(group.id, 'is-small'),
        h('div', { class: 'ag-bay-title' },
          h('h2', { id: `bay-${group.id}-name` }, group.name),
          h('p', {}, group.summary)),
        h('span', { class: 'ag-bay-status' }, icon('bot', 13), countOf(members.length))),
      group.id === 'spec' ? feature(group, specBay(members))
        : group.id === 'running' ? feature(group, h('div', { class: 'ag-bay-body' }, members.map((m) => botCard(m, { wide: true }))))
          : group.id === 'scene' ? h('div', { class: 'ag-bay-body' }, members.map((m, i) => botCard(m, { lead: i === 0 })))
            : h('div', { class: 'ag-bay-body' }, members.map((m) => botCard(m))));
  }

  /** A small crew gets its bot at full size beside its cards, standing on a lit spot. */
  function feature(group, body) {
    return h('div', { class: 'ag-bay-feature' }, h('div', { class: 'ag-feature-bot' }, botHead(group.id, 'is-large')), body);
  }

  /** Clarifier hands the spec to the Spec writer: two cards and the handover between them. */
  function specBay(members) {
    const [first, ...rest] = members;
    return h('div', { class: 'ag-bay-body' },
      botCard(first),
      rest.length > 0 && h('div', { class: 'ag-handover', 'aria-hidden': 'true' }, h('span', {}, icon('arrow-right', 16)), h('small', {}, 'hands over')),
      rest.map((m) => botCard(m)));
  }

  function botCard(m, { lead = false, wide = false } = {}) {
    const spent = status.byRole[m.id] ?? 0;
    return h('article', { class: `ag-bot${lead ? ' is-lead' : ''}${wide ? ' is-wide' : ''}` },
      h('div', { class: 'ag-bot-top' },
        h('span', { class: `ag-avatar is-${m.group}` }, icon(m.icon, 18)),
        h('div', { class: 'ag-bot-name' },
          h('strong', {}, m.name),
          h('div', { class: 'ag-bot-chips' },
            h('span', { class: 'ag-chip is-quiet', title: `Can touch: ${m.canTouch.join(', ')}` }, AUTONOMY_LABEL[m.autonomy]))),
        h('span', { class: `ag-bot-spent${spent > 0 ? ' has-spend' : ''}`, title: 'Spent' }, money(spent))),
      h('p', { class: 'ag-bot-job' }, m.job),
      lead && phases(),
      wide ? h('div', { class: 'ag-bot-foot' }, config(m), flowTrace()) : config(m));
  }

  /** Runs on, model and (behind Advanced) effort; plain-code roles run locally for free. */
  function config(m) {
    if (!m.llm) return h('div', { class: 'ag-bot-config is-local' }, h('span', { class: 'ag-local' }, icon('cpu', 14), 'Local', h('span', { class: 'ag-local-sep' }), 'free'));
    const role = state.settings.roles[m.id];
    const p = providers[role.provider];
    const model = p.models.find((x) => x.id === role.model);
    return h('div', { class: `ag-bot-config${state.advanced ? ' has-effort' : ''}` },
      h('label', { class: 'ag-field' }, h('span', {}, 'Runs on'),
        select(`${m.name}: runs on`, data.providers.map((x) => ({ value: x.id, label: x.label })), role.provider, (v) => setRole(m.id, { provider: v })),
        !p.hasKey && h('small', { class: 'ag-nokey', title: `Add ${p.keyEnv} to .env` }, icon('key-round', 12), 'No key in .env')),
      h('label', { class: 'ag-field' }, h('span', {}, 'Model'),
        select(`${m.name}: model`, p.models.map((x) => ({ value: x.id, label: x.label })), role.model, (v) => setRole(m.id, { model: v })),
        h('small', { class: 'ag-price', title: 'USD per million tokens, input / output' }, model.price.output === 0 ? 'Replays recordings, free' : `${money(model.price.input)} in / ${money(model.price.output)} out`)),
      state.advanced && h('label', { class: 'ag-field' }, h('span', {}, 'Effort'),
        select(`${m.name}: effort`, p.efforts.map((e) => ({ value: e, label: e })), role.effort, (v) => setRole(m.id, { effort: v }))));
  }

  /** The lead Builder's three phases, each stopping at your approval. */
  function phases() {
    const steps = [['layers', 'Layout', 'Where each machine stands'], ['boxes', 'Machines', 'What does the work'], ['play', 'Process', 'How a unit moves through']];
    return h('ol', { class: 'ag-phases', 'aria-label': 'Build phases' },
      steps.map(([ic, name, line], i) => h('li', { style: { '--i': i } },
        h('span', { class: 'ag-phase-icon' }, icon(ic, 15)),
        h('div', {}, h('strong', {}, name), h('small', {}, line)),
        h('span', { class: 'ag-phase-gate', title: 'You approve before the next phase' }, icon('lock', 12)))));
  }

  /** The Orchestrator's own card shows the nodes it moves the work through. */
  function flowTrace() {
    return h('ol', { class: 'ag-trace', 'aria-label': 'Nodes' }, data.flow.map((s) => h('li', { class: s.gate ? 'is-gate' : '' }, h('code', {}, s.node))));
  }

  function totals(totalSpent) {
    const caps = state.settings.caps;
    const share = caps.total > 0 ? Math.min(1, totalSpent / caps.total) : 0;
    const capInput = (key, label, help) => h('label', { class: 'ag-cap' },
      h('span', { class: 'ag-cap-label' }, label),
      h('span', { class: 'ag-cap-field' }, h('span', {}, '$'), h('input', {
        type: 'number', min: '0', step: '0.05', value: caps[key].toFixed(2), inputmode: 'decimal',
        onchange: (e) => {
          const v = Number(e.target.value);
          if (!Number.isFinite(v) || v < 0) return toast('A cap is a dollar amount of 0 or more', 'error');
          save({ ...state.settings, caps: { ...caps, [key]: v } }, `${label} set to ${money(v)}`);
        },
      })),
      h('small', {}, help));
    return h('footer', { class: 'ag-totals' },
      h('div', { class: 'ag-total' },
        h('span', { class: 'ag-total-label' }, 'Spent in total'),
        h('div', { class: 'ag-total-figure' }, h('strong', {}, money(totalSpent)), h('span', {}, `of ${money(caps.total)} cap`)),
        h('div', { class: 'ag-meter', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': String(caps.total), 'aria-valuenow': String(totalSpent), 'aria-label': 'Spent of the total cap' },
          h('span', { style: { transform: `scaleX(${share})` } })),
        h('small', {}, `${status.calls.cached + status.calls.mock} answers replayed for free this session, ${status.calls.live} live calls.`)),
      h('div', { class: 'ag-caps' },
        capInput('session', 'Session cap', 'Stops a session before it spends more.'),
        capInput('station', 'Per station', 'One station never costs more than this.'),
        capInput('total', 'Total cap', 'Across every session, kept in the ledger.')));
  }

  paint();
}

function select(label, options, value, onChange) {
  return h('span', { class: 'ag-select' },
    h('select', { 'aria-label': label, onchange: (e) => onChange(e.target.value) },
      options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label))),
    icon('chevron-down', 14));
}

/** clarify → spec → approve (gate) → build → checks → fix ↺ checks */
function flowStrip(flow, memberById) {
  const fixAt = flow.findIndex((s) => s.loopsTo);
  const loopFrom = flow.findIndex((s) => s.node === flow[fixAt]?.loopsTo);
  return h('section', { class: 'ag-flow', 'aria-label': 'How a station gets built' },
    h('div', { class: 'ag-flow-head' },
      h('h2', {}, 'How a station gets built'),
      h('p', {}, 'Each crew hands its work to the next. Nothing is built before you approve the spec.')),
    h('ol', { class: 'ag-flow-steps', style: { '--n': flow.length } },
      h('li', { class: 'ag-flow-track', 'aria-hidden': 'true' }),
      flow.map((s, i) => {
        const by = s.by ? memberById[s.by] : null;
        return h('li', { class: `ag-step${s.gate ? ' is-gate' : ''}`, style: { '--i': i } },
          h('span', { class: 'ag-step-dot' }, icon(s.gate ? 'lock' : by?.icon ?? 'circle-check', 18)),
          h('strong', {}, s.label),
          h('small', {}, s.gate ? 'Nothing is built before this' : by?.name),
          h('code', {}, s.node));
      }),
      loopFrom >= 0 && h('li', { class: 'ag-flow-loop', style: { gridColumn: `${loopFrom + 1} / ${fixAt + 2}` }, 'aria-label': 'Fix loops back to checks', title: 'Fix sends the work back to checks until they pass, a few rounds at most, then hands it to you' },
        icon('refresh-ccw', 13), 'Until checks pass')));
}

const SHORT = { spec: 'Spec extraction', simulation: 'Simulation', scene: 'Scene', running: 'Orchestrator' };
const shortName = (group) => SHORT[group.id] ?? group.name;

/**
 * A crew's bot, drawn from plain shapes so each crew reads differently at a glance:
 * spec talks (round head, eyes, a mouth that speaks), simulation scans (a wide visor with a sweep),
 * scene builds (square head, one camera lens, side bolts), running signals (a tower of lights).
 */
function botHead(kind, size = '') {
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
