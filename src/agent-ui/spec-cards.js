// The spec as cards: big numbers, a top-down layout sketch, "Things I guessed", the process timeline,
// and the rest collapsed. Two buttons: Approve and Change something. Changes in chat come back as a
// JSON Patch with before / after; quick edits change one validated field; history keeps every version.
import { h, icon } from './dom.js';
import { thread } from './thread.js';

const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...children) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, v);
  for (const c of children.flat()) if (c) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
};

// Conveyor labels come from the server (the catalog's names stay out of page code); a key it did not
// send reads as words.
let TRANSPORT = {};
const words = (key) => { const w = String(key).replace(/([A-Z])/g, ' $1').toLowerCase(); return w[0].toUpperCase() + w.slice(1); };
const transportLabel = (key) => TRANSPORT[key] ?? words(key);
const STATION_M = 4.4;
const TRANSFER_M = 1.6;
const r2 = (v) => Math.round(v * 100) / 100;
const takt = (b) => 3600 / b.targetPerHour;
const lengthOf = (b) => r2(b.stations.reduce((sum, s) => sum + STATION_M * Math.max(1, Math.ceil(s.seconds / takt(b))) ** 0.5, 0) + TRANSFER_M * (b.stations.length - 1));

/** A value at a pointer, for people. */
export function show(pointer, value) {
  if (value === null) return pointer === '/line/maxLength' ? 'No limit' : 'none';
  if (pointer === '/line/transport') return transportLabel(value);
  if (pointer === '/line/beltHeight') return `${value} m`;
  if (pointer === '/shiftHours') return `${value} h`;
  if (pointer === '/targetPerHour') return `${value} per hour`;
  if (pointer === '/line/runSize') return `${value} units`;
  if (pointer.startsWith('/product/params/')) return `${Math.round(value * 1000)} mm`;
  if (pointer === '/product/params') return `${Math.round(value.height * 1000)} mm tall, ${Math.round((value.width ?? value.length ?? 0) * 1000)} mm wide`;
  if (pointer === '/quality/inspect') return value ? 'Inspect and reject' : 'No inspection';
  if (pointer === '/steps') return value.map((s) => s.name).join(' → ');
  if (pointer === '/product') return value?.key ?? value;
  if (Array.isArray(value)) return value.map((v) => (typeof v === 'object' ? v.name ?? v.title ?? JSON.stringify(v) : v)).join(', ');
  if (typeof value === 'object') return value.name ?? value.title ?? JSON.stringify(value);
  return String(value);
}

const EDIT = {
  '/line/runSize': { type: 'number', min: 1, max: 60, step: 1 },
  '/line/title': { type: 'text' },
  '/line/beltHeight': { type: 'number', min: 0.5, max: 1.3, step: 0.01 },
  '/line/maxLength': { type: 'number', min: 1, max: 400, step: 1, empty: null },
  '/shiftHours': { type: 'number', min: 1, max: 24, step: 0.5 },
  '/targetPerHour': { type: 'number', min: 1, max: 100000, step: 1 },
  '/quality/inspect': { type: 'boolean' },
  '/line/transport': { type: 'select', get options() { return Object.entries(TRANSPORT); } },
};

/** An inline editor for a validated field: click the value, change it, Enter saves. */
function editable(pointer, value, actions, { big = false, disabled = false } = {}) {
  const spec = EDIT[pointer];
  const shown = h('span', { class: big ? '' : 'ag-edit-value' }, big ? String(value ?? 'No limit') : show(pointer, value));
  if (!spec || disabled) return shown;
  const wrap = h('span', { class: `ag-edit${big ? ' is-big' : ''}` });
  const open = () => {
    let input;
    const save = (v) => actions.edit(pointer, v);
    if (spec.type === 'boolean') return save(!value);
    if (spec.type === 'select') {
      input = h('select', { class: 'ag-edit-input', onchange: (e) => save(e.target.value), onblur: () => wrap.replaceChildren(shown, pen) },
        spec.options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
    } else {
      input = h('input', { class: 'ag-edit-input', type: spec.type, value: value ?? '', min: spec.min, max: spec.max, step: spec.step,
        onkeydown: (e) => {
          if (e.key === 'Escape') wrap.replaceChildren(shown, pen);
          if (e.key !== 'Enter') return;
          const raw = e.target.value.trim();
          save(spec.type === 'number' ? (raw === '' && 'empty' in spec ? spec.empty : Number(raw)) : raw);
        },
        onblur: () => wrap.replaceChildren(shown, pen) });
    }
    wrap.replaceChildren(input);
    input.focus();
    input.select?.();
  };
  const pen = h('button', { type: 'button', class: 'ag-edit-pen', 'aria-label': `Edit ${pointer}`, onclick: open }, icon('pencil-line', 13));
  shown.addEventListener('dblclick', open);
  wrap.append(shown, pen);
  return wrap;
}

export function renderSpec(state, actions) {
  const s = state.session;
  const b = s.brief;
  if (s.transports) TRANSPORT = Object.fromEntries(s.transports);
  const approved = s.phase === 'approved';
  const changing = state.changing ?? false;
  const t = takt(b);
  const slow = new Set(b.stations.filter((x) => x.seconds > t).map((x) => x.id));
  const guessed = new Set(s.guesses.map((g) => g.pointer));
  const current = s.versions.find((v) => v.current);

  const toggleChange = () => {
    state.changing = !changing;
    actions.repaint();
  };

  const view = h('section', { class: `ag-spec${approved ? ' is-approved' : ''}` },
    h('header', { class: 'ag-spec-head' },
      h('div', { class: 'ag-spec-title' },
        h('div', { class: 'ag-spec-meta' },
          h('span', { class: `ag-chip ${approved ? 'is-soon' : 'is-quiet'}` }, approved ? icon('lock', 12) : icon('scroll-text', 12), approved ? `Approved, revision ${s.approvedRev}` : `Draft, revision ${current?.rev ?? 1}`),
          h('code', {}, `generated/${b.line.id}/`)),
        h('h1', {}, editable('/line/title', b.line.title, actions, { big: true, disabled: approved }))),
      h('div', { class: 'ag-spec-actions' },
        !approved && h('div', { class: 'ag-history' },
          h('button', { type: 'button', class: 'ag-icon-btn', 'aria-label': 'Undo', title: 'Undo', disabled: !s.canUndo || state.busy, onclick: () => actions.act('undo') }, icon('undo-2', 16)),
          historyMenu(s)),
        approved
          ? h('button', { type: 'button', class: 'ag-btn', onclick: actions.reset }, icon('plus', 16), 'New station')
          : [
            h('button', { type: 'button', class: `ag-btn${changing ? ' is-on' : ''}`, 'data-change-toggle': true, 'aria-expanded': String(changing), onclick: toggleChange }, icon('pencil-line', 16), 'Change something'),
            h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy || Boolean(s.pending), onclick: () => actions.act('approve') }, icon('check', 16), 'Approve'),
          ])),

    approved && h('div', { class: 'ag-approved' }, icon('shield-check', 18),
      h('p', {}, h('strong', {}, 'The spec is frozen. '), 'The Builder works from it next, station by station, and shows every change it makes as a diff against this revision.')),

    s.pending && pendingCard(s, state, actions),
    changing && !approved && h('div', { class: 'ag-change' }, thread({ thread: s.thread.slice(s.thread.findIndex((m) => m.from === 'specWriter')).slice(-8) }, state, actions, 'Say what to change, e.g. "add a label step after cap"')),

    h('div', { class: 'ag-numbers' },
      number('Units per hour', editable('/targetPerHour', b.targetPerHour, actions, { big: true, disabled: approved }), guessed.has('/targetPerHour') ? 'Guessed' : null),
      number('Takt', h('span', {}, `${r2(t)}`, h('small', {}, ' s')), 'Time per unit at every station'),
      number('Stations', h('span', {}, String(b.stations.length)), `${slow.size ? `${slow.size} run units side by side` : 'One per step'}`),
      number('Line length', h('span', {}, `≈ ${Math.round(lengthOf(b))}`, h('small', {}, ' m')), b.line.maxLength ? `Limit ${b.line.maxLength} m` : 'No limit set', b.line.maxLength && lengthOf(b) > b.line.maxLength)),

    h('div', { class: 'ag-spec-grid' },
      h('article', { class: 'ag-card ag-card-layout' },
        h('header', {}, h('h2', {}, 'Layout'), h('span', { class: 'ag-card-sub' }, `Top view, ${transportLabel(b.line.transport).toLowerCase()} between stations`)),
        layoutSketch(b, slow)),
      h('article', { class: 'ag-card ag-card-guesses' },
        h('header', {}, h('h2', {}, 'Things I guessed'), h('span', { class: 'ag-count' }, String(s.guesses.length))),
        s.guesses.length
          ? h('ul', { class: 'ag-guesses' }, s.guesses.map((g) => h('li', {},
            h('div', { class: 'ag-guess-top' }, h('code', {}, g.pointer), editable(g.pointer, g.value, actions, { disabled: approved })),
            h('p', {}, g.why))))
          : h('p', { class: 'ag-empty' }, 'Nothing: every value came from you.'))),

    h('article', { class: 'ag-card ag-card-process' },
      h('header', {}, h('h2', {}, 'Process'), h('span', { class: 'ag-card-sub ag-takt-key' }, `Takt ${r2(t)} s: each station must finish inside it`)),
      timeline(b, slow)),

    b.notes.length > 0 && h('div', { class: 'ag-banner' }, icon('triangle-alert', 16), h('div', {}, b.notes.map((n) => h('p', {}, n)))),
    s.notes.length > 0 && h('div', { class: 'ag-notes' }, icon('info', 14), h('div', {}, s.notes.map((n) => h('p', {}, n)))),

    h('details', { class: 'ag-card ag-more' },
      h('summary', {}, icon('chevron-down', 16), 'Everything else'),
      h('dl', { class: 'ag-facts' },
        fact('Product', `${b.product.key} (${b.product.kind}${b.product.type !== 'parametric' ? `: ${b.product.type}` : ''})`),
        Object.entries(b.product.params).map(([k, v]) => fact(`Product ${k}`, typeof v === 'number' && v < 2 ? `${Math.round(v * 1000)} mm` : String(v))),
        fact('Conveyor', editable('/line/transport', b.line.transport, actions, { disabled: approved })),
        fact('Run size', editable('/line/runSize', b.line.runSize, actions, { disabled: approved })),
        fact('Belt height', editable('/line/beltHeight', b.line.beltHeight, actions, { disabled: approved })),
        fact('Length limit', editable('/line/maxLength', b.line.maxLength, actions, { disabled: approved })),
        fact('Shift', editable('/shiftHours', b.shiftHours, actions, { disabled: approved })),
        fact('Inspection', editable('/quality/inspect', b.quality.inspect, actions, { disabled: approved }))),
      h('div', { class: 'ag-machines' }, b.stations.map((st) => h('div', {}, h('strong', {}, `${st.code} ${st.title}`), h('span', {}, st.machines.length ? st.machines.join(', ') : 'Builder decides')))),
      h('pre', { class: 'ag-json' }, JSON.stringify(b, null, 2))));
  return view;
}

const number = (label, value, sub, warn = false) => h('div', { class: `ag-number${warn ? ' is-warn' : ''}` }, h('span', { class: 'ag-number-label' }, label), h('div', { class: 'ag-number-value' }, value), sub && h('span', { class: 'ag-number-sub' }, sub));
const fact = (k, v) => [h('dt', {}, k), h('dd', {}, v)];

function historyMenu(s) {
  return h('details', { class: 'ag-history-menu' },
    h('summary', { 'aria-label': 'Version history', title: 'Version history' }, icon('history', 16), h('span', {}, `${s.versions.length}`)),
    h('ol', {}, [...s.versions].reverse().map((v) => h('li', { class: v.current ? 'is-current' : '' },
      h('span', { class: 'ag-rev' }, `r${v.rev}`),
      h('span', { class: 'ag-rev-note' }, v.note),
      h('time', { datetime: v.at }, new Date(v.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))))));
}

function pendingCard(s, state, actions) {
  return h('article', { class: 'ag-card ag-pending' },
    h('header', {}, h('h2', {}, icon('git-compare-arrows', 16), 'Proposed change'), h('span', { class: 'ag-card-sub' }, `“${s.pending.message}”`)),
    h('table', { class: 'ag-diff' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Field'), h('th', {}, 'Before'), h('th', {}, 'After'))),
      h('tbody', {}, s.pending.diff.map((d) => h('tr', { class: `is-${d.op}` },
        h('td', {}, h('span', { class: 'ag-op' }, d.op), h('code', {}, d.label)),
        h('td', { class: 'ag-before' }, d.op === 'add' ? '' : diffValue(d.path, d.from)),
        h('td', { class: 'ag-after' }, d.op === 'remove' ? '' : diffValue(d.path, d.value)))))),
    h('footer', {},
      h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.busy, onclick: () => actions.act('discard') }, icon('x', 16), 'Discard'),
      h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: () => actions.act('apply') }, icon('check', 16), 'Apply')));
}

/** A diff value: an array item by its name, a field as show() puts it. */
function diffValue(path, value) {
  if (/\/\d+$/.test(path) && value && typeof value === 'object') return value.title ?? value.name ?? JSON.stringify(value);
  return show(path, value);
}

/** Top view: stations as boxes along the flow, transfers between, units side by side where slow. */
function layoutSketch(b, slow) {
  const t = takt(b);
  const W = 760;
  const H = 210;
  const pad = 28;
  const total = lengthOf(b);
  const scale = (W - pad * 2) / Math.max(total, b.line.maxLength ?? 0, 1);
  const midY = 104;
  const g = [];
  let x = pad;
  g.push(svg('line', { x1: pad - 10, y1: midY, x2: W - pad + 10, y2: midY, class: 'sk-flow' }));
  b.stations.forEach((st, i) => {
    const copies = Math.max(1, Math.ceil(st.seconds / t));
    const w = STATION_M * copies ** 0.5 * scale;
    const boxH = 46 + Math.min(copies - 1, 3) * 16;
    const y = midY - boxH / 2;
    g.push(svg('g', { class: `sk-station${slow.has(st.id) ? ' is-slow' : ''}`, style: `--i:${i}` },
      svg('rect', { x, y, width: w, height: boxH, rx: 6 }),
      copies > 1 && Array.from({ length: Math.min(copies, 4) - 1 }, (_, k) => svg('line', { x1: x + 6, x2: x + w - 6, y1: y + ((k + 1) * boxH) / Math.min(copies, 4), y2: y + ((k + 1) * boxH) / Math.min(copies, 4), class: 'sk-lane' })),
      svg('text', { x: x + w / 2, y: y - 10, class: 'sk-code' }, st.code),
      svg('text', { x: x + w / 2, y: y + boxH + 18, class: 'sk-title' }, st.title),
      copies > 1 && svg('text', { x: x + w / 2, y: y + boxH + 33, class: 'sk-copies' }, `${copies} side by side`)));
    x += w;
    if (i < b.stations.length - 1) {
      const tw = TRANSFER_M * scale;
      g.push(svg('rect', { x, y: midY - 6, width: tw, height: 12, class: 'sk-transfer' }));
      x += tw;
    }
  });
  if (b.line.maxLength) {
    const lx = pad + b.line.maxLength * scale;
    g.push(svg('line', { x1: lx, x2: lx, y1: 22, y2: H - 18, class: 'sk-limit' }), svg('text', { x: lx - 6, y: 30, class: 'sk-limit-text' }, `${b.line.maxLength} m limit`));
  }
  g.push(svg('text', { x: pad, y: H - 6, class: 'sk-scale' }, `≈ ${Math.round(total)} m, flow left to right`));
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ag-sketch', role: 'img', 'aria-label': `Top view of ${b.stations.length} stations in a line` }, g);
}

/** The steps in order, each bar its time per unit, the takt as a line across. */
function timeline(b, slow) {
  const t = takt(b);
  const max = Math.max(t * 1.25, ...b.stations.map((s) => s.seconds));
  return h('ol', { class: 'ag-timeline', style: { '--takt': `${(t / max) * 100}%` } },
    b.stations.map((st, i) => h('li', { class: `ag-tl-row${slow.has(st.id) ? ' is-slow' : ''}`, style: { '--i': i } },
      h('span', { class: 'ag-tl-code' }, st.code),
      h('div', { class: 'ag-tl-what' }, h('strong', {}, st.title), h('span', {}, st.does)),
      h('div', { class: 'ag-tl-bar' }, h('span', { style: { width: `${(Math.min(st.seconds, max) / max) * 100}%` } })),
      h('span', { class: 'ag-tl-secs' }, `${st.seconds} s`))));
}
