// A Station Builder run: the orchestrator's trail, the station plan, each finished station waiting for
// you (its machines and process steps, settings you can change by hand, its spec.json diff, Approve or
// Send back), the Builder at work in between, then the written line with its checks and the Part editor.
import { h, icon } from './dom.js';
import { botHead } from './crew-view.js';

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

/**
 * Before the build: the approved line and its stations, who builds it and on which models, how the
 * review goes, and the two ways on: build with the crew, or back to the documents to change them.
 */
export function buildLaunch(session, crew, state, actions) {
  const b = session.brief;
  const roles = crew?.settings?.roles ?? {};
  const modelOf = (id) => {
    const r = roles[id];
    if (!r) return null;
    if (r.provider === 'mock') return { mock: true, text: 'Mock' };
    const p = crew.providers?.find((x) => x.id === r.provider);
    return { mock: false, text: p?.models.find((m) => m.id === r.model)?.label ?? r.model };
  };
  const builder = modelOf('builder');
  const member = (ic, name, line, model) => h('li', {},
    h('span', { class: 'ag-role-icon' }, icon(ic, 16)),
    h('div', {}, h('strong', {}, name), h('small', {}, line)),
    model && h('span', { class: `ag-chip ${model.mock ? 'is-warn' : 'is-quiet'}` }, model.text));
  const product = `${words(b.product.key).toLowerCase()}s`;
  return h('section', { class: 'ag-launch' },
    h('header', { class: 'ag-step-head ag-launch-head' },
      h('div', {},
        h('h1', {}, 'Build the line'),
        h('p', { class: 'ag-lede' }, 'The Builder turns the approved spec into stations, one at a time. Each one stops for you to review, change and approve before the next starts.')),
      h('div', { class: 'ag-launch-actions' },
        h('div', { class: 'ag-launch-buttons' },
          h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.busy, onclick: actions.reopen, title: 'Unlock the documents to change them, then approve them again' }, icon('pencil-line', 16), 'Back and edit'),
          h('button', { type: 'button', class: 'ag-btn is-primary is-large', disabled: state.busy, onclick: () => actions.startRun('llm') }, icon('hammer', 16), 'Build with the crew')),
        h('small', {}, 'Live models cost a little; what you spend shows in the bar.'))),
    h('div', { class: 'ag-launch-grid' },
      h('article', { class: 'ag-card ag-launch-plan' },
        h('header', { class: 'ag-launch-plan-head' },
          h('div', {},
            h('span', { class: 'ag-chip is-soon' }, icon('lock', 12), `Approved, revision ${session.approvedRev}`),
            h('h2', {}, b.line.title),
            h('p', {}, `${b.targetPerHour} ${product} per hour, ${b.stations.length} station${b.stations.length === 1 ? '' : 's'} in a row`))),
        h('ol', { class: 'ag-launch-stations' }, b.stations.map((st, i) => h('li', { style: { '--i': i } },
          h('span', { class: 'ag-launch-num' }, String(i + 1)),
          h('div', { class: 'ag-launch-st' },
            h('div', { class: 'ag-launch-st-top' }, h('strong', {}, st.title), h('code', {}, st.code), h('span', { class: 'ag-launch-secs' }, icon('timer', 12), `${st.seconds} s per unit`)),
            h('small', {}, st.does),
            h('div', { class: 'ag-launch-tags' }, st.machines.length
              ? st.machines.slice(0, 4).map((m) => h('span', {}, words(m)))
              : h('span', { class: 'is-open' }, 'The Builder picks the machines'))))))),
      h('aside', { class: 'ag-launch-side' },
        h('article', { class: 'ag-card ag-launch-crew' },
          h('header', {}, h('div', { class: 'ag-launch-bot' }, botHead('scene')), h('div', {}, h('h2', {}, 'Scene crew'), h('small', {}, 'Who builds it'))),
          h('ul', { class: 'ag-launch-members' },
            member('hammer', 'Builder', 'Picks, sizes and programs each machine', builder),
            member('shield-check', 'Automatic checks', 'Clashes, reach and a test run. No model, free', null),
            member('wrench', 'Fixer', 'Repairs what the checks find, a few rounds at most', modelOf('fixer'))),
          builder?.mock && h('div', { class: 'ag-banner' }, icon('triangle-alert', 16), h('p', {}, h('strong', {}, 'The Builder is on Mock.'), ' Mock only replays recorded answers, so it cannot build a new line. Choose a model for it on Meet the crew.')),
          h('a', { class: 'ag-link', href: '#/crew' }, 'Change the models', icon('arrow-right', 14))),
        h('article', { class: 'ag-card ag-launch-how' },
          h('h2', {}, 'How the build goes'),
          h('ol', {},
            h('li', {}, h('span', {}, icon('hammer', 14)), h('p', {}, h('strong', {}, 'The Builder builds a station.'), ' You see it at work.')),
            h('li', {}, h('span', {}, icon('pencil-line', 14)), h('p', {}, h('strong', {}, 'You review it.'), ' Change any setting, then approve it or send it back.')),
            h('li', {}, h('span', {}, icon('shield-check', 14)), h('p', {}, h('strong', {}, 'The line goes into the twin.'), ' Once every station is approved, it is written and checked.')))))),
  );
}

export function renderRun(run, state, actions) {
  const at = ORDER.indexOf(run.node);
  const work = workOf(run, state);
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
        h('ol', {}, run.plan.map((p, i) => {
          const done = p.state === 'approved' || run.node === 'done' || run.node === 'checks' || (work && work.index > i);
          const now = work ? work.index === i : p.state === 'building';
          return h('li', { class: done ? 'is-approved' : now ? `is-building${work ? ' is-working' : ''}` : 'is-planned' },
            h('span', { class: 'ag-plan-mark' }, done ? icon('check', 12) : String(i + 1)),
            h('span', {}, p.title),
            now && !work && run.gate && !run.gate.view && h('span', { class: 'ag-phase-pips' }, PHASES.map((ph) => h('span', { class: PHASES.indexOf(ph) < PHASES.indexOf(run.gate.phase) ? 'is-done' : ph === run.gate.phase ? 'is-now' : '' }))),
            now && !work && run.gate?.view && h('span', { class: 'ag-plan-tag' }, 'Review'),
            now && work && h('span', { class: 'ag-plan-spin', 'aria-hidden': 'true' }));
        })),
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
  const work = workOf(run, state);
  if (work) return buildingView(work);
  if (i?.kind === 'gate' && run.gate?.view) return stationReview(run, state, actions);
  if (i?.kind === 'gate' && run.gate) return gateCard(run, state, actions);
  if (i?.kind === 'error') {
    return h('article', { class: 'ag-card ag-error' },
      h('header', {}, h('h2', {}, icon('circle-alert', 16), 'The Builder stopped')),
      h('p', {}, i.message),
      i.code === 'mock' && h('p', { class: 'ag-muted' }, 'Mock replays recorded answers only, and this line has none. Choose Claude API or OpenAI for the Builder on Meet the crew, then try again.'),
      h('footer', {}, h('a', { class: 'ag-btn is-ghost', href: '#/crew' }, icon('settings-2', 16), 'Meet the crew'), h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: () => actions.runAct('retry') }, icon('refresh-ccw', 16), 'Try again')));
  }
  if (run.node === 'done') return doneCard(run, state, actions);
  return h('article', { class: 'ag-card' }, h('p', { class: 'ag-muted' }, 'Working…'));
}

/** A gate of an older run, one phase at a time: the spec.json diff, Approve or Send back. */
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

// ---------- the Builder at work ----------

const BUILD_STEPS = [
  ['layout', 'layout-grid', 'Choosing the machines', 'Which ones, and where each stands on the line'],
  ['machines', 'ruler', 'Sizing each machine', 'Reach, heights and speeds that fit the product'],
  ['process', 'workflow', 'Writing the process', 'Every move, in order, with its timing'],
  ['checks', 'shield-check', 'Checking the station', 'Clashes, reach, and a test run of one unit'],
];
const FINAL_STEPS = [
  ['specs', 'scroll-text', 'Writing the specs', 'One spec.json per station, and the line spec'],
  ['compile', 'cpu', 'Generating the twin files', 'Stations, layout and the scene manifest'],
  ['checks', 'shield-check', 'Running the line checks', 'The Fixer steps in if a check fails'],
];

/**
 * What the Builder is doing while a call is out: which station, from which step. Null when nothing is
 * building (a Part editor call, or no call at all).
 */
export function workOf(run, state) {
  const w = state.working;
  if (!state.busy || !w || !['start', 'approve', 'reject', 'retry'].includes(w.act)) return null;
  const plan = run?.plan?.length ? run.plan.map((p) => p.title) : w.plan ?? [];
  const at = run?.gate?.index ?? (run ? Math.max(0, run.plan.findIndex((p) => p.state === 'building')) : 0);
  if (w.act === 'approve') {
    const final = at + 1 >= plan.length;
    return { ...w, index: final ? plan.length : at + 1, final, title: final ? null : plan[at + 1], count: plan.length, from: 'layout', checking: w.edits > 0 ? run?.gate?.title : null };
  }
  return { ...w, index: at, final: false, title: plan[at] ?? 'the first station', count: plan.length, from: w.act === 'reject' ? w.phase ?? run?.gate?.phase ?? 'layout' : 'layout' };
}

/** While a station is built: the Builder, the steps lighting in turn, a station taking shape. */
export function buildingView(work) {
  const list = work.final ? FINAL_STEPS : BUILD_STEPS.slice(Math.max(0, BUILD_STEPS.findIndex(([id]) => id === work.from)));
  const rows = [
    ...(work.checking ? [['edits', 'pencil-line', 'Checking your changes', `Your edits to ${work.checking}, placed and tested`]] : []),
    ...list,
  ];
  const steps = h('ol', { class: 'ag-build-steps' }, rows.map(([, ic, name, line], i) => h('li', { class: i === 0 ? 'is-now' : '', style: { '--i': i } },
    h('span', { class: 'ag-reading-mark' }, icon(ic, 15)), h('div', {}, h('strong', {}, name), h('small', {}, line)))));
  const clock = h('span', { class: 'ag-build-clock' }, '0:00');
  const started = work.at ?? Date.now();
  // The steps light in turn (a live model takes a while per phase); the last one waits for the answer.
  const items = [...steps.children];
  let lit = 0;
  const every = work.final ? 1500 : 6500;
  const timer = setInterval(() => {
    if (!steps.isConnected) return clearInterval(timer);
    const secs = Math.floor((Date.now() - started) / 1000);
    clock.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const want = Math.min(items.length - 1, Math.floor((Date.now() - started) / every));
    while (lit < want) {
      items[lit].className = 'is-done';
      items[lit].querySelector('.ag-reading-mark').replaceChildren(icon('check', 14));
      lit += 1;
      items[lit].className = 'is-now';
    }
  }, 250);
  const heading = work.final ? 'Putting the line together' : work.act === 'reject' ? `Rebuilding ${work.title}` : `Building ${work.title}`;
  const sub = work.final ? `All ${work.count} stations are approved` : work.count ? `Station ${work.index + 1} of ${work.count}` : 'First station';
  return h('article', { class: 'ag-card ag-building', 'aria-busy': 'true', 'aria-live': 'polite' },
    h('div', { class: 'ag-building-top' },
      h('div', { class: 'ag-building-bot' }, botHead('scene')),
      h('div', { class: 'ag-building-title' },
        h('span', { class: 'ag-building-sub' }, sub, h('span', { class: 'ag-build-sep' }), clock),
        h('h2', {}, heading),
        h('p', {}, work.final ? 'The Builder writes the line into the twin and runs every check on it.' : 'The Builder works through the station, then shows it to you to review before anything joins the line.'))),
    h('div', { class: 'ag-building-body' },
      steps,
      blueprint(work.final ? work.count : 3)));
}

/** A station taking shape: a moving belt, machines rising onto it one by one, a scan passing over. */
function blueprint(n) {
  const count = Math.max(2, Math.min(n, 6));
  return h('div', { class: 'ag-blueprint', 'aria-hidden': 'true', style: { '--n': count } },
    h('div', { class: 'ag-bp-grid' }),
    h('div', { class: 'ag-bp-machines' }, Array.from({ length: count }, (_, i) => h('span', { class: 'ag-bp-machine', style: { '--i': i } }, h('i')))),
    h('div', { class: 'ag-bp-belt' }, h('span'), h('span'), h('span'), h('span')),
    h('div', { class: 'ag-bp-scan' }));
}

// ---------- reviewing a finished station ----------

/**
 * The station itself in 3D: a frame on station-preview.html, which builds the draft with the twin's
 * own library runtime and plays its cycle on a loop. Full screen uses the browser's full screen when
 * it can, else fills the window; Esc leaves either.
 */
function previewWindow(g) {
  const p = g.preview;
  if (!p) return null;
  if (p.error) return h('div', { class: 'ag-preview is-empty' }, icon('box', 18), h('p', {}, p.error));
  const frame = h('iframe', { class: 'ag-preview-frame', src: `/station-preview.html?src=${encodeURIComponent(p.url)}`, title: `${g.title} in 3D`, allow: 'fullscreen', loading: 'eager' });
  const label = h('span', {}, 'Full screen');
  const wrap = h('section', { class: 'ag-preview', 'aria-label': `${g.title} in 3D` });
  const isFull = () => document.fullscreenElement === wrap || wrap.classList.contains('is-full');
  const sync = () => {
    const full = isFull();
    label.textContent = full ? 'Exit full screen' : 'Full screen';
    toggle.replaceChildren(icon(full ? 'minimize-2' : 'maximize-2', 15), label);
    document.body.classList.toggle('ag-preview-open', wrap.classList.contains('is-full'));
  };
  const leave = () => {
    if (document.fullscreenElement === wrap) document.exitFullscreen();
    wrap.classList.remove('is-full');
    sync();
  };
  const toggle = h('button', { type: 'button', class: 'ag-btn is-small ag-preview-btn', onclick: () => {
    if (isFull()) return leave();
    if (wrap.requestFullscreen) wrap.requestFullscreen().catch(() => { wrap.classList.add('is-full'); sync(); });
    else wrap.classList.add('is-full');
    sync();
  } });
  document.addEventListener('fullscreenchange', function onChange() {
    if (!wrap.isConnected) return document.removeEventListener('fullscreenchange', onChange);
    sync();
  });
  document.addEventListener('keydown', function onKey(e) {
    if (!wrap.isConnected) return document.removeEventListener('keydown', onKey);
    if (e.key === 'Escape' && wrap.classList.contains('is-full')) leave();
  });
  sync();
  wrap.append(
    h('header', { class: 'ag-preview-head' },
      h('div', {}, h('strong', {}, icon('box', 15), `${g.title} in 3D`), h('small', {}, 'Drag to turn, scroll to zoom, right-drag to pan. It plays the station on a loop.')),
      h('div', { class: 'ag-preview-tools' },
        h('button', { type: 'button', class: 'ag-btn is-small is-ghost', title: 'Build the 3D view again', onclick: () => frame.contentWindow?.location.reload() }, icon('rotate-cw', 15), 'Reload'),
        toggle)),
    h('div', { class: 'ag-preview-stage' }, frame));
  return wrap;
}

const PHASE_ABOUT = { layout: 'Layout: which machines, and where', machines: 'Machines: their settings', process: 'Process: the steps and timing' };
const words = (id) => String(id).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
/** A field label and its unit, from "Lens front to the object in focus (m)". */
const labelUnit = (f) => {
  const m = /^(.*?)\s*\(([^)]{1,6})\)\s*$/.exec(String(f.label ?? '').split(';')[0]);
  const label = m ? m[1] : String(f.label ?? f.key).split(';')[0];
  return { label: label === f.key ? words(f.key) : label.replace(/^./, (c) => c.toUpperCase()), unit: f.unit ?? (m ? m[2] : '') };
};

/** Your changes to the waiting station, kept across repaints until it is approved or sent back. */
function editsOf(state, rev) {
  if (state.gateEdits?.rev !== rev) state.gateEdits = { rev, values: {} };
  return state.gateEdits.values;
}

function stationReview(run, state, actions) {
  const g = run.gate;
  const v = g.view;
  const edits = editsOf(state, g.rev);
  const d = g.specDiff ?? { ops: [] };
  const count = h('span', { class: 'ag-edit-count' });
  const approveLabel = h('span', {});
  const undo = h('button', { type: 'button', class: 'ag-link-btn', onclick: () => { state.gateEdits = null; actions.repaint(); } }, icon('undo-2', 14), 'Undo my changes');
  const sync = () => {
    const n = Object.keys(edits).length;
    count.textContent = n ? `${n} change${n === 1 ? '' : 's'}, checked when you approve` : 'Change any value above, or approve as it is';
    approveLabel.textContent = state.busy ? 'Working…' : n ? 'Check and approve' : 'Approve station';
    undo.hidden = !n;
  };

  /** One editable value. `key` names it in `edits`; `edit(value)` is what the server is sent. */
  const control = (key, f, original, edit, extraClass = '') => {
    const { label, unit } = labelUnit(f);
    const wrap = h('label', { class: `ag-sf ${extraClass}`.trim(), title: f.label ?? f.key });
    const mark = () => wrap.classList.toggle('is-edited', key in edits);
    const set = (value) => {
      if (value === original || (typeof value === 'number' && Number.isNaN(value))) delete edits[key];
      else edits[key] = { ...edit(value), shown: value };
      mark();
      sync();
    };
    const current = key in edits ? edits[key].shown : original;
    let input;
    if (f.kind === 'boolean') {
      input = h('input', { type: 'checkbox', class: 'ag-toggle', checked: Boolean(current), onchange: (e) => set(e.target.checked) });
    } else if (f.kind === 'enum') {
      input = h('select', { class: 'ag-sf-input', onchange: (e) => set(e.target.value) }, f.options.map((o) => h('option', { value: o, selected: o === current }, String(o))));
    } else if (f.kind === 'text') {
      input = h('input', { type: 'text', class: 'ag-sf-input is-text', value: current ?? '', maxlength: f.max ?? 80, placeholder: f.placeholder ?? '', oninput: (e) => set(e.target.value) });
    } else {
      input = h('input', { type: 'number', class: 'ag-sf-input', value: current ?? '', min: f.min, max: f.max, step: f.step ?? 'any', inputmode: 'decimal',
        oninput: (e) => set(e.target.value === '' ? original : Number(e.target.value)) });
    }
    wrap.append(h('span', { class: 'ag-sf-label' }, label), h('span', { class: 'ag-sf-value' }, input, unit && h('em', {}, unit)));
    mark();
    return wrap;
  };

  const titleKey = 'title';
  const titleInput = h('input', { class: 'ag-station-title', value: titleKey in edits ? edits[titleKey].shown : v.title, maxlength: 40, 'aria-label': 'Station name',
    oninput: (e) => {
      const value = e.target.value.trim();
      if (!value || value === v.title) delete edits[titleKey];
      else edits[titleKey] = { target: 'title', value, shown: e.target.value };
      e.target.classList.toggle('is-edited', titleKey in edits);
      sync();
    } });
  titleInput.classList.toggle('is-edited', titleKey in edits);

  const machineCard = (m, i) => {
    const fields = m.fields.map((f) => control(`param:${m.id}:${f.key}`, f, f.value, (value) => ({ target: 'param', machine: m.id, key: f.key, value })));
    const shown = fields.slice(0, 4);
    const rest = fields.slice(4);
    return h('article', { class: 'ag-machine', style: { '--i': i } },
      h('header', {}, h('span', { class: 'ag-machine-icon' }, icon('cpu', 15)), h('div', {}, h('strong', {}, words(m.id)), h('code', {}, m.type))),
      m.about && h('p', {}, m.about),
      fields.length ? h('div', { class: 'ag-sf-list' }, shown) : h('p', { class: 'ag-muted' }, 'No settings to change.'),
      rest.length > 0 && h('details', { class: 'ag-machine-more', open: rest.some((el) => el.classList.contains('is-edited')) },
        h('summary', {}, icon('chevron-down', 14), `${rest.length} more setting${rest.length === 1 ? '' : 's'}`),
        h('div', { class: 'ag-sf-list' }, rest)));
  };

  const stepRow = (st, i) => {
    const labelField = { key: 'label', label: 'Step text shown on the HMI', kind: 'text', max: 80, placeholder: 'Step text shown on the HMI' };
    return h('li', { class: 'ag-proc-row', style: { '--i': i }, title: st.about || null },
      h('span', { class: 'ag-proc-num' }, String(i + 1)),
      h('div', { class: 'ag-proc-main' },
        h('div', { class: 'ag-proc-head' },
          h('strong', {}, words(st.op)),
          st.machine && h('span', { class: 'ag-chip is-quiet' }, icon('cpu', 11), words(st.machine))),
        h('div', { class: 'ag-proc-fields' },
          st.label !== null && control(`step:${st.index}:label`, labelField, st.label ?? '', (value) => ({ target: 'step', index: st.index, key: 'label', value }), 'is-wide'),
          st.fields.map((f) => control(`step:${st.index}:${f.key}`, f, f.value, (value) => ({ target: 'step', index: st.index, key: f.key, value }), 'is-compact')))));
  };

  // Send back: say what to change, and which part the Builder redoes (that part and the ones after it).
  let comment = '';
  let part = 'process';
  const parts = h('div', { class: 'ag-segment is-small', role: 'radiogroup', 'aria-label': 'Which part to redo' }, PHASES.map((ph) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(ph === part), title: PHASE_ABOUT[ph],
    onclick: (e) => { part = ph; for (const b of parts.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); },
  }, PHASE_LABEL[ph])));
  const rejectBox = h('div', { class: 'ag-sendback', hidden: true },
    h('div', { class: 'ag-sendback-row' }, h('span', {}, 'Redo from'), parts),
    h('div', { class: 'ag-reject' },
      h('textarea', { rows: 2, placeholder: 'What should the Builder change? For example: use a robot with a longer reach', 'aria-label': 'What should change', oninput: (e) => { comment = e.target.value; } }),
      h('button', { type: 'button', class: 'ag-btn', disabled: state.busy, onclick: () => (comment.trim() ? actions.runAct('reject', { comment, phase: part }) : null) }, icon('send', 16), 'Send back')));

  const approve = () => {
    const list = Object.values(edits).map(({ shown, ...e }) => e);
    actions.runAct('approve', list.length ? { edits: list } : {});
  };
  sync();
  return h('article', { class: `ag-card ag-station${g.ok ? '' : ' is-failed'}` },
    h('header', { class: 'ag-station-head' },
      h('div', { class: 'ag-station-id' },
        h('span', { class: 'ag-station-step' }, `Station ${g.index + 1} of ${g.count}`, v.code && h('code', {}, v.code)),
        titleInput,
        h('div', { class: 'ag-station-meta' },
          h('span', { class: 'ag-chip is-quiet' }, icon('boxes', 12), `${v.machines.length + (v.shell?.machines.length ?? 0)} machines`),
          h('span', { class: 'ag-chip is-quiet' }, icon('workflow', 12), `${v.steps.length} steps`),
          g.ok && h('span', { class: 'ag-chip is-soon' }, icon('shield-check', 12), 'Passes its checks'),
          g.edited > 0 && h('span', { class: 'ag-chip is-quiet' }, icon('pencil-line', 12), 'Has your changes'))),
      h('div', { class: 'ag-station-bot' }, botHead('scene', 'is-small'))),
    !g.ok && h('div', { class: 'ag-banner' }, icon('triangle-alert', 16), h('p', {}, 'This station failed its checks after the retries. Send it back saying what to change.')),
    run.gateProblems?.length > 0 && h('div', { class: 'ag-banner is-danger', role: 'alert' }, icon('circle-alert', 16),
      h('div', {}, h('p', {}, h('strong', {}, 'Your changes broke a check, so nothing was approved.'), ' Change them, or undo them.'),
        h('ul', {}, run.gateProblems.map((p) => h('li', {}, p))))),

    previewWindow(g),

    h('section', { class: 'ag-station-sec' },
      h('h3', {}, icon('cpu', 15), 'Machines', h('small', {}, 'Change any setting; it is checked again before the station is approved')),
      h('div', { class: 'ag-machine-grid' }, v.machines.map(machineCard)),
      v.shell && h('p', { class: 'ag-shell-line' }, icon('layers', 14), h('span', {}, `Built into the ${words(v.shell.type)} frame: `, v.shell.machines.map((m) => words(m.id)).join(', ') || 'no machines'))),

    h('section', { class: 'ag-station-sec' },
      h('h3', {}, icon('workflow', 15), 'Process', h('small', {}, 'What happens to each unit, in order. Times are in seconds')),
      v.steps.length ? h('ol', { class: 'ag-steps' }, v.steps.map(stepRow)) : h('p', { class: 'ag-muted' }, 'No steps.')),

    (g.findings?.length > 0 || g.notes?.length > 0) && h('details', { class: 'ag-station-notes' },
      h('summary', {}, icon('info', 14), `${g.notes.length + g.findings.length} note${g.notes.length + g.findings.length === 1 ? '' : 's'} from the Builder and the checks`),
      h('ul', { class: 'ag-findings' },
        g.notes.map((n) => h('li', {}, icon('info', 13), typeof n === 'string' ? n : n.message)),
        g.findings.map((f) => h('li', { class: `is-${f.severity}` }, icon(f.severity === 'error' ? 'circle-alert' : 'info', 13), `${f.check}: ${f.message}`)))),

    d.ops.length > 0 && h('details', { class: 'ag-station-notes' },
      h('summary', {}, icon('git-compare-arrows', 14), `What this adds to ${d.file ?? 'spec.json'}`, h('span', { class: 'ag-chip is-quiet' }, `${d.ops.length} changes`)),
      h('div', { class: 'ag-diff-wrap' }, h('table', { class: 'ag-diff' },
        h('thead', {}, h('tr', {}, h('th', {}, 'spec.json'), h('th', {}, 'Before'), h('th', {}, 'After'))),
        h('tbody', {}, d.ops.slice(0, 60).map((o) => h('tr', { class: `is-${o.op}` },
          h('td', {}, h('span', { class: 'ag-op' }, o.op), h('code', { title: o.path }, o.label)),
          h('td', { class: 'ag-before' }, o.op === 'add' ? '' : short(o.from)),
          h('td', { class: 'ag-after' }, o.op === 'remove' ? '' : short(o.value)))))))),

    h('footer', { class: 'ag-station-foot' },
      h('div', { class: 'ag-station-foot-left' }, count, undo),
      h('div', { class: 'ag-station-foot-right' },
        h('button', { type: 'button', class: 'ag-btn is-ghost', onclick: (e) => { rejectBox.hidden = !rejectBox.hidden; e.currentTarget.classList.toggle('is-on'); if (!rejectBox.hidden) rejectBox.querySelector('textarea').focus(); } }, icon('message-square-reply', 16), 'Send back'),
        h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy || !g.ok, onclick: approve }, icon('check', 16), approveLabel))),
    rejectBox);
}
