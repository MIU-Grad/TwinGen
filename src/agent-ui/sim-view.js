// Step 5, Simulation (simulation crew, batch 7): the line's accepted SimPy model, run over many
// shifts on the same seeds. KPI cards and charts of the base case, the investments and what-ifs
// against it (each paired on the same seeds, with its 95 % range), the Analyst (a question → a
// plan you approve → code runs it → a report whose every number is checked), and the settings
// (the shift, the target, the money). Every number comes from results.json; the page only lays
// it out (sim-model.js). Batch 8: the shift theatre on top (sim-theatre.js) plays one shift on
// the line's 3D stations, alone or against another scenario on the same seed; "Show me" on the
// cards, charts, what-ifs and the report takes it to the moment that explains them.
import { h, icon, notice, toast } from './dom.js';
import { showInTheatre, theatreView } from './sim-theatre.js';
import { thread } from './thread.js';
import { money } from './api.js';
import {
  analystNow, cash, downtimeRows, investmentRows, lossSteps, markUnknown, num, numberCheckBadge, overviewStale, pct,
  planScenarios, shiftStrip, signed, simCards, stationRows, versus,
} from './sim-model.js';

const TYPE = { investment: 'Investment', capacity: 'Capacity', bottleneck: 'Bottleneck', breakdowns: 'Breakdowns', whatif: 'What-if' };

export function renderSim(state, actions) {
  const b = state.build;
  const sim = b?.simulation;
  if (!sim?.ready) {
    return notice({
      iconName: 'chart-network', title: 'Nothing to simulate yet',
      body: sim?.refusal ?? 'Build a line first: the digital twin opens once the Sim validator accepts the line\'s SimPy model.',
      action: h('a', { class: 'ag-btn is-primary is-small ag-notice-action', href: '#/build' }, 'Go to the build', icon('arrow-right', 14)),
    });
  }
  // The KPI cards need the overview: run it once, by itself, when there is none for these settings.
  const key = `${b.id}:${sim.rev}:${b.build?.sim?.finishedAt}`;
  if (overviewStale(sim) && !state.busy && state.simAuto !== key && sim.overview?.status !== 'failed') {
    state.simAuto = key;
    queueMicrotask(() => actions.simExperiment());
  }
  const results = sim.overview?.status === 'done' ? sim.overview.results : null;
  const stale = sim.overview && sim.overview.rev !== sim.rev;
  return h('section', { class: 'ag-sim' },
    head(state, sim, results, actions),
    sim.overview?.status === 'failed' && notice({ iconName: 'circle-alert', title: 'The shifts didn\'t run', body: sim.overview.error, action: h('button', { type: 'button', class: 'ag-btn is-primary is-small ag-notice-action', disabled: state.busy, onclick: () => actions.simExperiment() }, icon('refresh-ccw', 14), 'Try again') }),
    !results && sim.overview?.status !== 'failed' && runningCard(sim),
    results && [
      theatreView(state, sim, results, actions),
      stale && h('p', { class: 'ag-sim-stale' }, icon('info', 14), 'The settings changed since these shifts ran.', h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, onclick: () => actions.simExperiment() }, icon('refresh-ccw', 14), 'Run them again')),
      h('div', { class: 'ag-sim-cards' }, simCards(results, sim.stations).map((c) => card(c, SHOW[c.id]))),
      h('div', { class: 'ag-sim-grid' }, lossChart(results), stripChart(results)),
      h('div', { class: 'ag-sim-grid is-wide-first' }, stationTable(results, sim.stations), downtimeChart(results, sim.stations)),
    ],
    compareSection(state, sim, results, actions),
    analystSection(state, sim, actions),
    settingsSection(state, sim, actions));
}

// ---------- the head ----------

function head(state, sim, results, actions) {
  const o = sim.overview;
  return h('header', { class: 'ag-step-head ag-sim-head' },
    h('div', {},
      h('small', { class: 'ag-sim-eyebrow' }, h('i', { 'aria-hidden': 'true' }), 'Digital twin · Simulation'),
      h('h1', {}, state.build?.title || 'Production line'),
      h('p', { class: 'ag-lede' }, `The line's SimPy model runs ${results?.runs ?? 30} shifts, each on its own random seed, and code works out every number below with its 95 % range. A change is run on the same seeds, so the difference is the change's alone. Ask the Analyst a question, or try a what-if yourself.`),
      h('p', { class: 'ag-sim-meta' },
        h('span', { class: 'ag-chip is-quiet' }, icon(sim.mode === 'local' ? 'cpu' : 'shield-check', 12), sim.mode === 'local' ? 'A team-made model, run on this computer' : 'The crew\'s model, run in the no-network sandbox'),
        results && h('span', { class: 'ag-chip is-quiet' }, icon('clock', 12), `${results.shift.lengthHours} h shift, ${num(results.shift.plannedSeconds / 60)} planned minutes`),
        results && (results.operationsAssumed || results.economics.assumed) && h('span', { class: 'ag-chip is-warn' }, icon('triangle-alert', 12), `${results.operationsAssumed && results.economics.assumed ? 'The shift, the target and the money rates are' : results.operationsAssumed ? 'The shift and the target are' : 'The money rates are'} assumed: set them below`),
        o?.ms && h('span', { class: 'ag-chip is-quiet' }, `ran in ${num(o.ms / 1000, 1)} s`))),
    h('div', { class: 'ag-sim-head-actions' },
      results && h('button', { type: 'button', class: 'ag-btn is-primary', title: 'Plays the typical shift of the base case on the line\'s 3D stations, from the start', onclick: () => showInTheatre({ a: 'base', b: null, which: 'typical' }) }, icon('play', 16), 'Watch the typical shift'),
      h('button', { type: 'button', class: 'ag-btn', disabled: state.busy, onclick: () => actions.simExperiment() }, icon('refresh-ccw', 15), 'Run the shifts again')));
}

function runningCard(sim) {
  return h('div', { class: 'ag-card ag-sim-running', role: 'status' },
    h('span', { class: 'ag-sim-spin' }, icon('loader-circle', 22)),
    h('div', {}, h('strong', {}, 'Running the shifts'),
      h('p', { class: 'ag-muted' }, `The base case, ${sim.effective.economics.investments.length ? 'each investment, ' : ''}and the line without breakdowns: 30 shifts each, on the same seeds. ${sim.mode === 'local' ? 'A few seconds.' : 'About ten seconds in the sandbox.'}`)));
}

// ---------- the KPI cards ----------

/** Where each card's "Show me" goes: a shift and the moment in it that explains the number. */
const SHOW = {
  output: { which: 'typical', moment: 'output', hint: 'The typical shift, from the car that reaches the target' },
  oee: { which: 'worst', moment: 'oee', hint: 'The worst shift, at the bottleneck\'s longest breakdown' },
  contribution: { which: 'typical', moment: 'output', hint: 'The typical shift' },
  breakdowns: { which: 'worst', moment: 'breakdowns', hint: 'The worst shift, at its longest breakdown' },
  bottleneck: { which: 'typical', moment: 'bottleneck', hint: 'The queue before the bottleneck' },
};

/** A "Show me" button: the theatre jumps to a moment (and a shift, a scenario pair). */
const showMe = (request, label = 'Show me', hint = null) => h('button', { type: 'button', class: 'ag-sim-showme', title: hint ?? 'Plays the moment in the 3D view above', onclick: () => showInTheatre(request) }, icon('scan-eye', 12), label);

function card(c, show) {
  return h('article', { class: `ag-sim-card${c.tone ? ` is-${c.tone}` : ''}` },
    h('span', { class: 'ag-sim-card-label' }, c.label),
    h('strong', { class: 'ag-sim-card-value' }, c.value, c.unit && h('small', {}, ` ${c.unit}`)),
    c.range && h('span', { class: 'ag-sim-card-range' }, c.range),
    c.note && h('span', { class: 'ag-sim-card-note' }, c.tone && icon(c.tone === 'good' ? 'circle-check' : 'triangle-alert', 13), c.note),
    show && showMe({ a: 'base', b: null, which: show.which, moment: show.moment }, 'Show me', show.hint));
}

/** A chart's frame: its title, what it shows, the chart, and the same numbers as a table. */
function chartCard(title, lede, chart, table) {
  return h('article', { class: 'ag-card ag-sim-chart' },
    h('h3', {}, title), h('p', { class: 'ag-muted' }, lede), chart,
    table && h('details', { class: 'ag-sim-table-view' }, h('summary', {}, icon('layout-grid', 13), 'As a table'), table));
}

const table = (heads, rows) => h('table', { class: 'ag-sim-table' },
  h('thead', {}, h('tr', {}, heads.map((x) => h('th', {}, x)))),
  h('tbody', {}, rows.map((r) => h('tr', {}, r.map((x) => h('td', {}, x))))));

// ---------- the charts (plain HTML bars: one hue for the data, text in the text colours) ----------

/** Where the bottleneck's capacity went: a waterfall from its capacity down to the good output. */
function lossChart(results) {
  const steps = lossSteps(results);
  const scale = (v) => `${(v / steps.capacity) * 100}%`;
  const chart = h('div', { class: 'ag-sim-fall', role: 'img', 'aria-label': `Capacity ${num(steps.capacity, 1)} units a shift; ${steps.rows.filter((r) => r.kind === 'loss').map((r) => `${r.name} ${num(r.value, 1)}`).join(', ')}; good output ${num(steps.rows.at(-1).value, 1)}` },
    steps.rows.map((r) => h('div', { class: `ag-sim-fall-row is-${r.kind}`, title: `${r.name}: ${num(r.value, 1)} units a shift (${r.why})` },
      h('span', { class: 'ag-sim-fall-name' }, r.name),
      h('span', { class: 'ag-sim-fall-track' }, h('i', { style: { left: scale(r.from), width: r.value > 0 ? `max(2px, ${scale(r.value)})` : '0' } })),
      h('span', { class: 'ag-sim-fall-value' }, r.kind === 'loss' ? (r.value > 0 ? `−${num(r.value, 1)}` : '0') : num(r.value, 1)))));
  return chartCard('Where the bottleneck\'s shift went', 'Units a shift: what the bottleneck could make, each loss in turn, and the good output left (mean of the shifts).', chart,
    table(['', 'Units a shift', 'What it is'], steps.rows.map((r) => [r.name, num(r.value, 1), r.why])));
}

/** Each shift's good output as a dot, with the target as a dashed line. */
function stripChart(results) {
  const s = shiftStrip(results);
  if (!s) return null;
  const x = (v) => `${((v - s.min) / (s.max - s.min)) * 100}%`;
  const ticks = niceTicks(s.min, s.max, 4);
  const chart = h('div', { class: 'ag-sim-strip', role: 'img', 'aria-label': `${s.points.length} shifts from ${num(Math.min(...s.points.map((p) => p.output)))} to ${num(Math.max(...s.points.map((p) => p.output)))} good units; ${s.hits} reached the target` },
    h('div', { class: 'ag-sim-strip-plot' },
      ticks.map((t) => h('span', { class: 'ag-sim-strip-grid', style: { left: x(t) } })),
      s.target !== null && h('span', { class: 'ag-sim-strip-target', style: { left: x(s.target) } }, h('em', {}, `Target ${num(s.target)}`)),
      h('span', { class: 'ag-sim-strip-mean', style: { left: x(s.mean) } }),
      s.points.map((p, i) => h('button', { type: 'button', class: `ag-sim-dot${p.hit ? '' : ' is-miss'}`, style: { left: x(p.output), top: `${18 + (i % 5) * 9}px` }, onclick: () => showInTheatre({ a: 'base', b: null, seed: p.seed }), title: `Shift ${i + 1} (seed ${p.seed}): ${num(p.output)} good units${s.target !== null ? (p.hit ? ', reached the target' : ', below the target') : ''}. Click to watch it.` }))),
    h('div', { class: 'ag-sim-strip-axis' }, ticks.map((t) => h('span', { style: { left: x(t) } }, num(t)))));
  return chartCard(`${s.points.length} shifts, one dot each`, `Good units a shift. ${s.target !== null ? `${s.hits} of ${s.points.length} reach the target` : 'No target set'}; the short line is the mean, ${num(s.mean, 1)}. Click a dot to watch that shift.`, chart,
    table(['Shift', 'Seed', 'Good units', 'Target'], s.points.map((p, i) => [String(i + 1), String(p.seed), num(p.output), s.target === null ? '–' : p.hit ? 'reached' : 'missed'])));
}

/** Round tick values between lo and hi. */
function niceTicks(lo, hi, count) {
  const raw = (hi - lo) / count;
  const step = [1, 2, 5, 10].map((m) => m * 10 ** Math.floor(Math.log10(raw))).find((v) => v >= raw) ?? raw;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/** The stations: how busy each is, and why it waits. */
function stationTable(results, stations) {
  const rows = stationRows(results, stations);
  const bar = (share) => h('span', { class: 'ag-sim-meter', title: pct(share) }, h('i', { style: { width: `${Math.min(100, share * 100)}%` } }));
  return h('article', { class: 'ag-card ag-sim-chart' },
    h('h3', {}, 'The stations'),
    h('p', { class: 'ag-muted' }, 'Share of the shift each station works, waits for a unit (starved) or waits for room on the belt after it (blocked); minutes down; how often it limits the line.'),
    h('table', { class: 'ag-sim-table ag-sim-stations' },
      h('thead', {}, h('tr', {}, ['Station', 'Working', 'Starved', 'Blocked', 'Down', 'Bottleneck'].map((x) => h('th', {}, x)))),
      h('tbody', {}, rows.map((r) => h('tr', { class: r.bottleneck ? 'is-bottleneck' : '' },
        h('td', {}, h('strong', {}, r.code), ' ', h('span', { class: 'ag-muted' }, r.name), r.bottleneck && h('span', { class: 'ag-chip is-soon' }, 'bottleneck'), showMe({ a: 'base', b: null, which: 'typical', moment: 'station', station: r.id }, '', `Watch ${r.code} in the typical shift, at its longest breakdown`)),
        h('td', { class: 'ag-sim-num' }, bar(r.utilisation), pct(r.utilisation, 0)),
        h('td', { class: 'ag-sim-num' }, pct(r.starved, 0)),
        h('td', { class: 'ag-sim-num' }, pct(r.blocked, 0)),
        h('td', { class: 'ag-sim-num' }, `${num(r.downMinutes, 1)} min`),
        h('td', { class: 'ag-sim-num' }, pct(r.bottleneckShare, 0)))))));
}

/** The breakdown causes, longest first. */
function downtimeChart(results, stations) {
  const rows = downtimeRows(results, stations);
  if (!rows.length) return chartCard('Breakdowns', 'Nothing broke down in these shifts.', h('p', { class: 'ag-muted' }, 'No breakdown causes.'), null);
  const most = Math.max(...rows.map((r) => r.high));
  const chart = h('div', { class: 'ag-sim-bars' }, rows.map((r) => h('div', { class: 'ag-sim-bar-row', title: `${r.code} ${r.cause}: ${num(r.minutes, 1)} min a shift (95 % range ${num(r.low, 1)}–${num(r.high, 1)}), ${num(r.stops, 1)} stops` },
    h('span', { class: 'ag-sim-bar-name' }, h('strong', {}, r.code), ` ${r.cause}`),
    h('span', { class: 'ag-sim-bar-track' }, h('i', { style: { width: `${(r.minutes / most) * 100}%` } }), h('b', { style: { left: `${(r.low / most) * 100}%`, width: `${((r.high - r.low) / most) * 100}%` } })),
    h('span', { class: 'ag-sim-bar-value' }, `${num(r.minutes, 1)} min`, showMe({ a: 'base', b: null, which: 'worst', moment: 'station', station: r.station }, '', `Watch ${r.code}'s longest breakdown in the worst shift`)))));
  return chartCard('Breakdowns, by cause', 'Minutes down a shift (mean; the thin line is its 95 % range).', chart,
    table(['Station', 'Cause', 'Minutes a shift', '95 % range', 'Stops a shift'], rows.map((r) => [r.code, r.cause, num(r.minutes, 1), `${num(r.low, 1)}–${num(r.high, 1)}`, num(r.stops, 1)])));
}

// ---------- investments and what-ifs ----------

/** One scenario against the base case, with its play link when the 3D line can show it. */
function versusRow(row, { playable, currency, extra, actions, save = true }) {
  return h('li', { class: `ag-sim-vs is-${row.verdict}` },
    h('div', { class: 'ag-sim-vs-main' },
      h('strong', {}, row.name),
      h('span', { class: 'ag-sim-vs-gain' }, row.verdict === 'same' ? 'No clear change' : `${signed(row.gain)} units a shift`),
      h('p', { class: 'ag-muted' }, row.text),
      row.payback && h('p', { class: 'ag-sim-vs-pay' }, icon('wallet', 13), row.payback.shifts === null ? `At ${cash(row.price, currency)} it never pays back: it gains nothing.` : `Costs ${cash(row.price, currency)}: pays back in ${num(row.payback.shifts, 1)} shifts (${num(row.payback.weeks, 1)} weeks)`),
      extra),
    h('div', { class: 'ag-sim-vs-actions' },
      h('button', { type: 'button', class: 'ag-btn is-small', title: playable ? 'Plays the base case and this change on the same shift, one 3D view' : 'The 3D line can\'t build this change: it moves as the base case, and the colours, lanes and numbers are this scenario\'s', onclick: () => showInTheatre({ a: 'base', b: row.id, which: 'typical' }) }, icon('git-compare-arrows', 13), 'Compare in 3D'),
      !playable && h('span', { class: 'ag-chip is-quiet' }, 'numbers only in 3D'),
      save && actions && h('button', { type: 'button', class: 'ag-icon-btn', title: 'Save these changes as a named scenario', 'aria-label': `Save ${row.name}`, onclick: () => saveAs(actions, row.id, row.name) }, icon('folder', 14))));
}

/** Names a scenario's changes (a saved scenario: compare mode, what-ifs, the Analyst). */
async function saveAs(actions, scenario, suggestion) {
  const name = window.prompt('Name this scenario', suggestion);
  if (!name) return;
  if (await actions.simSave({ name, scenario })) toast(`Saved "${name}"`, 'ok');
}

function savedList(state, sim, actions) {
  if (!sim.saved?.length) return null;
  return h('div', { class: 'ag-card ag-sim-saved' },
    h('strong', {}, icon('folder', 15), 'Saved scenarios'),
    h('ul', {}, sim.saved.map((s) => h('li', {},
      h('div', {}, h('b', {}, s.name), h('code', {}, Object.entries(s.set).map(([p, v]) => `${p} = ${JSON.stringify(v)}`).join(', ')), !s.playable && h('span', { class: 'ag-chip is-quiet' }, 'numbers only in 3D')),
      h('div', { class: 'ag-sim-vs-actions' },
        h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => showInTheatre({ a: 'base', b: s.id, which: 'typical' }) }, icon('git-compare-arrows', 13), 'Compare in 3D'),
        h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, title: 'Runs it over the same 30 shifts as the base case', onclick: () => actions.simWhatIf({ saved: s.id }) }, icon('play', 13), 'Run 30 shifts'),
        h('button', { type: 'button', class: 'ag-icon-btn', disabled: state.busy, 'aria-label': `Forget ${s.name}`, title: 'Forget it', onclick: () => actions.simForget(s.id) }, icon('trash-2', 14)))))),
    h('p', { class: 'ag-muted' }, 'The Analyst knows them by name: ask about one and it uses its changes as they are.'));
}

function compareSection(state, sim, results, actions) {
  const currency = sim.effective.economics.currency;
  const investments = results ? investmentRows(results) : [];
  const playableOf = Object.fromEntries(sim.effective.economics.investments.map((i) => [i.id, i.playable]));
  const whatIfs = [...sim.whatIfs].reverse();
  return h('section', { class: 'ag-sim-section' },
    h('h2', {}, icon('git-compare-arrows', 18), 'Investments and what-ifs'),
    h('p', { class: 'ag-muted' }, 'Each change runs the same 30 shifts as the base case, so the difference is the change\'s alone. A difference whose 95 % range includes 0 is no clear change.'),
    investments.length > 0 && h('ul', { class: 'ag-sim-vs-list' }, investments.map((row) => versusRow(row, { playable: playableOf[row.id], currency, actions }))),
    whatIfForm(state, sim, actions),
    savedList(state, sim, actions),
    whatIfs.length > 0 && h('ul', { class: 'ag-sim-vs-list' }, whatIfs.map((w) => {
      if (w.status === 'running') return h('li', { class: 'ag-sim-vs is-running' }, h('div', { class: 'ag-sim-vs-main' }, h('strong', {}, w.name), h('p', { class: 'ag-muted' }, icon('loader-circle', 13), ' Running 30 shifts…')));
      if (w.status === 'failed') return h('li', { class: 'ag-sim-vs is-failed' }, h('div', { class: 'ag-sim-vs-main' }, h('strong', {}, w.name), h('p', { class: 'ag-sim-error' }, w.error)));
      const row = versus(w.scenario, { kpis: w.base.kpis }, currency);
      const stale = w.rev !== sim.rev;
      return versusRow(row, { playable: w.playable, currency, actions, save: !w.saved, extra: stale && h('p', { class: 'ag-sim-stale-note' }, 'Run on the settings before your last change.') });
    })));
}

function whatIfForm(state, sim, actions) {
  const options = sim.whatIfOptions;
  const draft = state.simWhatIf ?? (state.simWhatIf = { station: options.length - 1, field: 'mtbf:0', value: '' });
  const station = options[draft.station] ?? options[0];
  const field = station.fields.find((f) => f.key === draft.field) ?? station.fields[0];
  draft.field = field.key;
  const pick = (patch) => { Object.assign(state.simWhatIf, patch); actions.repaint(); };
  const value = h('input', { class: 'ag-input', type: 'number', step: String(field.step), min: field.min != null ? String(field.min) : null, max: field.max != null ? String(field.max) : null, value: draft.value === '' ? '' : String(draft.value), placeholder: String(field.value), 'aria-label': 'New value', oninput: (e) => { state.simWhatIf.value = e.target.value; } });
  const send = () => {
    const v = Number(value.value);
    if (value.value === '' || !Number.isFinite(v)) return value.focus();
    state.simWhatIf.value = '';
    return actions.simWhatIf({ station: station.index, field: field.key, value: v });
  };
  return h('form', { class: 'ag-card ag-sim-whatif', id: 'ag-sim-whatif', onsubmit: (e) => { e.preventDefault(); send(); } },
    h('strong', {}, icon('flask-conical', 15), 'Try a what-if'),
    h('label', { class: 'ag-field' }, h('span', {}, 'Station'),
      h('select', { class: 'ag-input', 'aria-label': 'Station', onchange: (e) => pick({ station: Number(e.target.value), field: options[Number(e.target.value)].fields[0].key, value: '' }) },
        options.map((o) => h('option', { value: String(o.index), selected: o.index === station.index }, `${o.code} ${o.name}`)))),
    h('label', { class: 'ag-field' }, h('span', {}, 'What changes'),
      h('select', { class: 'ag-input', 'aria-label': 'What changes', onchange: (e) => pick({ field: e.target.value, value: '' }) },
        station.fields.map((f) => h('option', { value: f.key, selected: f.key === field.key }, `${f.label} (now ${num(f.value, Number.isInteger(f.value) ? 0 : 1)}${f.unit ? ` ${f.unit}` : ''})`)))),
    h('label', { class: 'ag-field' }, h('span', {}, `New value${field.unit ? ` (${field.unit})` : ''}`), value),
    h('button', { type: 'submit', class: 'ag-btn is-primary', disabled: state.busy }, icon('play', 14), 'Run it'));
}

// ---------- the Analyst ----------

function analystSection(state, sim, actions) {
  const analyst = sim.analyst;
  const chosen = state.crew?.crew?.roles?.analyst;
  const onMock = (analyst?.runsOn ?? chosen?.runsOn) === 'mock';
  const working = analyst && ['thinking', 'running', 'writing'].includes(analyst.status);
  const items = (analyst?.thread ?? []).map((t) => ({ from: t.role === 'user' ? 'you' : 'analyst', text: t.kind === 'report' ? `${t.text}\n\nThe full report is below.` : t.text }));
  const suggestion = onMock && !(analyst?.thread?.length) ? sim.mockQuestion : null;
  const now = analystNow(analyst);
  return h('section', { class: 'ag-sim-section ag-sim-analyst' },
    h('div', { class: 'ag-sim-section-head' },
      h('h2', {}, icon('chart-column', 18), 'Ask the Analyst'),
      analyst?.thread?.length > 0 && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: () => actions.simRestart() }, icon('rotate-ccw', 13), 'New question')),
    h('p', { class: 'ag-muted' }, 'Ask about the line ("Should we buy a second ST3?", "What do breakdowns cost us?"). The Analyst plans an experiment; a checklist in code checks the plan; nothing runs until you press Run it. Code runs the shifts, the Analyst explains the results, and a number check rejects any number that isn\'t in them.'),
    onMock && h('p', { class: 'ag-muted ag-sim-mock' }, icon('flask-conical', 13), `Mock: the Analyst's plan and report are team-made saved answers (not a recorded Claude run); the checklist, the experiment and the number check are real.`),
    analyst?.why && notice({ iconName: 'flask-conical', title: 'No saved Analyst run for this line', body: analyst.why, action: h('a', { class: 'ag-btn is-small ag-notice-action', href: '#/crew' }, 'Meet the crew') }),
    h('div', { class: 'ag-sim-chat' },
      thread(items, state, { placeholder: 'Ask the Analyst about the line', onSend: (text) => actions.simAsk(text), typing: 'analyst', suggestion, draftKey: 'simAsk' }),
      now && h('p', { class: 'ag-sim-now', role: 'status' }, working && icon('loader-circle', 14), now)),
    analyst?.plan && planCard(state, analyst, actions),
    analyst?.report && reportCard(state, sim, analyst),
    analyst?.costUsd > 0 && h('p', { class: 'ag-muted' }, `The Analyst has cost ${money(analyst.costUsd)} in this conversation (at API prices).`));
}

function planCard(state, analyst, actions) {
  const plan = analyst.plan;
  const ok = !analyst.problems.length;
  const ran = ['running', 'writing', 'reported'].includes(analyst.status);
  return h('article', { class: `ag-card ag-sim-plan${ok ? '' : ' is-blocked'}` },
    h('header', {},
      h('span', { class: 'ag-chip is-soon' }, TYPE[plan.type] ?? plan.type),
      h('h3', {}, plan.question)),
    h('dl', { class: 'ag-facts ag-sim-plan-facts' },
      h('dt', {}, 'Scenarios'), h('dd', {}, h('ul', { class: 'ag-sim-plan-list' },
        h('li', {}, h('strong', {}, 'Base case'), ' and ', h('strong', {}, 'without breakdowns'), h('span', { class: 'ag-muted' }, ' (always run)')),
        planScenarios(analyst).map((s) => h('li', {}, h('strong', {}, s.name), s.price && h('span', { class: 'ag-muted' }, ` · price ${num(s.price)}`), h('code', {}, s.changes.join(', ')), !s.playable && h('span', { class: 'ag-muted' }, ' · can\'t be played in 3D'))))),
      h('dt', {}, 'KPIs'), h('dd', {}, plan.kpis.join(', ')),
      h('dt', {}, 'Runs'), h('dd', {}, `${plan.runs} shifts a scenario, on the same seeds; per ${plan.horizon}`),
      plan.assumptions.length > 0 && [h('dt', {}, 'Assumptions'), h('dd', {}, h('ul', { class: 'ag-sim-plan-list' }, plan.assumptions.map((a) => h('li', {}, a))))]),
    h('ul', { class: 'ag-sim-checks', 'aria-label': 'The checklist, checked by code' }, analyst.checks.map((c) => h('li', { class: c.ok ? 'is-ok' : 'is-fail' }, icon(c.ok ? 'circle-check' : 'circle-x', 14), h('span', {}, c.label), !c.ok && h('em', {}, c.detail)))),
    h('footer', {},
      ok ? h('p', { class: 'ag-muted' }, ran ? 'This plan has run.' : 'Every check passes. Nothing runs until you say so.') : h('p', { class: 'ag-sim-error' }, 'The plan still fails its checklist after two repairs: ask the Analyst to change it.'),
      !ran && h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy || !ok, onclick: () => actions.simRun() }, icon('play', 15), 'Run it')));
}

function reportCard(state, sim, analyst) {
  const report = analyst.report;
  const badge = numberCheckBadge(analyst);
  const marked = (text) => markUnknown(text, analyst.unknown).map((part) => (part.unknown ? h('mark', { class: 'ag-sim-unknown', title: 'Not in the results' }, part.text) : part.text));
  const compact = analyst.compact;
  const currency = compact?.currency ?? 'EUR';
  return h('article', { class: 'ag-card ag-sim-report' },
    h('header', {}, h('h3', {}, icon('file-text', 16), 'The Analyst\'s report'),
      h('span', { class: `ag-sim-badge is-${badge.ok ? 'ok' : 'bad'}` }, icon(badge.ok ? 'shield-check' : 'triangle-alert', 13), badge.text)),
    h('p', { class: 'ag-sim-answer' }, marked(report.answer)),
    report.sections.map((s) => h('section', {}, s.heading && h('h4', {}, s.heading), h('p', {}, marked(s.text)))),
    report.caveats.length > 0 && h('ul', { class: 'ag-sim-caveats' }, report.caveats.map((c) => h('li', {}, icon('info', 13), h('span', {}, marked(c))))),
    compact && h('details', { class: 'ag-sim-table-view', open: true },
      h('summary', {}, icon('layout-grid', 13), 'The numbers it was written from'),
      table(['Scenario', 'Good a shift', '95 % range', 'Against the base', 'Contribution', 'Payback', ''], compact.scenarios.map((s) => [
        s.name, num(s.kpis.output?.mean, 1), `${num(s.kpis.output?.low, 1)}–${num(s.kpis.output?.high, 1)}`,
        s.vsBase?.output ? `${signed(s.vsBase.output.mean)} (${signed(s.vsBase.output.changePercent)} %)` : '–',
        s.kpis.contribution ? cash(s.kpis.contribution.mean, currency, 1) : '–',
        s.payback ? (s.payback.shifts === null ? 'never' : `${num(s.payback.shifts, 1)} shifts`) : '–',
        s.kind === 'base' || s.kind === 'reference' ? ''
          : h('button', { type: 'button', class: 'ag-link ag-sim-nowrap', title: analyst.playable?.[s.id] ? 'Plays the base case and this scenario on the same shift, one 3D view' : 'The 3D line can\'t build it: it moves as the base case; the colours, lanes and numbers are this scenario\'s', onclick: () => showInTheatre({ a: 'base', b: s.id, which: 'typical' }) }, icon('scan-eye', 12), 'Show me'),
      ]))));
}

// ---------- the settings ----------

/** The settings form's draft, from what the server uses now (kept across repaints). */
function draftOf(state, sim) {
  if (state.simForm?.rev === sim.rev && state.simForm.build === state.build.id) return state.simForm;
  const { operations: o, economics: e } = sim.effective;
  state.simForm = {
    rev: sim.rev, build: state.build.id,
    ops: { lengthHours: o.lengthHours, breaks: o.breaks.map((x) => ({ ...x })), shiftsPerWeek: o.shiftsPerWeek, start: o.start, target: sim.settings.operations?.target ?? '' },
    money: { currency: e.currency, marginPerUnit: e.marginPerUnit, scrapCostPerUnit: e.scrapCostPerUnit, downtimeCostPerHour: e.downtimeCostPerHour, prices: Object.fromEntries(e.investments.map((i) => [i.id, i.price])) },
  };
  return state.simForm;
}

function settingsSection(state, sim, actions) {
  const draft = draftOf(state, sim);
  const { operations: o, economics: e } = sim.effective;
  const set = (section, key) => (ev) => { draft[section][key] = ev.target.value; };
  const input = (section, key, attrs = {}) => h('input', { class: 'ag-input', type: 'number', value: String(draft[section][key] ?? ''), oninput: set(section, key), ...attrs });
  const save = (which) => {
    const body = {
      operations: which === 'ops' ? { ...draft.ops, lengthHours: Number(draft.ops.lengthHours), shiftsPerWeek: Number(draft.ops.shiftsPerWeek), target: draft.ops.target === '' ? null : Number(draft.ops.target), breaks: draft.ops.breaks.map((x) => ({ name: x.name, afterHours: Number(x.afterHours), minutes: Number(x.minutes) })) } : sim.settings.operations,
      economics: which === 'money' ? { ...draft.money, marginPerUnit: Number(draft.money.marginPerUnit), scrapCostPerUnit: Number(draft.money.scrapCostPerUnit), downtimeCostPerHour: Number(draft.money.downtimeCostPerHour) } : sim.settings.economics,
    };
    actions.simSettings(body);
  };
  const reset = (which) => actions.simSettings({ operations: which === 'ops' ? null : sim.settings.operations, economics: which === 'money' ? null : sim.settings.economics });
  const assumed = (flag) => (flag ? h('span', { class: 'ag-chip is-warn' }, 'assumed') : h('span', { class: 'ag-chip is-soon' }, 'yours'));
  return h('section', { class: 'ag-sim-section' },
    h('h2', {}, icon('settings-2', 18), 'Settings'),
    h('p', { class: 'ag-muted' }, 'The shift, the target and the money the KPIs use. Until you set them they are placeholders, marked assumed in every result and report. Saving runs nothing: the cards say when to run the shifts again.'),
    h('div', { class: 'ag-sim-grid' },
      h('form', { class: 'ag-card ag-sim-settings', onsubmit: (ev) => { ev.preventDefault(); save('ops'); } },
        h('header', {}, h('h3', {}, icon('clock', 15), 'The shift'), assumed(o.assumed)),
        h('div', { class: 'ag-sim-fields' },
          h('label', { class: 'ag-field' }, h('span', {}, 'Length (hours)'), input('ops', 'lengthHours', { min: '1', max: '12', step: '0.5', 'aria-label': 'Shift length' })),
          h('label', { class: 'ag-field' }, h('span', {}, 'Shifts a week'), input('ops', 'shiftsPerWeek', { min: '1', max: '21', step: '1', 'aria-label': 'Shifts a week' })),
          h('label', { class: 'ag-field' }, h('span', {}, 'The line at the start'),
            h('select', { class: 'ag-input', 'aria-label': 'The line at the start', onchange: set('ops', 'start') }, [['empty', 'Empty (fills up first)'], ['running', 'Running (warmed up)']].map(([v, l]) => h('option', { value: v, selected: draft.ops.start === v }, l)))),
          h('label', { class: 'ag-field' }, h('span', {}, `Target a shift (empty: ${num(o.targetAssumed ? o.target : null)} by default)`), input('ops', 'target', { min: '1', step: '1', placeholder: String(o.target ?? ''), 'aria-label': 'Target a shift' }))),
        h('div', { class: 'ag-sim-breaks' },
          h('span', { class: 'ag-muted' }, 'Breaks'),
          draft.ops.breaks.map((x, i) => h('div', { class: 'ag-sim-break' },
            h('input', { class: 'ag-input', value: x.name, 'aria-label': `Break ${i + 1} name`, oninput: (ev) => { x.name = ev.target.value; } }),
            h('label', {}, 'after', h('input', { class: 'ag-input', type: 'number', step: '0.25', value: String(x.afterHours), 'aria-label': `Break ${i + 1} starts after (hours)`, oninput: (ev) => { x.afterHours = ev.target.value; } }), 'h,'),
            h('label', {}, h('input', { class: 'ag-input', type: 'number', step: '5', value: String(x.minutes), 'aria-label': `Break ${i + 1} minutes`, oninput: (ev) => { x.minutes = ev.target.value; } }), 'min'),
            h('button', { type: 'button', class: 'ag-icon-btn', 'aria-label': `Remove break ${i + 1}`, onclick: () => { draft.ops.breaks.splice(i, 1); actions.repaint(); } }, icon('x', 14)))),
          h('button', { type: 'button', class: 'ag-btn is-small is-ghost', onclick: () => { draft.ops.breaks.push({ name: `Break ${draft.ops.breaks.length + 1}`, afterHours: 2, minutes: 15 }); actions.repaint(); } }, icon('plus', 13), 'Add a break')),
        h('footer', {},
          !o.assumed && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: () => reset('ops') }, 'Back to the defaults'),
          h('button', { type: 'submit', class: 'ag-btn is-primary is-small', disabled: state.busy }, 'Save the shift'))),
      h('form', { class: 'ag-card ag-sim-settings', onsubmit: (ev) => { ev.preventDefault(); save('money'); } },
        h('header', {}, h('h3', {}, icon('coins', 15), 'The money'), assumed(e.assumed)),
        h('div', { class: 'ag-sim-fields' },
          h('label', { class: 'ag-field' }, h('span', {}, 'Currency'), h('input', { class: 'ag-input', value: draft.money.currency, maxlength: 3, 'aria-label': 'Currency', oninput: set('money', 'currency') })),
          h('label', { class: 'ag-field' }, h('span', {}, 'Margin a good unit'), input('money', 'marginPerUnit', { min: '0', step: '0.01', 'aria-label': 'Margin a good unit' })),
          h('label', { class: 'ag-field' }, h('span', {}, 'Cost of a scrapped unit'), input('money', 'scrapCostPerUnit', { min: '0', step: '0.01', 'aria-label': 'Cost of a scrapped unit' })),
          h('label', { class: 'ag-field' }, h('span', {}, 'Cost of an hour down'), input('money', 'downtimeCostPerHour', { min: '0', step: '1', 'aria-label': 'Cost of an hour down' })),
          e.investments.map((i) => h('label', { class: 'ag-field' }, h('span', {}, `Price: ${i.name}`),
            h('input', { class: 'ag-input', type: 'number', min: '1', step: '100', value: String(draft.money.prices[i.id] ?? ''), 'aria-label': `Price of ${i.name}`, oninput: (ev) => { draft.money.prices[i.id] = ev.target.value; } })))),
        h('footer', {},
          !e.assumed && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: () => reset('money') }, 'Back to the defaults'),
          h('button', { type: 'submit', class: 'ag-btn is-primary is-small', disabled: state.busy }, 'Save the money')))));
}

