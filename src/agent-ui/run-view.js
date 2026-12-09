// A Station Builder run: the orchestrator's trail, the station plan, the gate waiting for you (its
// spec.json diff, Approve or Send back), then the written line with its checks and the Part editor.
import { h, icon } from './dom.js';

const NODE_LABEL = { clarify: 'Clarify', spec: 'Spec', approve: 'You approve', build: 'Plan & build', checks: 'Checks', fix: 'Fix', done: 'Done' };
const ORDER = ['clarify', 'spec', 'approve', 'build', 'checks', 'fix', 'done'];
const PHASES = ['layout', 'machines', 'process'];
const PHASE_LABEL = { layout: 'Layout', machines: 'Machines', process: 'Process' };

/** A diff value in a few words: items by id, objects by their fields, long text cut. */
const short = (v) => {
  if (v === undefined) return '';
  if (Array.isArray(v)) {
    const names = v.map((x) => (x && typeof x === 'object' ? x.id ?? x.name ?? x.type : x)).filter((x) => x !== undefined);
    return `${v.length} item${v.length === 1 ? '' : 's'}${names.length ? `: ${names.slice(0, 6).join(', ')}${names.length > 6 ? ', ...' : ''}` : ''}`;
  }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    const label = v.name ?? v.title ?? v.id;
    return `${label ? `${label}: ` : ''}${keys.slice(0, 6).join(', ')}${keys.length > 6 ? ', ...' : ''}`;
  }
  const text = String(v);
  return text.length > 90 ? `${text.slice(0, 87)}...` : text;
};

/** The choice after approval: build with the crew, or the bottling rehearsal. */
export function buildChoice(modes, state, actions) {
  return h('article', { class: 'ag-card ag-build-choice' },
    h('header', {}, h('h2', {}, icon('hammer', 16), 'Build it'), h('span', { class: 'ag-card-sub' }, 'The Builder works station by station. You approve each phase.')),
    h('div', { class: 'ag-build-modes' }, modes.map((m) => h('button', {
      type: 'button', class: `ag-mode${m.id === 'rehearsal' && !m.matches ? ' is-dim' : ''}`, disabled: state.busy,
      onclick: () => actions.startRun(m.id, m.name),
    },
    h('span', { class: 'ag-preset-icon' }, icon(m.id === 'rehearsal' ? 'flask-conical' : 'bot', 18)),
    h('span', { class: 'ag-preset-text' }, h('strong', {}, m.label), h('small', {}, m.about),
      m.id === 'rehearsal' && h('small', { class: m.matches ? 'ag-ok' : 'ag-warn' }, m.matches ? 'Your spec has the same four stations.' : 'Your line has other stations, so the twin will show the sample bottling line, not yours.'))))));
}

export function renderRun(run, state, actions) {
  const at = ORDER.indexOf(run.node);
  return h('section', { class: 'ag-run' },
    h('header', { class: 'ag-run-head' },
      h('div', {},
        h('div', { class: 'ag-spec-meta' },
          h('span', { class: `ag-chip ${run.mode === 'rehearsal' ? 'is-soon' : 'is-quiet'}` }, icon(run.mode === 'rehearsal' ? 'flask-conical' : 'bot', 12), run.mode === 'rehearsal' ? 'Rehearsal, scripted answers, $0' : 'Built by the crew'),
          h('code', {}, `src/station/generated/${run.lineId}/`)),
        h('h1', {}, run.title)),
      h('button', { type: 'button', class: 'ag-btn is-ghost is-small', onclick: actions.reset }, icon('plus', 14), 'New station')),

    h('ol', { class: 'ag-trail', 'aria-label': 'Where the run is' }, ORDER.filter((n) => n !== 'fix' || run.fixRounds > 0).map((n) => {
      const i = ORDER.indexOf(n);
      const cls = i < at || run.node === 'done' ? 'is-done' : n === run.node ? 'is-now' : '';
      return h('li', { class: cls }, h('span', { class: 'ag-trail-dot' }, cls === 'is-done' ? icon('check', 12) : n === 'approve' ? icon('lock', 12) : null), h('span', {}, NODE_LABEL[n]), h('code', {}, n));
    })),

    h('div', { class: 'ag-run-grid' },
      h('aside', { class: 'ag-plan' },
        h('h2', {}, 'Stations'),
        h('ol', {}, run.plan.map((p, i) => h('li', { class: `is-${p.state}` },
          h('span', { class: 'ag-plan-mark' }, p.state === 'approved' || run.node === 'done' || run.node === 'checks' ? icon('check', 12) : String(i + 1)),
          h('span', {}, p.title),
          p.state === 'building' && run.gate && h('span', { class: 'ag-phase-pips' }, PHASES.map((ph) => h('span', { class: PHASES.indexOf(ph) < PHASES.indexOf(run.gate.phase) ? 'is-done' : ph === run.gate.phase ? 'is-now' : '' })))))),
        h('dl', { class: 'ag-run-facts' },
          h('dt', {}, 'Fix rounds'), h('dd', {}, `${run.fixRounds} of ${run.maxFixRounds}`),
          h('dt', {}, 'Spent'), h('dd', {}, `$${run.cost.toFixed(4)}`))),
      h('div', { class: 'ag-run-main' }, mainCard(run, state, actions))),

    run.log.length > 0 && h('details', { class: 'ag-card ag-more ag-log' },
      h('summary', {}, icon('chevron-down', 16), 'Run log'),
      h('ol', {}, [...run.log].reverse().map((l) => h('li', { class: l.error ? 'is-error' : '' }, h('time', {}, new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })), h('code', {}, l.node), h('span', {}, l.text))))));
}

function mainCard(run, state, actions) {
  const i = run.interrupt;
  if (i?.kind === 'gate' && run.gate) return gateCard(run, state, actions);
  if (i?.kind === 'error') {
    return h('article', { class: 'ag-card ag-error' },
      h('header', {}, h('h2', {}, icon('circle-alert', 16), 'The Builder stopped')),
      h('p', {}, i.message),
      i.code === 'mock' && h('p', { class: 'ag-muted' }, 'Mock replays recorded answers only, and this line has none. Run the bottling rehearsal for a free walk-through, or choose Claude API or OpenAI for the Builder on Meet the crew.'),
      h('footer', {}, h('a', { class: 'ag-btn is-ghost', href: '#/crew' }, icon('settings-2', 16), 'Meet the crew'), h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: () => actions.runAct('retry') }, icon('refresh-ccw', 16), 'Try again')));
  }
  if (run.node === 'done') return doneCard(run, state, actions);
  return h('article', { class: 'ag-card' }, h('p', { class: 'ag-muted' }, 'Working…'));
}

function gateCard(run, state, actions) {
  const g = run.gate;
  const d = g.specDiff ?? { ops: [] };
  let comment = '';
  const rejectBox = h('div', { class: 'ag-reject', hidden: true },
    h('textarea', { rows: 2, placeholder: `What should change in the ${g.phase}?`, 'aria-label': 'What should change', oninput: (e) => { comment = e.target.value; } }),
    h('button', { type: 'button', class: 'ag-btn', disabled: state.busy, onclick: () => actions.runAct('reject', { comment }) }, icon('send', 16), 'Send back'));
  return h('article', { class: `ag-card ag-gate${g.ok ? '' : ' is-failed'}` },
    h('header', {},
      h('div', {},
        h('h2', {}, icon('git-compare-arrows', 16), `${g.title}: ${PHASE_LABEL[g.phase]} draft`),
        h('div', { class: 'ag-phase-tabs' }, PHASES.map((ph) => h('span', { class: PHASES.indexOf(ph) < PHASES.indexOf(g.phase) ? 'is-done' : ph === g.phase ? 'is-now' : '' }, PHASE_LABEL[ph])))),
      d.file && h('code', { class: 'ag-gate-file' }, d.file)),
    !g.ok && h('div', { class: 'ag-banner' }, icon('triangle-alert', 16), h('p', {}, 'This draft failed its checks after the retries. Send it back with a comment saying what to change.')),
    d.ops.length
      ? h('div', { class: 'ag-diff-wrap' }, h('table', { class: 'ag-diff' },
        h('thead', {}, h('tr', {}, h('th', {}, 'spec.json'), h('th', {}, 'Before'), h('th', {}, 'After'))),
        h('tbody', {}, d.ops.slice(0, 60).map((o) => h('tr', { class: `is-${o.op}` },
          h('td', {}, h('span', { class: 'ag-op' }, o.op), h('code', { title: o.path }, o.label)),
          h('td', { class: 'ag-before' }, o.op === 'add' ? '' : short(o.from)),
          h('td', { class: 'ag-after' }, o.op === 'remove' ? '' : short(o.value)))))),
      d.ops.length > 60 && h('p', { class: 'ag-muted' }, `${d.ops.length - 60} more changes in ${d.file}.`))
      : h('p', { class: 'ag-muted' }, d.note ?? 'No change to the spec in this phase.'),
    (g.findings?.length > 0 || g.notes?.length > 0) && h('ul', { class: 'ag-findings' },
      g.notes.map((n) => h('li', {}, icon('info', 13), n)),
      g.findings.map((f) => h('li', { class: `is-${f.severity}` }, icon(f.severity === 'error' ? 'circle-alert' : 'info', 13), `${f.check}: ${f.message}`))),
    h('footer', {},
      h('button', { type: 'button', class: 'ag-btn is-ghost', onclick: (e) => { rejectBox.hidden = !rejectBox.hidden; e.currentTarget.classList.toggle('is-on'); } }, icon('pencil-line', 16), 'Send back'),
      h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy || !g.ok, onclick: () => actions.runAct('approve') }, icon('check', 16), state.busy ? 'Building…' : 'Approve draft')),
    rejectBox);
}

function doneCard(run, state, actions) {
  const ok = run.checks?.ok;
  let request = '';
  return h('div', { class: 'ag-done' },
    h('article', { class: `ag-card ag-result${ok ? ' is-ok' : ''}` },
      h('span', { class: 'ag-result-mark' }, icon(ok ? 'shield-check' : 'triangle-alert', 22)),
      h('div', {},
        h('h2', {}, ok ? 'The line is built and passes every check' : 'The line is built; some checks still fail'),
        h('p', {}, `Written to ${run.written.folder}: ${run.written.specs} specs and ${run.written.files} generated files. It shows in the twin under Scene, next to the hand-written lines and your drag and drop scenes.`),
        h('a', { class: 'ag-link', href: `/?scene=${encodeURIComponent(run.lineId)}` }, 'Open this line in the twin', icon('arrow-right', 14)))),
    run.handover?.length > 0 && h('article', { class: 'ag-card' },
      h('header', {}, h('h2', {}, icon('list-checks', 16), 'Handed to you'), h('span', { class: 'ag-card-sub' }, `after ${run.fixRounds} fix rounds`)),
      h('ul', { class: 'ag-findings' }, run.handover.map((p) => h('li', { class: 'is-error' }, icon('circle-alert', 13), h('code', {}, `${p.file}${p.path}`), ` ${p.message}`)))),
    h('article', { class: 'ag-card ag-editor' },
      h('header', {}, h('h2', {}, icon('pencil-ruler', 16), 'Part editor'), h('span', { class: 'ag-card-sub' }, 'Change one part of the built line in a sentence')),
      run.edit
        ? [
          h('p', {}, h('strong', {}, run.edit.summary || run.edit.request)),
          run.edit.files.map((f) => h('div', { class: 'ag-diff-wrap' }, h('code', { class: 'ag-gate-file' }, f.file), h('table', { class: 'ag-diff' }, h('tbody', {}, f.ops.slice(0, 30).map((o) => h('tr', {}, h('td', {}, h('span', { class: 'ag-op' }, o.op), h('code', {}, o.label)), h('td', { class: 'ag-before' }, short(o.from)), h('td', { class: 'ag-after' }, short(o.value)))))))),
          h('footer', {}, h('button', { type: 'button', class: 'ag-btn is-ghost', onclick: () => actions.runAct('edit/discard') }, icon('x', 16), 'Discard'), h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: () => actions.runAct('edit/apply') }, icon('check', 16), 'Apply')),
        ]
        : h('div', { class: 'ag-thread-compose' },
          h('textarea', { rows: 1, placeholder: 'e.g. "Make Filling 1 second faster"', 'aria-label': 'Change a part', oninput: (e) => { request = e.target.value; },
            onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (request.trim()) actions.runAct('edit', { request }); } } }),
          h('button', { type: 'button', class: 'ag-icon-btn', 'aria-label': 'Propose', disabled: state.busy, onclick: () => request.trim() && actions.runAct('edit', { request }) }, icon('send', 16))),
      state.editReply && h('p', { class: 'ag-muted' }, state.editReply)));
}
