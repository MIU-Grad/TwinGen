// The documents of a line of several stations (step 1.3 of the line builder, D43): the line spec
// and one station spec per station, written by the line spec writer and approved together.
//   The header    the line's name, its revision, Undo and history, Change something, Approve:
//                 these act on every document at once (one revision for the whole line)
//   The switcher  Line · ST1 · ST2 · …, each with its problem count; one document shows at a time
//   Line          the line at a glance: its numbers, the stations in order with the stage each
//                 takes and gives, the product's stages, and the line's own guesses
//   A station     its spec in the four tabs of spec-cards.js, read only here
// The polished line cards and the layout sketch come in step 1.5.
import { h, icon } from './dom.js';
import { thread } from './thread.js';
import { previousRevision, specThread } from './model.js';
import { historyMenu, pendingCard, renderSpec } from './spec-cards.js';

const TEMPLATE_NAMES = { straight: 'Straight', L: 'L-shaped', U: 'U-shaped' };

export function renderLineDocs(state, actions) {
  const s = state.build.spec;
  const line = s.current;
  const approved = line.meta.status === 'approved';
  const changing = state.changing ?? false;
  const back = previousRevision(s);
  const docs = s.documents ?? [];
  const doc = docs.find((d) => d.doc === state.lineDoc) ?? docs[0];
  const pick = (id) => { state.lineDoc = id; actions.repaint(); };
  const toggleChange = () => { state.changing = !changing; actions.repaint(); };

  return h('section', { class: `ag-spec ag-line-docs${approved ? ' is-approved' : ''}` },
    h('header', { class: 'ag-spec-head' },
      h('div', { class: 'ag-spec-title' },
        h('div', { class: 'ag-spec-meta' },
          h('span', { class: `ag-chip ${approved ? 'is-soon' : 'is-quiet'}` }, approved ? icon('lock', 12) : icon('route', 12), approved ? `Approved, revision ${line.meta.revision}` : `Draft, revision ${line.meta.revision}`),
          h('code', {}, `Line · ${line.meta.id} · ${docs.length - 1} stations`)),
        h('h1', {}, line.meta.name),
        h('p', { class: 'ag-lede' }, line.meta.summary)),
      h('div', { class: 'ag-spec-actions' },
        !approved && h('div', { class: 'ag-history' },
          h('button', { type: 'button', class: 'ag-icon-btn', 'aria-label': 'Undo', title: back ? `Back to revision ${back}` : 'Nothing to undo', disabled: !back || state.busy || Boolean(s.proposal), onclick: () => actions.specRevert(back) }, icon('undo-2', 16)),
          historyMenu(s, state, actions, approved)),
        !approved && [
          h('button', { type: 'button', class: `ag-btn${changing ? ' is-on' : ''}`, 'aria-expanded': String(changing), onclick: toggleChange }, icon('pencil-line', 16), 'Change something'),
          h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy || !s.approvable, title: s.approvable ? 'Approve the line spec and every station spec together' : s.problems.length ? 'The checks still list problems' : 'Apply or discard the change shown first', onclick: actions.specApprove }, icon('check', 16), 'Approve the line'),
        ])),

    approved && h('div', { class: 'ag-approved' }, icon('shield-check', 18),
      h('p', {}, h('strong', {}, 'The line is frozen. '), 'The line spec and every station spec are approved together. Next, build the line: the product first, then each station, then the line itself.')),

    s.problems.length > 0 && h('div', { class: 'ag-banner is-danger', role: 'alert' }, icon('circle-alert', 16),
      h('div', {}, h('p', {}, h('strong', {}, `The checks found ${s.problems.length} problem${s.problems.length === 1 ? '' : 's'}, so the line cannot be approved yet. `), 'Each names its document. Ask the Spec writer to fix them.'),
        h('ul', {}, s.problems.slice(0, 8).map((p) => h('li', {}, p)), s.problems.length > 8 && h('li', {}, `…and ${s.problems.length - 8} more, under each document.`)))),

    s.proposal && pendingCard(s, state, actions),
    changing && !approved && h('div', { class: 'ag-change' }, thread(specThread(s).slice(-8), state, { placeholder: 'Say what to change, e.g. "make ST2 faster" or "turn the line into a U"', onSend: actions.specChange, typing: 'specWriter', draftKey: 'specDraft' })),

    h('nav', { class: 'ag-docs', 'aria-label': 'The line\'s documents' }, docs.map((d) => h('button', {
      type: 'button', class: `ag-doc${d.doc === doc?.doc ? ' is-on' : ''}${d.doc === 'line' ? ' is-line' : ''}`, 'aria-pressed': String(d.doc === doc?.doc), onclick: () => pick(d.doc),
    },
    h('span', { class: 'ag-doc-code' }, d.doc === 'line' ? icon('route', 14) : d.code),
    h('span', { class: 'ag-doc-name' }, h('b', {}, d.doc === 'line' ? 'The line' : d.name), h('small', {}, d.problems.length ? `${d.problems.length} problem${d.problems.length === 1 ? '' : 's'}` : `${d.assumptions?.length ?? 0} guesses`)),
    d.problems.length > 0 && h('i', { class: 'ag-doc-alert', 'aria-hidden': 'true' })))),

    doc && (doc.doc === 'line'
      ? lineOverview(doc, docs, pick)
      : h('div', { class: 'ag-line-station' }, renderSpec(state, actions, { doc: { ...doc, history: [], proposal: null }, embedded: true }))));
}

/** The line spec at a glance. */
export function lineOverview(doc, docs, pick) {
  const line = doc.current;
  const stations = line.stations ?? [];
  const stages = line.product?.stages ?? [];
  const r2 = (v) => Math.round(v * 100) / 100;
  return h('div', { class: 'ag-line-overview' },
    doc.problems.length > 0 && h('div', { class: 'ag-banner is-danger' }, icon('circle-alert', 16), h('div', {}, h('p', {}, h('strong', {}, 'Problems in the line spec:')), h('ul', {}, doc.problems.map((p) => h('li', {}, p))))),
    h('div', { class: 'ag-numbers' },
      number('Stations', String(stations.length), stations.map((x) => x.code).join(' → ')),
      number('Layout', TEMPLATE_NAMES[line.layout?.template] ?? line.layout?.template ?? '–', line.layout?.floor ? `Floor ${line.layout.floor[0]} × ${line.layout.floor[1]} m` : 'No floor limit'),
      number('Belt', h('span', {}, String(r2(line.belt?.height ?? 0)), h('small', {}, ' m high')), `${r2(line.belt?.speed ?? 0)} m/s, ${r2(line.layout?.gap ?? 0)} m between stations`),
      number('Run size', String(line.runSize ?? '–'), `${line.product?.name ?? 'units'} per run`)),

    h('article', { class: 'ag-card ag-line-flow' },
      h('header', {}, h('h2', {}, icon('route', 16), 'The stations, in flow order'), h('span', { class: 'ag-card-sub' }, 'Open one to read its spec')),
      h('ol', {}, stations.map((station, i) => {
        const d = docs.find((x) => x.doc === station.id);
        return h('li', { style: { '--i': i } },
          h('button', { type: 'button', class: 'ag-line-stop', onclick: () => pick(station.id) },
            h('span', { class: 'ag-part-badge' }, h('b', {}, station.code)),
            h('span', { class: 'ag-line-stop-text' }, h('strong', {}, station.name), h('span', {}, station.does),
              h('small', {}, h('code', {}, station.takes), ' → ', h('code', {}, station.gives), d?.problems.length ? h('em', {}, ` · ${d.problems.length} problem${d.problems.length === 1 ? '' : 's'}`) : null)),
            icon('arrow-right', 16)));
      }))),

    h('article', { class: 'ag-card ag-line-product' },
      h('header', {}, h('h2', {}, icon('box', 16), line.product?.name ?? 'The product'), h('span', { class: 'ag-card-sub' }, line.product?.size ? `${line.product.size.map(r2).join(' × ')} m` : '')),
      h('p', { class: 'ag-muted' }, line.product?.description),
      h('ol', { class: 'ag-line-stages' }, stages.map((stage, i) => h('li', { style: { '--i': i } }, h('code', {}, stage.stage), h('span', {}, stage.description))))),

    (doc.assumptions ?? []).length > 0 && h('article', { class: 'ag-card ag-line-guesses' },
      h('header', {}, h('h2', {}, icon('lightbulb', 16), 'What the Spec writer guessed for the line'), h('span', { class: 'ag-card-sub' }, `${doc.assumptions.length} to check`)),
      h('ul', {}, doc.assumptions.map((g) => h('li', {}, h('p', {}, g.text), (g.refLabels ?? []).length > 0 && h('small', {}, g.refLabels.join(' · ')))))),

    doc.warnings?.length > 0 && h('div', { class: 'ag-notes' }, icon('info', 14), h('div', {}, doc.warnings.map((w) => h('p', {}, w)))));
}

const number = (label, value, sub) => h('div', { class: 'ag-number' }, h('span', { class: 'ag-number-label' }, label), h('div', { class: 'ag-number-value' }, value), sub && h('span', { class: 'ag-number-sub' }, sub));
