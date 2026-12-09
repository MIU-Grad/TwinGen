// Meet the crew: the flow strip, the presets, and one row per role (Role, Runs on, Model, Effort
// behind Advanced, Spent), with the total against the spending cap. Choices are saved through
// PUT /api/crew into agent/config/crew.json; keys stay in .env on the server.
import { api, ApiUnavailable, money } from './api.js';
import { h, icon, notice, toast } from './dom.js';

const ADVANCED_KEY = 'twingen.agent.advanced';

const PRESET_TILES = [
  { id: 'best', name: 'Best quality', icon: 'sparkles', line: 'Claude Opus 5.5 on every role, at the effort each job needs.' },
  { id: 'balanced', name: 'Balanced', icon: 'scale', line: 'Sonnet 5.5 builds and fixes. Haiku 5.5 does the talking.' },
  { id: 'custom', name: 'Custom', icon: 'settings-2', line: 'Pick the provider, model and effort per role below.' },
];

const AUTONOMY_LABEL = { talks: 'Talks with you', 'one step': 'One step', 'works in a loop': 'Works in a loop' };

export async function renderCrew(root, { refreshSpend }) {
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

  function paint() {
    const totalSpent = status.spent.total;
    const missingKeys = [...new Set(Object.values(state.settings.roles).map((r) => r.provider))].filter((p) => !providers[p]?.hasKey);
    view.replaceChildren(
      h('header', { class: 'ag-head' },
        h('p', { class: 'ag-eyebrow' }, 'Settings'),
        h('h1', {}, 'Meet the crew'),
        h('p', { class: 'ag-lede' }, 'Who turns your request into a working station, what each one runs on, and what it may spend.')),
      flowStrip(data.flow, memberById),
      h('div', { class: 'ag-controls' },
        h('div', { class: 'ag-presets', role: 'radiogroup', 'aria-label': 'Preset' },
          PRESET_TILES.map((t) => {
            const on = state.settings.preset === t.id;
            return h('button', { type: 'button', class: 'ag-preset', role: 'radio', 'aria-checked': String(on), onclick: () => choosePreset(t.id) },
              h('span', { class: 'ag-preset-icon' }, icon(t.icon, 18)),
              h('span', { class: 'ag-preset-text' }, h('strong', {}, t.name), h('small', {}, t.line)),
              h('span', { class: 'ag-preset-check' }, icon('check', 14)));
          })),
        h('button', {
          type: 'button', class: 'ag-switch', 'aria-pressed': String(state.advanced),
          onclick: () => {
            state.advanced = !state.advanced;
            localStorage.setItem(ADVANCED_KEY, state.advanced ? '1' : '0');
            paint();
          },
        }, h('span', { class: 'ag-switch-track' }, h('span', { class: 'ag-switch-thumb' })), 'Advanced')),
      missingKeys.length ? keyBanner(missingKeys.map((p) => providers[p])) : null,
      crewTable(),
      totals(totalSpent),
    );
  }

  function crewTable() {
    const cols = state.advanced ? 5 : 4;
    const table = h('table', { class: `ag-table${state.advanced ? ' show-effort' : ''}` },
      h('colgroup', {}, h('col', { class: 'c-role' }), h('col', { class: 'c-runs' }), h('col', { class: 'c-model' }), state.advanced && h('col', { class: 'c-effort' }), h('col', { class: 'c-spent' })),
      h('thead', {}, h('tr', {},
        h('th', { scope: 'col' }, 'Role'), h('th', { scope: 'col' }, 'Runs on'), h('th', { scope: 'col' }, 'Model'),
        state.advanced && h('th', { scope: 'col' }, 'Effort'), h('th', { scope: 'col', class: 'num' }, 'Spent'))));
    let i = 0;
    for (const group of data.groups) {
      const members = data.crew.filter((m) => m.group === group.id);
      const ready = members.filter((m) => m.status === 'ready').length;
      const body = h('tbody', { class: 'ag-group-body' },
        h('tr', { class: 'ag-group' }, h('th', { colspan: cols, scope: 'rowgroup' },
          h('span', { class: 'ag-group-name' }, group.name),
          h('span', { class: 'ag-group-summary' }, group.summary),
          h('span', { class: 'ag-group-count' }, ready === members.length ? `${members.length} ready` : ready === 0 ? 'Coming soon' : `${ready} of ${members.length} ready`))));
      for (const m of members) body.append(memberRow(m, i++));
      table.append(body);
    }
    return h('div', { class: 'ag-table-wrap' }, table);
  }

  function memberRow(m, index) {
    const soon = m.status === 'coming soon';
    const role = state.settings.roles[m.id];
    const spent = status.byRole[m.id] ?? 0;
    const cells = [
      h('td', { class: 'ag-role' },
        h('span', { class: 'ag-role-icon' }, icon(m.icon, 18)),
        h('div', { class: 'ag-role-text' },
          h('div', { class: 'ag-role-name' }, h('strong', {}, m.name), soon && h('span', { class: 'ag-chip is-soon' }, 'Coming soon'),
            h('span', { class: 'ag-chip is-quiet', title: `Can touch: ${m.canTouch.join(', ')}` }, AUTONOMY_LABEL[m.autonomy])),
          h('p', {}, m.job),
          m.note && h('p', { class: 'ag-role-note' }, icon('info', 13), m.note))),
    ];
    if (!m.llm) {
      cells.push(h('td', { colspan: state.advanced ? 3 : 2 }, h('span', { class: 'ag-local' }, icon('cpu', 14), 'Local', h('span', { class: 'ag-local-sep' }), 'free')));
    } else {
      const p = providers[role.provider];
      const model = p.models.find((x) => x.id === role.model);
      cells.push(
        h('td', {},
          select(`${m.name}: runs on`, data.providers.map((x) => ({ value: x.id, label: x.label })), role.provider, (v) => setRole(m.id, { provider: v })),
          !p.hasKey && h('span', { class: 'ag-nokey', title: `Add ${p.keyEnv} to .env` }, icon('key-round', 12), 'No key in .env')),
        h('td', {},
          select(`${m.name}: model`, p.models.map((x) => ({ value: x.id, label: x.label })), role.model, (v) => setRole(m.id, { model: v })),
          h('span', { class: 'ag-price', title: 'USD per million tokens, input / output' }, model.price.output === 0 ? 'Replays recordings, free' : `${money(model.price.input)} in / ${money(model.price.output)} out`)),
      );
      if (state.advanced) cells.push(h('td', {}, select(`${m.name}: effort`, p.efforts.map((e) => ({ value: e, label: e })), role.effort, (v) => setRole(m.id, { effort: v }))));
    }
    cells.push(h('td', { class: `num ag-spent${spent > 0 ? ' has-spend' : ''}` }, money(spent)));
    return h('tr', { class: `ag-row${soon ? ' is-soon' : ''}`, style: { '--i': index } }, cells);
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

function keyBanner(missing) {
  return h('div', { class: 'ag-banner' }, icon('key-round', 16),
    h('p', {}, h('strong', {}, `${missing.map((p) => p.label).join(' and ')} ${missing.length > 1 ? 'have' : 'has'} no key yet.`),
      ` Roles on ${missing.length > 1 ? 'them' : 'it'} stop before calling out. Add ${missing.map((p) => p.keyEnv).join(' or ')} to .env, or keep them on Mock for a free run.`));
}

/** clarify → spec → approve (gate) → build → checks → fix ↺ checks */
function flowStrip(flow, memberById) {
  const fixAt = flow.findIndex((s) => s.loopsTo);
  const loopFrom = flow.findIndex((s) => s.node === flow[fixAt]?.loopsTo);
  return h('section', { class: 'ag-flow', 'aria-label': 'How a station gets built' },
    h('div', { class: 'ag-flow-head' },
      h('h2', {}, 'How a station gets built'),
      h('span', { class: 'ag-chip is-quiet' }, icon('workflow', 13), 'LangGraph: coming soon')),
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

function skeleton() {
  return h('section', { class: 'ag-crew is-loading', 'aria-busy': 'true' },
    h('div', { class: 'ag-skel ag-skel-title' }), h('div', { class: 'ag-skel ag-skel-flow' }),
    h('div', { class: 'ag-skel-row' }, [0, 1, 2].map(() => h('div', { class: 'ag-skel ag-skel-tile' }))),
    [0, 1, 2, 3, 4, 5].map(() => h('div', { class: 'ag-skel ag-skel-line' })));
}
