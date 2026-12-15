// Meet the crew, step 1: a guided walkthrough. How a station gets built, then one crew at a time,
// each a card per role (Runs on, Model or saved run, Effort behind Advanced, Spent); the lineup of
// crew bots at the top shows where you are. Choices are saved through PUT /agent-api/crew into
// agent/config/crew.json; Claude runs in the sandbox on the subscription (D28), with no key here.
import markUrl from '../assets/twingen-mark.png';
import { api, ApiUnavailable, money } from './api.js';
import { h, icon, notice, toast } from './dom.js';
import { FLOW, GROUPS, PRESET_ICONS, crewMembers, roleChoices, sandboxProblem, withRole } from './model.js';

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
  const presetTiles = [...data.presets, { id: 'custom', name: 'Custom', detail: 'Pick where each role runs, its model and effort below.' }];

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

  async function choosePreset(id) {
    if (id === data.preset) return;
    if (id === 'custom') return toast('Custom: change any role below');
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
          ? h('div', { class: 'ag-stage-flow' }, flowStrip(FLOW, memberById), totals())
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
    const chosen = presetTiles.find((t) => t.id === data.preset) ?? presetTiles.at(-1);
    return h('div', { class: 'ag-preset-bar' },
      h('div', { class: 'ag-segment', role: 'radiogroup', 'aria-label': 'Preset' },
        presetTiles.map((t) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(t.id === data.preset), title: t.detail, onclick: () => choosePreset(t.id) },
          icon(PRESET_ICONS[t.id] ?? 'settings-2', 15), t.name))),
      h('button', {
        type: 'button', class: 'ag-switch', 'aria-pressed': String(Boolean(data.crew.advanced)),
        title: 'Show the effort level of every role',
        onclick: () => save({ ...data.crew, advanced: !data.crew.advanced }, data.crew.advanced ? 'Effort hidden' : 'Effort shown'),
      }, h('span', { class: 'ag-switch-track' }, h('span', { class: 'ag-switch-thumb' })), 'Advanced'),
      h('small', { class: 'ag-preset-line' }, chosen.detail));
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
    return h('div', { class: `ag-bot-config${data.crew.advanced ? ' has-effort' : ''}` },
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
        check(health ? health.image && health.token : null, 'Sandbox', !health ? 'Unknown' : !health.image ? 'Image not built (agent/pilot/README.md)' : health.token ? 'Image built, signed in' : `Not signed in: no token in ${health.tokenFile}`),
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
