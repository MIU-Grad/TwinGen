// The station spec (D27) as cards: big numbers, a top-down layout sketch, "Things I guessed", the
// process timeline, and the rest collapsed. Two buttons: Approve and Change something. A change
// asked in chat comes back from the Spec writer as a before / after you apply or discard; the
// history keeps every revision, and Undo goes back one (D12, as a new revision).
import { h, icon } from './dom.js';
import { thread } from './thread.js';
import { readingView } from './reading.js';
import { changeRow, previousRevision, specNumbers, specThread, timelineOf } from './model.js';

const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...children) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, v);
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

/** While the Spec writer writes the first spec. */
export function writingView(build) {
  return readingView('', {
    title: 'Writing the documents',
    lede: `The Spec writer is turning the brief for ${build.title} into the station spec. A spec takes a minute or two.`,
    steps: WRITING_STEPS,
    every: build.spec?.runsOn === 'mock' ? 400 : 9000,
  });
}

export function renderSpec(state, actions) {
  const s = state.build.spec;
  const spec = s.current;
  const meta = spec.meta;
  const approved = meta.status === 'approved';
  const changing = state.changing ?? false;
  const n = specNumbers(spec);
  const back = previousRevision(s);

  const toggleChange = () => {
    state.changing = !changing;
    actions.repaint();
  };

  return h('section', { class: `ag-spec${approved ? ' is-approved' : ''}` },
    h('header', { class: 'ag-spec-head' },
      h('div', { class: 'ag-spec-title' },
        h('div', { class: 'ag-spec-meta' },
          h('span', { class: `ag-chip ${approved ? 'is-soon' : 'is-quiet'}` }, approved ? icon('lock', 12) : icon('scroll-text', 12), approved ? `Approved, revision ${meta.revision}` : `Draft, revision ${meta.revision}`),
          h('code', {}, `${meta.code} · ${meta.id}`)),
        h('h1', {}, meta.name),
        h('p', { class: 'ag-lede' }, meta.summary)),
      h('div', { class: 'ag-spec-actions' },
        !approved && h('div', { class: 'ag-history' },
          h('button', { type: 'button', class: 'ag-icon-btn', 'aria-label': 'Undo', title: back ? `Back to revision ${back}` : 'Nothing to undo', disabled: !back || state.busy || Boolean(s.proposal), onclick: () => actions.specRevert(back) }, icon('undo-2', 16)),
          historyMenu(s, state, actions, approved)),
        approved
          ? h('button', { type: 'button', class: 'ag-btn', onclick: actions.reset }, icon('plus', 16), 'New station')
          : [
            h('button', { type: 'button', class: `ag-btn${changing ? ' is-on' : ''}`, 'data-change-toggle': true, 'aria-expanded': String(changing), onclick: toggleChange }, icon('pencil-line', 16), 'Change something'),
            h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy || !s.approvable, title: s.approvable ? 'Freeze this revision: the Builder works from it' : s.problems.length ? 'The checks still list problems' : 'Apply or discard the change shown first', onclick: actions.specApprove }, icon('check', 16), 'Approve'),
          ])),

    approved && h('div', { class: 'ag-approved' }, icon('shield-check', 18),
      h('p', {}, h('strong', {}, 'The spec is frozen. '), 'The Builder works from this revision in its sandbox, and the checks and the visual review judge the station against its acceptance criteria.')),

    s.problems.length > 0 && h('div', { class: 'ag-banner is-danger', role: 'alert' }, icon('circle-alert', 16),
      h('div', {}, h('p', {}, h('strong', {}, 'The checks found problems, so it cannot be approved yet. '), 'Ask the Spec writer to fix them.'), h('ul', {}, s.problems.map((p) => h('li', {}, p))))),

    s.proposal && pendingCard(s, state, actions),
    changing && !approved && h('div', { class: 'ag-change' }, thread(specThread(s).slice(-8), state, { placeholder: 'Say what to change, e.g. "make it faster: one unit every 15 seconds"', onSend: actions.specChange, typing: 'specWriter', suggestion: s.suggestion, draftKey: 'specDraft' })),

    h('div', { class: 'ag-numbers' },
      number('Units per hour', h('span', {}, n.perHour ?? '–'), n.cycle ? `One every ${r2(n.cycle)} s` : null),
      number('Time per unit', h('span', {}, `${n.cycle ?? '–'}`, h('small', {}, ' s')), 'The cycle the checks hold it to'),
      number('Equipment', h('span', {}, String(n.equipment)), n.custom ? `${n.custom} written for this station` : 'All from the kit'),
      number('Floor', h('span', {}, n.footprint ?? '–', h('small', {}, ' m')), n.maxHeight ? `Up to ${r2(n.maxHeight)} m high` : null)),

    h('div', { class: 'ag-spec-grid' },
      h('article', { class: 'ag-card ag-card-layout' },
        h('header', {}, h('h2', {}, 'Layout'), h('span', { class: 'ag-card-sub' }, `Top view, product flows ${spec.layout?.flowDirection ?? '+X'}, operator side at the bottom`)),
        layoutSketch(spec)),
      h('article', { class: 'ag-card ag-card-guesses' },
        h('header', {}, h('h2', {}, 'Things I guessed'), h('span', { class: 'ag-count' }, String(s.assumptions?.length ?? 0))),
        s.assumptions?.length
          ? h('ul', { class: 'ag-guesses' }, s.assumptions.map((g) => h('li', {},
            h('div', { class: 'ag-guess-top' }, (g.refLabels ?? []).slice(0, 3).map((label) => h('code', {}, label)), g.confirmed && h('span', { class: 'ag-chip is-quiet' }, 'Confirmed')),
            h('p', {}, g.text))))
          : h('p', { class: 'ag-empty' }, 'Nothing: every value came from you.'))),

    h('article', { class: 'ag-card ag-card-process' },
      h('header', {}, h('h2', {}, 'Process'), h('span', { class: 'ag-card-sub ag-takt-key' }, spec.process?.summary ?? '')),
      timeline(spec)),

    s.warnings?.length > 0 && h('div', { class: 'ag-notes' }, icon('info', 14), h('div', {}, s.warnings.map((w) => h('p', {}, w)))),

    h('details', { class: 'ag-card ag-more' },
      h('summary', {}, icon('chevron-down', 16), 'Everything else'),
      h('dl', { class: 'ag-facts' },
        (spec.products ?? []).map((p) => fact(p.name, p.description)),
        fact('States', (spec.states?.list ?? []).filter((x) => !x.lineOnly).map((x) => x.id).join(', ')),
        fact('On its own', spec.connections?.standAlone ?? ''),
        (spec.kpis ?? []).map((k) => fact(k.name, `${k.target}${k.unit && k.unit !== 'count' && k.unit !== 'fraction' ? ` ${k.unit}` : ''}`))),
      h('div', { class: 'ag-machines' }, (spec.equipment ?? []).map((e) => h('div', {}, h('strong', {}, e.name), h('span', {}, e.kit ? `kit: ${e.kit}` : 'written for this station')))),
      h('h3', { class: 'ag-more-sub' }, 'Acceptance criteria'),
      h('ul', { class: 'ag-criteria-list' }, (spec.acceptance ?? []).map((a) => h('li', {}, h('span', { class: `ag-chip is-quiet${a.checkedBy === 'reviewer' ? ' is-eye' : ''}` }, a.checkedBy === 'reviewer' ? 'Visual review' : 'Code'), a.text))),
      h('pre', { class: 'ag-json' }, JSON.stringify(spec, null, 2))));
}

const number = (label, value, sub, warn = false) => h('div', { class: `ag-number${warn ? ' is-warn' : ''}` }, h('span', { class: 'ag-number-label' }, label), h('div', { class: 'ag-number-value' }, value), sub && h('span', { class: 'ag-number-sub' }, sub));
const fact = (k, v) => [h('dt', {}, k), h('dd', {}, v)];

function historyMenu(s, state, actions, approved) {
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

function pendingCard(s, state, actions) {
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

/** Top view: the floor, the zones, every piece of equipment as its footprint, ports and the flow. */
function layoutSketch(spec) {
  const W = 760;
  const H = 300;
  const pad = 30;
  const fp = spec.layout?.footprint ?? { center: [0, 0], size: [4, 3] };
  const [cx, cz] = fp.center ?? [0, 0];
  const [fw, fd] = fp.size ?? [4, 3];
  const scale = Math.min((W - pad * 2) / fw, (H - pad * 2 - 16) / fd);
  // Station x goes right, z (towards the operator) goes down.
  const X = (x) => W / 2 + (x - cx) * scale;
  const Z = (z) => (H - 16) / 2 + (z - cz) * scale;
  const g = [];
  g.push(svg('rect', { x: X(cx - fw / 2), y: Z(cz - fd / 2), width: fw * scale, height: fd * scale, rx: 6, class: 'sk-floor' }));
  for (const zone of spec.layout?.zones ?? []) {
    g.push(svg('g', { class: 'sk-zone' },
      svg('rect', { x: X(zone.x[0]), y: Z(zone.z[0]), width: (zone.x[1] - zone.x[0]) * scale, height: (zone.z[1] - zone.z[0]) * scale, rx: 3 }),
      svg('text', { x: X(zone.x[0]) + 4, y: Z(zone.z[0]) + 12, class: 'sk-zone-text' }, zone.name)));
  }
  const parts = (spec.equipment ?? []).filter((e) => e.kind !== 'floor' && Array.isArray(e.position) && Array.isArray(e.size));
  parts.forEach((e, i) => {
    const [x, , z] = e.position;
    const [w, , d] = e.size;
    const pw = Math.max(4, w * scale);
    const pd = Math.max(4, d * scale);
    g.push(svg('g', { class: `sk-station${e.kit ? '' : ' is-slow'}`, style: `--i:${i}` },
      svg('title', {}, `${e.name}${e.kit ? ` (${e.kit})` : ' (written for this station)'}`),
      svg('rect', { x: X(x) - pw / 2, y: Z(z) - pd / 2, width: pw, height: pd, rx: 4 }),
      pw > 46 && svg('text', { x: X(x), y: Z(z) + 4, class: 'sk-title' }, e.name.length > 18 ? `${e.name.slice(0, 17)}…` : e.name)));
  });
  const ports = spec.layout?.ports ?? {};
  if (ports.input?.at && ports.output?.at) {
    g.push(svg('line', { x1: X(ports.input.at[0]), y1: Z(ports.input.at[2]), x2: X(ports.output.at[0]), y2: Z(ports.output.at[2]), class: 'sk-flow' }));
    g.push(svg('text', { x: X(ports.input.at[0]), y: Z(ports.input.at[2]) - 8, class: 'sk-code' }, 'in'));
    g.push(svg('text', { x: X(ports.output.at[0]), y: Z(ports.output.at[2]) - 8, class: 'sk-code' }, 'out'));
  }
  // A 1 m scale bar, bottom left.
  g.push(svg('line', { x1: pad, x2: pad + scale, y1: H - 10, y2: H - 10, class: 'sk-limit' }), svg('text', { x: pad + scale + 6, y: H - 6, class: 'sk-scale' }, `1 m · floor ${r2(fw)} × ${r2(fd)} m, operator side at the bottom`));
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ag-sketch', role: 'img', 'aria-label': `Top view of ${parts.length} pieces of equipment on a ${r2(fw)} by ${r2(fd)} m floor` }, g);
}

/** The steps in order: each bar starts where the one before ended; branches sit apart. */
function timeline(spec) {
  const t = timelineOf(spec);
  const span = Math.max(t.total, t.cycle ?? 0, 1);
  return h('div', {},
    h('ol', { class: 'ag-timeline', style: { '--takt': `${((t.cycle ?? t.total) / span) * 100}%` } },
      t.rows.map((st, i) => h('li', { class: `ag-tl-row${st.branch ? ' is-slow' : ''}`, style: { '--i': i }, title: st.branch ? `Only for ${st.onlyFor}: another path, outside the cycle` : null },
        h('span', { class: 'ag-tl-code' }, String(i + 1)),
        h('div', { class: 'ag-tl-what' }, h('strong', {}, st.name), h('span', {}, [st.phase, st.state, st.branch && `only for ${st.onlyFor}`].filter(Boolean).join(' · '))),
        h('div', { class: 'ag-tl-bar' }, h('span', { style: { marginLeft: `${((st.start ?? 0) / span) * 100}%`, width: `${Math.max(0.6, (st.duration / span) * 100)}%` } })),
        h('span', { class: 'ag-tl-secs' }, `${st.duration} s`)))),
    h('p', { class: 'ag-muted ag-tl-total' }, `The steps add up to ${t.total} s${t.cycle ? `; the station is held to one unit every ${t.cycle} s` : ''}.`));
}
