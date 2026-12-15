// The station spec (D27), read in four tabs so it never arrives as one long page:
//   Overview   the headline figures, the top view with its numbered legend, and a way into the rest
//   Guesses    what the Spec writer had to guess, as cards by section (the part to read before approving)
//   Process    the steps in order, by phase, each bar where it falls in the cycle
//   Everything else  the products, targets, equipment, acceptance criteria and the raw spec
// Two buttons: Approve and Change something. A change asked in chat comes back from the Spec
// writer as a before / after you apply or discard; the history keeps every revision, and Undo goes
// back one (D12, as a new revision).
import { h, icon } from './dom.js';
import { thread } from './thread.js';
import { readingView } from './reading.js';
import { changeRow, guessSections, guessesOf, layoutPlan, phasesOf, preparingNote, previousRevision, specNumbers, specThread, timelineOf } from './model.js';

const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...children) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v);
  for (const c of children.flat()) if (c) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
};
const r2 = (v) => Math.round(v * 100) / 100;

const WRITING_STEPS = [
  ['scan-text', 'Reading the brief', 'Every topic, its value and where it came from'],
  ['layout-grid', 'Placing the equipment', 'Kit parts first, sized to the product and the floor'],
  ['workflow', 'Writing the process', 'Every step in order, with its time and states'],
  ['shield-check', 'Checking the spec', 'Schema, cross-checks, reach and the acceptance criteria'],
];

/** How many stations the confirmed brief has (a line of several gets a line spec too, step 1.3). */
const lineCount = (build) => build.clarifier?.brief?.stations?.length ?? 1;

/** While the Spec writer writes the first spec. */
export function writingView(build, since = null) {
  return readingView('', {
    title: 'Writing the documents',
    lede: lineCount(build) > 1
      ? `The Spec writer is turning the brief for ${build.title} into the line spec, then one station spec for each of its ${lineCount(build)} stations. A line takes a few minutes.`
      : `The Spec writer is turning the brief for ${build.title} into the station spec. A spec takes a minute or two.`,
    steps: WRITING_STEPS,
    every: build.spec?.runsOn === 'mock' ? 400 : 9000,
    since,
    kind: 'spec',
    status: ['Sizing the equipment to the product', 'Placing it on the floor', 'Timing every step', 'Writing the acceptance criteria', 'Running the spec checks'],
    ...preparingNote(build),
  });
}

const TABS = [
  { id: 'overview', label: 'Overview', icon: 'layout-grid' },
  { id: 'guesses', label: 'Guesses', icon: 'lightbulb' },
  { id: 'process', label: 'Process', icon: 'workflow' },
  { id: 'details', label: 'Everything else', icon: 'list-checks' },
];

/**
 * One station spec. `doc` and `embedded` show one station of a line (line-docs.js): its title, its
 * own problems and the four tabs; approving, changing and the history belong to the whole line.
 */
export function renderSpec(state, actions, { doc = null, embedded = false } = {}) {
  const s = doc ?? state.build.spec;
  const spec = s.current;
  const meta = spec.meta;
  const approved = meta.status === 'approved';
  const changing = state.changing ?? false;
  const back = previousRevision(s);
  const tab = TABS.some((t) => t.id === state.specTab) ? state.specTab : 'overview';
  const go = (id) => { state.specTab = id; actions.repaint(); };
  const guesses = guessesOf(s.assumptions ?? []);
  const t = timelineOf(spec);
  const counts = { guesses: guesses.length, process: t.rows.length };
  // A tab animates in when it is opened, not on every repaint.
  const fresh = state.lastTab !== tab;
  state.lastTab = tab;

  const toggleChange = () => {
    state.changing = !changing;
    actions.repaint();
  };

  const body = {
    overview: () => overview(spec, guesses, t, go),
    guesses: () => guessesTab(guesses, state, actions),
    process: () => processTab(spec, t),
    details: () => detailsTab(spec),
  }[tab]();

  return h('section', { class: `ag-spec${approved ? ' is-approved' : ''}` },
    h('header', { class: 'ag-spec-head' },
      h('div', { class: 'ag-spec-title' },
        h('div', { class: 'ag-spec-meta' },
          h('span', { class: `ag-chip ${approved ? 'is-soon' : 'is-quiet'}` }, approved ? icon('lock', 12) : icon('scroll-text', 12), approved ? `Approved, revision ${meta.revision}` : `Draft, revision ${meta.revision}`),
          h('code', {}, `${meta.code} · ${meta.id}`)),
        h('h1', {}, meta.name),
        h('p', { class: 'ag-lede' }, meta.summary)),
      !embedded && h('div', { class: 'ag-spec-actions' },
        !approved && h('div', { class: 'ag-history' },
          h('button', { type: 'button', class: 'ag-icon-btn', 'aria-label': 'Undo', title: back ? `Back to revision ${back}` : 'Nothing to undo', disabled: !back || state.busy || Boolean(s.proposal), onclick: () => actions.specRevert(back) }, icon('undo-2', 16)),
          historyMenu(s, state, actions, approved)),
        approved
          ? h('button', { type: 'button', class: 'ag-btn', onclick: actions.reset }, icon('plus', 16), 'New station')
          : [
            h('button', { type: 'button', class: `ag-btn${changing ? ' is-on' : ''}`, 'data-change-toggle': true, 'aria-expanded': String(changing), onclick: toggleChange }, icon('pencil-line', 16), 'Change something'),
            h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy || !s.approvable, title: s.approvable ? 'Freeze this revision: the Builder works from it' : s.problems.length ? 'The checks still list problems' : 'Apply or discard the change shown first', onclick: actions.specApprove }, icon('check', 16), 'Approve'),
          ])),

    approved && !embedded && h('div', { class: 'ag-approved' }, icon('shield-check', 18),
      h('p', {}, h('strong', {}, 'The spec is frozen. '), 'The Builder works from this revision in its sandbox, and the checks and the visual review judge the station against its acceptance criteria.')),

    s.problems.length > 0 && h('div', { class: 'ag-banner is-danger', role: 'alert' }, icon('circle-alert', 16),
      h('div', {}, h('p', {}, h('strong', {}, embedded ? 'The checks found problems in this station. ' : 'The checks found problems, so it cannot be approved yet. '), 'Ask the Spec writer to fix them.'), h('ul', {}, s.problems.map((p) => h('li', {}, p))))),

    !embedded && s.proposal && pendingCard(s, state, actions),
    !embedded && changing && !approved && h('div', { class: 'ag-change' }, thread(specThread(s).slice(-8), state, { placeholder: 'Say what to change, e.g. "make it faster: one unit every 15 seconds"', onSend: actions.specChange, typing: 'specWriter', suggestion: s.suggestion, draftKey: 'specDraft' })),

    h('nav', { class: 'ag-tabs', role: 'tablist', 'aria-label': 'Spec sections' }, TABS.map((x) => h('button', {
      type: 'button', role: 'tab', class: `ag-tab${x.id === tab ? ' is-on' : ''}`, 'aria-selected': String(x.id === tab), onclick: () => go(x.id),
    }, icon(x.icon, 15), x.label, counts[x.id] != null && h('b', { class: x.id === 'guesses' && counts.guesses ? 'is-warn' : '' }, String(counts[x.id]))))),
    h('div', { class: `ag-tab-body${fresh ? ' is-fresh' : ''}`, role: 'tabpanel' }, body),
    s.warnings?.length > 0 && h('div', { class: 'ag-notes' }, icon('info', 14), h('div', {}, s.warnings.map((w) => h('p', {}, w)))));
}

// ---------- overview ----------

function overview(spec, guesses, t, go) {
  const n = specNumbers(spec);
  const sections = guessSections(guesses);
  return h('div', { class: 'ag-overview' },
    h('div', { class: 'ag-numbers' },
      number('Units per hour', h('span', {}, n.perHour ?? '–'), n.cycle ? `One every ${r2(n.cycle)} s` : null),
      number('Time per unit', h('span', {}, `${n.cycle ?? '–'}`, h('small', {}, ' s')), 'The cycle the checks hold it to'),
      number('Equipment', h('span', {}, String(n.equipment)), n.custom ? `${n.custom} written for this station` : 'All from the kit'),
      number('Floor', h('span', {}, n.footprint ?? '–', h('small', {}, ' m')), n.maxHeight ? `Up to ${r2(n.maxHeight)} m high` : null)),
    layoutCard(spec),
    h('div', { class: 'ag-teasers' },
      h('button', { type: 'button', class: 'ag-teaser is-guesses', onclick: () => go('guesses') },
        h('span', { class: 'ag-teaser-top' }, h('strong', {}, guesses.length ? `${guesses.length} things to check` : 'Nothing guessed'), icon('arrow-right', 16)),
        h('p', {}, guesses.length ? 'What the Spec writer had to guess. Read these before you approve.' : 'Every value came from your brief.'),
        guesses.length > 0 && h('span', { class: 'ag-teaser-chips' }, sections.map((x) => h('span', {}, icon(x.icon, 12), x.name, h('b', {}, String(x.count)))))),
      h('button', { type: 'button', class: 'ag-teaser', onclick: () => go('process') },
        h('span', { class: 'ag-teaser-top' }, h('strong', {}, `${t.rows.length} steps in ${t.cycle ?? t.total} s`), icon('arrow-right', 16)),
        h('p', {}, spec.process?.summary ?? 'The process, step by step.'),
        processStrip(t))));
}

/** The whole cycle as one bar, each step a segment. */
function processStrip(t) {
  const rows = t.rows.filter((r) => !r.branch);
  const total = Math.max(1, t.total);
  return h('span', { class: 'ag-strip', 'aria-hidden': 'true' }, rows.map((r, i) => h('span', { style: { flexGrow: r.duration / total, '--i': i }, title: `${r.name}: ${r.duration} s` })));
}

const number = (label, value, sub, warn = false) => h('div', { class: `ag-number${warn ? ' is-warn' : ''}` }, h('span', { class: 'ag-number-label' }, label), h('div', { class: 'ag-number-value' }, value), sub && h('span', { class: 'ag-number-sub' }, sub));

// ---------- the top view ----------

/** The layout card: the drawing and its legend, which light each other on hover. */
function layoutCard(spec) {
  const W = 760;
  const pad = 56;
  const padX = 100; // room beside the floor for the IN / OUT pills and the depth dimension
  const fp = spec.layout?.footprint ?? {};
  const [fw, fd] = fp.size ?? [4, 3];
  const scale = Math.min((W - padX * 2) / fw, 430 / fd);
  const markerPx = 13;
  const plan = layoutPlan(spec, { radius: markerPx / scale });
  const H = fd * scale + pad * 2;
  const ox = (W - fw * scale) / 2;
  const X = (x) => ox + (x - plan.floor.x0) * scale;
  const Z = (z) => pad + (z - plan.floor.z0) * scale;
  const byN = new Map(plan.items.map((it) => [it.n, it]));

  let root = null;
  const hot = (n, on) => {
    if (!root) return;
    for (const el of root.querySelectorAll(`[data-n="${n}"]`)) el.classList.toggle('is-hot', on);
  };
  const hover = (n) => ({ onmouseenter: () => hot(n, true), onmouseleave: () => hot(n, false), onfocus: () => hot(n, true), onblur: () => hot(n, false) });
  const on = (el, n) => { for (const [k, f] of Object.entries(hover(n))) el.addEventListener(k.slice(2), f); return el; };

  const fx0 = X(plan.floor.x0);
  const fz0 = Z(plan.floor.z0);
  const fx1 = fx0 + fw * scale;
  const fz1 = fz0 + fd * scale;
  const g = [];
  g.push(svg('defs', {},
    svg('pattern', { id: 'sk-hatch', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, svg('line', { x1: 0, y1: 0, x2: 0, y2: 8, class: 'sk-hatch-line' })),
    svg('pattern', { id: 'sk-grid', width: scale / 2, height: scale / 2, patternUnits: 'userSpaceOnUse', x: fx0, y: fz0 }, svg('path', { d: `M ${scale / 2} 0 L 0 0 0 ${scale / 2}`, class: 'sk-grid-line' })),
    svg('marker', { id: 'sk-arrow', viewBox: '0 0 10 10', refX: 6, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, svg('path', { d: 'M 0 1 L 8 5 L 0 9 z', class: 'sk-arrow-head' }))));
  // The floor, its half-metre grid, and its dimensions.
  g.push(svg('rect', { x: fx0, y: fz0, width: fw * scale, height: fd * scale, rx: 10, class: 'sk-floor' }));
  g.push(svg('rect', { x: fx0, y: fz0, width: fw * scale, height: fd * scale, rx: 10, fill: 'url(#sk-grid)', class: 'sk-gridfill' }));
  g.push(svg('g', { class: 'sk-dim' },
    svg('line', { x1: fx0, x2: fx1, y1: fz0 - 22, y2: fz0 - 22 }), svg('line', { x1: fx0, x2: fx0, y1: fz0 - 28, y2: fz0 - 16 }), svg('line', { x1: fx1, x2: fx1, y1: fz0 - 28, y2: fz0 - 16 }),
    svg('text', { x: (fx0 + fx1) / 2, y: fz0 - 28, class: 'sk-dim-text' }, `${r2(fw)} m`),
    svg('line', { x1: fx1 + 78, x2: fx1 + 78, y1: fz0, y2: fz1 }), svg('line', { x1: fx1 + 72, x2: fx1 + 84, y1: fz0, y2: fz0 }), svg('line', { x1: fx1 + 72, x2: fx1 + 84, y1: fz1, y2: fz1 }),
    svg('text', { x: fx1 + 92, y: (fz0 + fz1) / 2, class: 'sk-dim-text is-side', transform: `rotate(90 ${fx1 + 92} ${(fz0 + fz1) / 2})` }, `${r2(fd)} m`)));
  g.push(svg('text', { x: (fx0 + fx1) / 2, y: fz1 + 24, class: 'sk-side' }, 'Operator side'));
  for (const zone of plan.zones) {
    g.push(svg('g', { class: 'sk-zone' },
      svg('rect', { x: X(zone.x0), y: Z(zone.z0), width: zone.w * scale, height: zone.d * scale, rx: 6, fill: 'url(#sk-hatch)' })));
  }
  // The flow, from where carriers come in to where they leave.
  if (plan.input && plan.output) {
    g.push(svg('line', { x1: X(plan.input.edge.x) - 15, y1: Z(plan.input.edge.z), x2: X(plan.output.edge.x) + 8, y2: Z(plan.output.edge.z), class: 'sk-flow', 'marker-end': 'url(#sk-arrow)' }));
    g.push(svg('g', { class: 'sk-port' }, svg('rect', { x: X(plan.input.edge.x) - 50, y: Z(plan.input.edge.z) - 11, width: 34, height: 22, rx: 11 }), svg('text', { x: X(plan.input.edge.x) - 33, y: Z(plan.input.edge.z) + 4 }, 'IN')));
    g.push(svg('g', { class: 'sk-port' }, svg('rect', { x: X(plan.output.edge.x) + 16, y: Z(plan.output.edge.z) - 11, width: 42, height: 22, rx: 11 }), svg('text', { x: X(plan.output.edge.x) + 37, y: Z(plan.output.edge.z) + 4 }, 'OUT')));
  }
  // The equipment: big pieces first, overhead ones outlined on top.
  plan.drawOrder.forEach((n, i) => {
    const it = byN.get(n);
    const pw = Math.max(6, it.w * scale);
    const pd = Math.max(6, it.d * scale);
    g.push(on(svg('g', { class: `sk-eq${it.kit ? '' : ' is-custom'}${it.overhead ? ' is-overhead' : ''}`, 'data-n': n, style: `--i:${i}` },
      svg('title', {}, `${it.n}. ${it.name}${it.overhead ? ', overhead' : ''}${it.kit ? '' : ', written for this station'}`),
      svg('rect', { x: X(it.x) - pw / 2, y: Z(it.z) - pd / 2, width: pw, height: pd, rx: Math.min(6, pw / 4, pd / 4) })), n));
  });
  // The numbers, each on its piece or led to it by a short line.
  for (const it of plan.items) {
    const mx = X(it.marker.x);
    const mz = Z(it.marker.z);
    g.push(on(svg('g', { class: 'sk-marker', 'data-n': it.n, style: `--i:${it.n}` },
      it.marker.moved && svg('line', { x1: X(it.x), y1: Z(it.z), x2: mx, y2: mz, class: 'sk-lead' }),
      it.marker.moved && svg('circle', { cx: X(it.x), cy: Z(it.z), r: 2.5, class: 'sk-lead-dot' }),
      svg('circle', { cx: mx, cy: mz, r: markerPx - 2 }),
      svg('text', { x: mx, y: mz + 4 }, String(it.n))), it.n));
  }
  // The zone names, last and on a pill, each where it covers no number, port or other name.
  const blocked = [
    ...plan.items.flatMap((it) => [box(X(it.marker.x), Z(it.marker.z), markerPx + 3), it.marker.moved && box(X(it.x), Z(it.z), 4)].filter(Boolean)),
    { x0: fx0 - 10, x1: fx1 + 10, y0: fz0 - 42, y1: fz0 - 12 }, // the width dimension
    { x0: (fx0 + fx1) / 2 - 70, x1: (fx0 + fx1) / 2 + 70, y0: fz1 + 10, y1: fz1 + 30 }, // "Operator side"
    { x0: fx1 + 66, x1: W, y0: fz0, y1: fz1 }, // the depth dimension
  ];
  if (plan.input && plan.output) {
    blocked.push({ x0: X(plan.input.edge.x) - 52, x1: X(plan.input.edge.x) - 14, y0: Z(plan.input.edge.z) - 13, y1: Z(plan.input.edge.z) + 13 });
    blocked.push({ x0: X(plan.output.edge.x) + 14, x1: X(plan.output.edge.x) + 60, y0: Z(plan.output.edge.z) - 13, y1: Z(plan.output.edge.z) + 13 });
  }
  const pieces = plan.items.map((it) => ({ x0: X(it.x) - (it.w * scale) / 2, x1: X(it.x) + (it.w * scale) / 2, y0: Z(it.z) - (it.d * scale) / 2, y1: Z(it.z) + (it.d * scale) / 2 }));
  for (const zone of plan.zones) {
    const spot = placeLabel(zone.name, { x0: X(zone.x0), y0: Z(zone.z0), x1: X(zone.x0 + zone.w), y1: Z(zone.z0 + zone.d) }, { blocked, pieces, bounds: { x0: 2, y0: 2, x1: W - 2, y1: H - 2 } });
    blocked.push(spot);
    g.push(svg('g', { class: 'sk-zone-label' },
      svg('rect', { x: spot.x0, y: spot.y0, width: spot.x1 - spot.x0, height: spot.y1 - spot.y0, rx: (spot.y1 - spot.y0) / 2 }),
      svg('text', { x: (spot.x0 + spot.x1) / 2, y: spot.y1 - 5.5 }, zone.name)));
  }
  const drawing = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ag-sketch', role: 'img', 'aria-label': `Top view of ${plan.items.length} pieces of equipment on a ${r2(fw)} by ${r2(fd)} m floor` }, g);

  const legend = h('ol', { class: 'ag-legend' }, plan.items.map((it) => h('li', { 'data-n': it.n, tabindex: 0, ...hover(it.n) },
    h('span', { class: 'ag-legend-n' }, String(it.n)),
    h('span', { class: 'ag-legend-name' }, it.name),
    h('span', { class: `ag-legend-tag${it.kit ? '' : ' is-custom'}` }, it.overhead ? 'overhead' : it.kit ? 'kit' : 'custom'))));

  root = h('article', { class: 'ag-card ag-layout' },
    h('header', {}, h('h2', {}, icon('layout-grid', 16), 'Layout'), h('span', { class: 'ag-card-sub' }, `Top view, product flows ${spec.layout?.flowDirection ?? '+X'}`)),
    h('div', { class: 'ag-layout-body' },
      h('div', { class: 'ag-layout-draw' }, drawing,
        h('div', { class: 'ag-layout-key' },
          h('span', {}, h('i', { class: 'is-kit' }), 'From the kit'),
          h('span', {}, h('i', { class: 'is-custom' }), 'Written for this station'),
          h('span', {}, h('i', { class: 'is-overhead' }), 'Overhead'),
          h('span', {}, h('i', { class: 'is-grid' }), 'Grid 0.5 m'))),
      legend));
  return root;
}

/** A square box of half-size `r` around a point, in drawing pixels. */
const box = (x, y, r) => ({ x0: x - r, x1: x + r, y0: y - r, y1: y + r });
const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/**
 * Where a zone's name goes: the first of a few spots (inside its corners, then just outside it)
 * that covers no number, port, dimension or other name and stays in the drawing; covering
 * equipment counts against a spot, but less. The pill it sits on is returned as a box.
 */
function placeLabel(text, zone, { blocked, pieces, bounds }) {
  const w = Math.round(String(text).length * 6.1 + 16);
  const hgt = 18;
  const m = 6;
  const zw = zone.x1 - zone.x0;
  const zh = zone.y1 - zone.y0;
  const fitsInside = zw >= w + m * 2 && zh >= hgt + m * 2;
  const midY = (zone.y0 + zone.y1) / 2 - hgt / 2;
  const spots = [
    ...(fitsInside ? [[zone.x1 - m - w, zone.y1 - m - hgt], [zone.x0 + m, zone.y0 + m], [zone.x1 - m - w, zone.y0 + m], [zone.x0 + m, zone.y1 - m - hgt]] : []),
    [zone.x0, zone.y0 - hgt - 4], [zone.x1 - w, zone.y0 - hgt - 4], [zone.x0, zone.y1 + 4], [zone.x1 - w, zone.y1 + 4],
    [zone.x0 - w - 6, midY], [zone.x1 + 6, midY],
    [(zone.x0 + zone.x1 - w) / 2, zone.y0 - hgt - 4], [(zone.x0 + zone.x1 - w) / 2, zone.y1 + 4],
  ].map(([x, y]) => ({ x0: x, y0: y, x1: x + w, y1: y + hgt }));
  let best = null;
  spots.forEach((spot, i) => {
    const out = spot.x0 < bounds.x0 || spot.y0 < bounds.y0 || spot.x1 > bounds.x1 || spot.y1 > bounds.y1;
    const hard = blocked.reduce((sum, b) => sum + overlap(spot, b), 0);
    const soft = pieces.reduce((sum, b) => sum + overlap(spot, b), 0);
    const score = (out ? 1e7 : 0) + hard * 1000 + soft * 0.4 + i;
    if (!best || score < best.score) best = { ...spot, score };
  });
  return best;
}

// ---------- guesses ----------

function guessesTab(guesses, state, actions) {
  if (!guesses.length) return h('div', { class: 'ag-empty-state' }, icon('circle-check', 22), h('strong', {}, 'Nothing was guessed'), h('p', {}, 'Every value in this spec came from your brief.'));
  const sections = guessSections(guesses);
  const pick = sections.some((x) => x.name === state.guessSection) ? state.guessSection : 'all';
  const set = (name) => { state.guessSection = name; actions.repaint(); };
  const shown = pick === 'all' ? guesses : guesses.filter((g) => g.section === pick);
  return h('div', { class: 'ag-guesses-tab' },
    h('div', { class: 'ag-guess-intro' },
      h('div', {}, h('h2', {}, `${guesses.length} things the Spec writer guessed`), h('p', {}, 'Your brief didn’t settle these, so it chose. Change any of them with Change something.')),
      h('div', { class: 'ag-board-filters' },
        h('button', { type: 'button', class: `ag-filter${pick === 'all' ? ' is-on' : ''}`, 'aria-pressed': String(pick === 'all'), onclick: () => set('all') }, 'All', h('b', {}, String(guesses.length))),
        sections.map((x) => h('button', { type: 'button', class: `ag-filter${pick === x.name ? ' is-on' : ''}`, 'aria-pressed': String(pick === x.name), onclick: () => set(x.name) }, icon(x.icon, 13), x.name, h('b', {}, String(x.count)))))),
    h('div', { class: 'ag-guess-grid' }, shown.map((g, i) => h('article', { class: 'ag-guess', style: { '--i': i } },
      h('header', {},
        h('span', { class: 'ag-guess-section' }, icon(g.icon, 14), g.section),
        g.confirmed && h('span', { class: 'ag-guess-ok', title: 'You checked this guess when you approved the spec' }, icon('check', 12), 'You checked it')),
      h('p', {}, g.text),
      g.subjects.length > 0 && h('footer', {}, g.subjects.slice(0, 4).map((x) => h('span', {}, x)), g.subjects.length > 4 && h('span', { class: 'is-more' }, `+${g.subjects.length - 4}`))))));
}

// ---------- process ----------

function processTab(spec, t) {
  const span = Math.max(t.total, t.cycle ?? 0, 1);
  const phases = phasesOf(t);
  let index = 0;
  return h('article', { class: 'ag-card ag-card-process' },
    h('header', {}, h('h2', {}, icon('workflow', 16), 'Process'),
      h('span', { class: 'ag-card-sub ag-takt-key' }, t.cycle ? `Dashed line: one unit every ${t.cycle} s` : '')),
    spec.process?.summary && h('p', { class: 'ag-process-summary' }, spec.process.summary),
    phases.map((phase) => h('section', { class: 'ag-phase' },
      h('h3', {}, h('span', {}, phase.name), h('small', {}, `${phase.rows.length} step${phase.rows.length === 1 ? '' : 's'}, ${phase.seconds} s`)),
      h('ol', { class: 'ag-timeline', style: { '--takt': `${((t.cycle ?? t.total) / span) * 100}%` } },
        phase.rows.map((st) => {
          index += 1;
          return h('li', { class: `ag-tl-row${st.branch ? ' is-slow' : ''}`, style: { '--i': index }, title: st.branch ? `Only for ${st.onlyFor}: another path, outside the cycle` : null },
            h('span', { class: 'ag-tl-code' }, String(index)),
            h('div', { class: 'ag-tl-what' }, h('strong', {}, st.name), h('span', {}, [st.state, st.branch && `only for ${st.onlyFor}`].filter(Boolean).join(' · '))),
            h('div', { class: 'ag-tl-bar' }, h('span', { style: { marginLeft: `${((st.start ?? 0) / span) * 100}%`, width: `${Math.max(0.8, (st.duration / span) * 100)}%` } })),
            h('span', { class: 'ag-tl-secs' }, `${st.duration} s`));
        })))),
    h('p', { class: 'ag-muted ag-tl-total' }, `The steps add up to ${t.total} s${t.cycle ? `; the station is held to one unit every ${t.cycle} s` : ''}.`));
}

// ---------- everything else ----------

function detailsTab(spec) {
  const unit = (k) => (k.unit && k.unit !== 'count' && k.unit !== 'fraction' ? ` ${k.unit}` : '');
  const kpiValue = (k) => (k.unit === 'fraction' && typeof k.target === 'number' ? `${Math.round(k.target * 100)}%` : `${k.target}${unit(k)}`);
  const equipment = (spec.equipment ?? []).filter((e) => e.kind !== 'floor');
  return h('div', { class: 'ag-details' },
    (spec.products ?? []).length > 0 && h('section', { class: 'ag-detail-block' },
      h('h3', {}, icon('box', 15), 'The product'),
      h('div', { class: 'ag-products' }, spec.products.map((p) => h('article', {}, h('strong', {}, p.name), h('p', {}, p.description))))),
    (spec.kpis ?? []).length > 0 && h('section', { class: 'ag-detail-block' },
      h('h3', {}, icon('chart-column', 15), 'What it is judged by'),
      h('div', { class: 'ag-kpis' }, spec.kpis.map((k) => h('div', {}, h('b', {}, kpiValue(k)), h('span', {}, k.name))))),
    h('section', { class: 'ag-detail-block' },
      h('h3', {}, icon('wrench', 15), 'Equipment', h('small', {}, String(equipment.length))),
      h('div', { class: 'ag-machines' }, equipment.map((e) => h('div', {}, h('strong', {}, e.name), h('span', { class: e.kit ? '' : 'is-custom' }, e.kit ? `kit: ${e.kit}` : 'written for this station'))))),
    (spec.acceptance ?? []).length > 0 && h('section', { class: 'ag-detail-block' },
      h('h3', {}, icon('shield-check', 15), 'Acceptance criteria', h('small', {}, String(spec.acceptance.length))),
      h('ul', { class: 'ag-criteria-list' }, spec.acceptance.map((a) => h('li', {}, h('span', { class: `ag-src ${a.checkedBy === 'reviewer' ? 'is-assumed' : 'is-user'}` }, a.checkedBy === 'reviewer' ? 'Visual review' : 'Code'), h('span', {}, a.text))))),
    h('section', { class: 'ag-detail-block' },
      h('h3', {}, icon('info', 15), 'States and connections'),
      h('dl', { class: 'ag-facts' },
        h('dt', {}, 'States'), h('dd', {}, (spec.states?.list ?? []).filter((x) => !x.lineOnly).map((x) => x.id).join(', ') || '–'),
        h('dt', {}, 'On its own'), h('dd', {}, spec.connections?.standAlone || '–'))),
    h('details', { class: 'ag-raw' },
      h('summary', {}, icon('chevron-down', 15), 'The raw spec (JSON)'),
      h('pre', { class: 'ag-json' }, JSON.stringify(spec, null, 2))));
}

// ---------- history and changes ----------

export function historyMenu(s, state, actions, approved) {
  const current = s.current.meta.revision;
  return h('details', { class: 'ag-history-menu' },
    h('summary', { 'aria-label': 'Version history', title: 'Version history' }, icon('history', 16), h('span', {}, `${s.history.length}`)),
    h('ol', {}, [...s.history].reverse().map((v) => h('li', { class: v.revision === current ? 'is-current' : '' },
      h('span', { class: 'ag-rev' }, `r${v.revision}`),
      h('span', { class: 'ag-rev-note' }, v.request ?? 'Written from the brief'),
      v.revision !== current && !approved
        ? h('button', { type: 'button', class: 'ag-link-btn', disabled: state.busy || Boolean(s.proposal), onclick: () => actions.specRevert(v.revision) }, 'Go back')
        : v.at && h('time', { datetime: v.at }, new Date(v.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))))));
}

export function pendingCard(s, state, actions) {
  const p = s.proposal;
  const rows = p.lines.map(changeRow);
  return h('article', { class: 'ag-card ag-pending' },
    h('header', {}, h('h2', {}, icon('git-compare-arrows', 16), 'Proposed change'), h('span', { class: 'ag-card-sub' }, `“${p.request}”`)),
    p.message && h('p', { class: 'ag-muted' }, p.message),
    h('table', { class: 'ag-diff' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Field'), h('th', {}, 'Before'), h('th', {}, 'After'))),
      h('tbody', {}, rows.map((d) => h('tr', { class: `is-${d.op}` },
        h('td', {}, h('span', { class: 'ag-op' }, d.op), h('code', {}, d.label)),
        h('td', { class: 'ag-before' }, d.from),
        h('td', { class: 'ag-after' }, d.value))))),
    p.problems?.length > 0 && h('div', { class: 'ag-banner is-danger' }, icon('circle-alert', 16), h('div', {}, h('p', {}, h('strong', {}, 'This change breaks a check:')), h('ul', {}, p.problems.map((x) => h('li', {}, x))))),
    h('footer', {},
      h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.busy, onclick: actions.specReject }, icon('x', 16), 'Discard'),
      h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: actions.specAccept }, icon('check', 16), 'Apply')));
}
