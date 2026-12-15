// The Documents step while the Spec writer writes (D35; a line: step 1.3, D43). Everything on it is
// real, from the server's progress record (pipeline.mjs writingProgress):
//   The checklist   one row per document (for a line: the line spec, each station, the layout on the
//                   floor) with what it is doing now: written by the model, checked by plain code,
//                   or sent back with the problems the checks found; its time; the money spent so far
//   The desk        the Spec writer bot writing a sheet, stamping it and filing it on a stack that
//                   holds the documents really finished (a cartoon of the job, labelled with the
//                   document really being written)
//   The shelf       a line's documents as cards: the finished ones open read-only while the rest
//                   are written; the one being written and the ones waiting are shown as such
// Updates arrive several times a minute; they change the page in place (state.live), so the desk's
// animation never restarts.
import { h, icon } from './dom.js';
import { agentOrb } from './reading.js';
import { botHead } from './crew-view.js';
import { preparingNote, writingNow, writingRows } from './model.js';
import { lineOverview } from './line-docs.js';
import { renderSpec } from './spec-cards.js';

const STATUS = {
  waiting: { label: 'Waiting', icon: null },
  writing: { label: 'The model is writing it', icon: 'pencil-line' },
  checking: { label: 'Plain code is checking it', icon: 'shield-check' },
  repairing: { label: 'Fixing what the checks found', icon: 'wrench' },
  done: { label: 'Done', icon: 'check' },
};

/** m:ss from milliseconds. */
const mmss = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function writingView(state, actions) {
  const b = state.build;
  const waiting = preparingNote(b);
  const parts = {
    status: h('p', { class: 'ag-work-status' }),
    steps: h('ol', { class: 'ag-wsteps' }),
    foot: h('footer', { class: 'ag-wsteps-foot' }),
    sheetCode: h('b', {}, ''),
    stack: h('div', { class: 'ag-wstack' }),
    caption: h('p', { class: 'ag-desk-caption ag-wcaption' }),
    shelf: h('div', { class: 'ag-shelf-cards' }),
    shelfHead: h('span', {}),
    preview: h('div', { class: 'ag-shelf-preview' }),
  };
  const scene = writingDesk(parts);
  const isLine = (b.spec?.progress?.items?.length ?? 1) > 1;
  const shelf = isLine && h('section', { class: 'ag-shelf', 'aria-label': 'The documents so far' },
    h('header', {}, h('h2', {}, icon('scroll-text', 16), 'The documents so far'), parts.shelfHead),
    parts.shelf, parts.preview);

  const view = h('section', { class: 'ag-work is-spec is-writing', 'aria-busy': 'true' },
    h('header', { class: 'ag-work-head' },
      agentOrb('spec', 'is-big'),
      h('div', {},
        h('h1', {}, waiting?.title ?? (isLine ? 'Writing the line\'s documents' : 'Writing the station spec')),
        h('p', { class: 'ag-lede' }, waiting?.lede ?? (isLine
          ? `The Spec writer writes the line spec first, then one spec per station, in order. Plain code checks each one as it arrives and sends back what is wrong. Finished documents appear below while the rest are written.`
          : 'The Spec writer turns the brief into the station spec. Plain code checks it as it arrives and sends back what is wrong.')),
        parts.status)),
    h('div', { class: 'ag-work-grid' },
      h('div', { class: 'ag-work-side' }, h('article', { class: 'ag-work-plan ag-wplan' },
        h('header', { class: 'ag-does-head' }, isLine ? 'The documents, in the order they are written' : 'Where it is'),
        parts.steps, parts.foot)),
      h('div', { class: 'ag-work-board ag-desk ag-wboard' },
        h('header', {}, h('strong', {}, 'At work'), h('span', { class: 'ag-desk-live' }, h('i'), 'writing')),
        scene, parts.caption)),
    shelf,
    h('div', { class: 'ag-work-bar', 'aria-hidden': 'true' }, h('span')));

  const update = () => fill(parts, state, actions);
  update();
  state.live = update;
  // The clocks tick between updates.
  const timer = setInterval(() => {
    if (!view.isConnected) {
      if (Date.now() - (state.busySince ?? 0) > 2000) clearInterval(timer);
      return;
    }
    view.querySelectorAll('[data-since]').forEach((el) => { el.textContent = mmss(Date.now() - Number(el.dataset.since)); });
  }, 1000);
  return view;
}

/** Puts the latest progress into the view, in place. */
function fill(parts, state, actions) {
  const b = state.build;
  const progress = b.spec?.progress;
  const rows = writingRows(progress);
  const now = writingNow(progress);
  const since = (iso) => Date.parse(iso ?? '') || Date.now();

  parts.status.replaceChildren(h('span', { class: 'ag-live-dot' }), h('span', {}, now.text),
    h('span', { class: 'ag-clock', 'data-since': String(since(progress?.startedAt ?? b.busy?.startedAt)) }, mmss(Date.now() - since(progress?.startedAt ?? b.busy?.startedAt))));

  parts.steps.replaceChildren(...rows.map((row, i) => h('li', { class: `is-${row.status}`, style: { '--i': i } },
    h('span', { class: 'ag-wstep-mark' }, row.status === 'done' ? icon('check', 14) : ['writing', 'checking', 'repairing'].includes(row.status) ? h('i', { class: 'ag-wspin' }) : String(i + 1)),
    h('div', { class: 'ag-wstep-body' },
      h('div', { class: 'ag-wstep-top' },
        h('span', { class: 'ag-wstep-code' }, row.code),
        h('strong', {}, row.name),
        row.status === 'done'
          ? h('time', {}, row.took)
          : row.startedAt ? h('time', { class: 'is-live', 'data-since': String(since(row.startedAt)) }, mmss(Date.now() - since(row.startedAt))) : null),
      h('small', {}, row.does),
      row.status !== 'waiting' && row.status !== 'done' && h('span', { class: `ag-wstep-now is-${row.status}` }, STATUS[row.status].icon && icon(STATUS[row.status].icon, 12), row.label),
      row.status === 'done' && row.problems > 0 && h('span', { class: 'ag-wstep-now is-repairing' }, icon('triangle-alert', 12), `${row.problems} problem${row.problems === 1 ? '' : 's'} left for you to see`),
      row.found.length > 0 && row.status === 'repairing' && h('ul', { class: 'ag-wstep-found' }, row.found.map((text) => h('li', {}, text)))))));

  const runsOn = b.spec?.runsOn === 'mock' ? 'a saved run (Mock)' : `${b.spec?.model ? b.spec.model[0].toUpperCase() + b.spec.model.slice(1) : 'Claude'}${b.spec?.runsOn === 'subscription' ? ', on your plan' : ''}`;
  parts.foot.replaceChildren(
    h('span', {}, icon('coins', 13), `$${(progress?.spentUsd ?? 0).toFixed(2)} so far`),
    h('span', {}, icon('send', 13), `${progress?.calls ?? 0} model call${progress?.calls === 1 ? '' : 's'}`),
    h('span', {}, icon('cpu', 13), runsOn),
    now.typical && h('span', {}, icon('clock', 13), now.typical));

  // The desk: the sheet says what is being written; the stack holds what is really finished.
  const active = rows.find((row) => ['writing', 'checking', 'repairing'].includes(row.status));
  parts.sheetCode.textContent = active?.code ?? '…';
  const scene = parts.sheetCode.closest('.ag-wscene');
  if (scene) scene.dataset.status = active?.status ?? 'writing';
  const finished = rows.filter((row) => row.status === 'done' && row.key !== 'Layout');
  const shown = [...parts.stack.children].map((el) => el.dataset.key);
  finished.forEach((row, i) => {
    if (shown.includes(row.key)) return;
    parts.stack.append(h('span', { class: 'ag-wstack-sheet is-new', 'data-key': row.key, style: { '--i': i } }, h('b', {}, row.code), h('i'), h('i')));
  });
  parts.caption.replaceChildren(h('strong', {}, active ? `${active.code} · ${active.name}` : 'Finishing'), h('span', {}, ` ${STATUS[active?.status ?? 'checking'].label.toLowerCase()}. `),
    h('span', {}, `${finished.length} of ${rows.filter((row) => row.key !== 'Layout').length} document${rows.length === 1 ? '' : 's'} on the stack.`));

  // The shelf (a line): one card per document.
  if (!parts.shelf.isConnected && !parts.shelf.parentNode) return;
  const docs = b.spec?.partial ?? [];
  parts.shelfHead.replaceChildren(`${docs.length} of ${rows.filter((row) => row.key !== 'Layout').length} ready to read`);
  parts.shelf.replaceChildren(...rows.filter((row) => row.key !== 'Layout').map((row, i) => shelfCard(row, docs.find((d) => d.code === row.code), i, state, parts, actions)));
  showPreview(parts, state, actions);
}

/** A document on the shelf: finished (open it), being written, or waiting. */
function shelfCard(row, doc, i, state, parts, actions) {
  if (doc) {
    const n = docNumbers(doc);
    const open = state.writingDoc === doc.code;
    return h('article', { class: `ag-shelf-card is-done${open ? ' is-open' : ''}`, style: { '--i': i } },
      h('header', {}, h('span', { class: 'ag-shelf-code' }, doc.code === 'Line' ? icon('route', 14) : doc.code), h('span', { class: 'ag-shelf-ok' }, icon('check', 12), 'Written and checked')),
      h('strong', {}, doc.doc === 'line' ? doc.current.meta?.name : doc.current.meta?.name ?? row.name),
      h('p', {}, doc.current.meta?.summary ?? ''),
      h('dl', {}, n.map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', {}, value)))),
      h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => { state.writingDoc = open ? null : doc.code; fill(parts, state, actions); if (!open) parts.preview.scrollIntoView({ behavior: 'smooth', block: 'start' }); } },
        icon(open ? 'x' : 'book-open', 14), open ? 'Close' : 'Read it'));
  }
  const busy = ['writing', 'checking', 'repairing'].includes(row.status);
  return h('article', { class: `ag-shelf-card ${busy ? 'is-busy' : 'is-waiting'}`, style: { '--i': i } },
    h('header', {}, h('span', { class: 'ag-shelf-code' }, row.code === 'Line' ? icon('route', 14) : row.code), h('span', { class: 'ag-shelf-state' }, busy ? 'Being written' : 'Waiting its turn')),
    h('strong', {}, row.name),
    h('span', { class: 'ag-shelf-skel' }, h('i'), h('i'), h('i', { class: 'is-short' })),
    busy && h('span', { class: 'ag-shelf-ink', 'aria-hidden': 'true' }));
}

/** The few numbers a finished document is known by. */
function docNumbers(doc) {
  const spec = doc.current;
  if (doc.doc === 'line') {
    return [['Stations', String(spec.stations?.length ?? '–')], ['Layout', spec.layout?.template ?? '–'], ['Belt', `${spec.belt?.height ?? '–'} m`]];
  }
  const interval = (spec.acceptance ?? []).find((c) => c.check?.kind === 'unitInterval')?.check?.target;
  return [['Cycle', interval ? `${interval} s` : '–'], ['Machines', String(spec.equipment?.length ?? '–')], ['Guesses', String(spec.assumptions?.length ?? 0)]];
}

/** The finished document opened from the shelf, read only. */
function showPreview(parts, state, actions) {
  const docs = state.build.spec?.partial ?? [];
  const doc = docs.find((d) => d.code === state.writingDoc);
  if (!doc) return parts.preview.replaceChildren();
  if (parts.preview.dataset.doc === `${doc.code}:${doc.current.meta?.revision}` && parts.preview.childElementCount) return undefined;
  parts.preview.dataset.doc = `${doc.code}:${doc.current.meta?.revision}`;
  const body = doc.doc === 'line'
    ? lineOverview(doc, docs, (id) => { const next = docs.find((d) => d.doc === id); state.writingDoc = next?.code ?? null; fill(parts, state, actions); })
    : renderSpec(state, { ...actions, repaint: () => { parts.preview.dataset.doc = ''; showPreview(parts, state, actions); } }, { doc: { ...doc, history: [], proposal: null }, embedded: true });
  return parts.preview.replaceChildren(h('div', { class: 'ag-shelf-preview-head' }, icon('book-open', 14), h('span', {}, `Reading ${doc.code === 'Line' ? 'the line spec' : `${doc.code}'s spec`} while the rest are written. Changes and approval come when all are done.`)), body);
}

/**
 * The Spec writer at its desk: it writes a sheet line by line (the pen follows), a stamp lands,
 * and the sheet flies onto the stack of finished documents, again and again. The sheet's tab names
 * the document really being written; the stack holds the documents really finished. While the
 * checks send a document back, the stamp says so in amber.
 */
function writingDesk(parts) {
  return h('div', { class: 'ag-wscene', 'aria-hidden': 'true', 'data-status': 'writing' },
    h('span', { class: 'ag-wscene-glow' }),
    h('div', { class: 'ag-wbot' }, h('span', { class: 'ag-orb-ring' }), botHead('spec', 'is-large')),
    h('span', { class: 'ag-wglyph is-1' }, '{ }'), h('span', { class: 'ag-wglyph is-2' }, '[ ]'), h('span', { class: 'ag-wglyph is-3' }, '</>'),
    h('div', { class: 'ag-wsheet' },
      h('span', { class: 'ag-wsheet-tab' }, parts.sheetCode),
      [0, 1, 2, 3, 4, 5].map((i) => h('span', { class: `ag-wline is-${i + 1}` })),
      h('span', { class: 'ag-wstamp' }, h('span', { class: 'is-ok' }, icon('check', 12), 'Checked'), h('span', { class: 'is-fix' }, icon('wrench', 12), 'Fixing'))),
    h('span', { class: 'ag-wpen' }, h('i')),
    parts.stack,
    h('span', { class: 'ag-wdesk' }));
}
