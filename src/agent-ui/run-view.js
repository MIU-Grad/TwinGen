// The Build step: the approved station before the build, the Builder at work in its sandbox (what
// it is doing, from its transcript), then the automatic checks with the screenshots and the code
// criteria, then the visual review loop (the Visual reviewer's rounds and the Fixer's fixes, D32).
import { fileUrl, money } from './api.js';
import { h, icon, prose } from './dom.js';
import { botHead } from './crew-view.js';
import { BUILD_STEPS, buildProgress, clock, criteriaOf, nodeIndex, nodeOf, roundProblems, sandboxProblem } from './model.js';

const NODE_LABEL = { clarify: 'Clarify', spec: 'Spec', approve: 'You approve', build: 'Build', checks: 'Checks', review: 'Visual review', fix: 'Fix', done: 'Done' };
const ORDER = ['clarify', 'spec', 'approve', 'build', 'checks', 'review', 'fix', 'done'];
const CAP_MINUTES = 45;
const MODEL_NAME = { sonnet: 'Sonnet 5.5', opus: 'Opus 5.5', haiku: 'Haiku 5.5' };

const elapsed = (from, to = null) => (Date.parse(to ?? new Date().toISOString()) - Date.parse(from)) / 1000;

/** Where a role runs now, as a chip: its model, or the saved run it replays. */
function roleChip(crew, id) {
  const r = crew?.crew?.roles?.[id];
  if (!r) return null;
  if (r.runsOn === 'mock') return { mock: true, text: 'Mock' };
  return { mock: false, text: `${MODEL_NAME[r.model] ?? r.model}${r.effort ? ` · ${r.effort}` : ''}` };
}

/**
 * Before the build: the approved station and what it is made of, who builds it and on which
 * models, how the build goes, and the button that starts it.
 */
export function buildLaunch(state, actions) {
  const b = state.build;
  const spec = b.spec.current;
  const builder = roleChip(state.crew, 'builder');
  const problem = builder && !builder.mock ? sandboxProblem(state.health) : null;
  const lowMemory = builder && !builder.mock && state.health?.freeMemoryGb != null && state.health.freeMemoryGb < state.health.needMemoryGb;
  const member = (ic, name, line, model) => h('li', {},
    h('span', { class: 'ag-role-icon' }, icon(ic, 16)),
    h('div', {}, h('strong', {}, name), h('small', {}, line)),
    model && h('span', { class: `ag-chip ${model.mock ? 'is-warn' : 'is-quiet'}` }, model.text));
  const equipment = (spec.equipment ?? []).filter((e) => e.kind !== 'floor');
  return h('section', { class: 'ag-launch' },
    h('header', { class: 'ag-step-head ag-launch-head' },
      h('div', {},
        h('h1', {}, 'Build the station'),
        h('p', { class: 'ag-lede' }, 'The Builder writes the station’s code from the approved spec in its sandbox, and checks it with npm run verify. Then the Visual reviewer looks at it like a customer.')),
      h('div', { class: 'ag-launch-actions' },
        h('div', { class: 'ag-launch-buttons' },
          h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.busy, onclick: actions.reset, title: 'Keep this build on the server and start a new station' }, icon('plus', 16), 'New station'),
          h('button', { type: 'button', class: 'ag-btn is-primary is-large', disabled: state.busy || Boolean(problem), onclick: actions.buildStart }, icon('hammer', 16), 'Build with the crew')),
        h('small', {}, builder?.mock ? 'Mock replays a saved build for free.' : 'On the subscription: about 35 minutes, 45 at most.'))),
    (problem || lowMemory) && h('div', { class: 'ag-banner is-danger' }, icon('circle-alert', 16),
      h('p', {}, h('strong', {}, problem ? `${problem}. ` : 'Not enough free memory. '), problem ? 'The Builder runs in the sandbox: agent/pilot/README.md has the one-time setup.' : `The Builder needs ${state.health.needMemoryGb} GB free and ${state.health.freeMemoryGb} GB are. Close something first.`)),
    h('div', { class: 'ag-launch-grid' },
      h('article', { class: 'ag-card ag-launch-plan' },
        h('header', { class: 'ag-launch-plan-head' },
          h('div', {},
            h('span', { class: 'ag-chip is-soon' }, icon('lock', 12), `Approved, revision ${spec.meta.revision}`),
            h('h2', {}, spec.meta.name),
            h('p', {}, spec.meta.summary))),
        h('ol', { class: 'ag-launch-stations' }, equipment.map((e, i) => h('li', { style: { '--i': i } },
          h('span', { class: 'ag-launch-num' }, String(i + 1)),
          h('div', { class: 'ag-launch-st' },
            h('div', { class: 'ag-launch-st-top' }, h('strong', {}, e.name), h('code', {}, e.id)),
            e.details?.[0] && h('small', {}, e.details[0]),
            h('div', { class: 'ag-launch-tags' }, e.kit ? h('span', {}, `kit: ${e.kit}`) : h('span', { class: 'is-open' }, 'The Builder writes this one'))))))),
      h('aside', { class: 'ag-launch-side' },
        h('article', { class: 'ag-card ag-launch-crew' },
          h('header', {}, h('div', { class: 'ag-launch-bot' }, botHead('scene')), h('div', {}, h('h2', {}, 'Scene crew'), h('small', {}, 'Who builds it'))),
          h('ul', { class: 'ag-launch-members' },
            member('hammer', 'Builder', 'Writes the station code on the kit and runs the checks', builder),
            member('shield-check', 'Automatic checks', 'npm run verify: scene checks and code criteria. No model, free', null),
            member('scan-eye', 'Visual reviewer', 'Sees only the screenshots and the spec', roleChip(state.crew, 'reviewer')),
            member('wrench', 'Fixer', 'Applies what the review finds, two rounds at most', roleChip(state.crew, 'fixer'))),
          builder?.mock && h('div', { class: 'ag-banner' }, icon('triangle-alert', 16), h('p', {}, h('strong', {}, 'The Builder is on Mock.'), ' It replays the saved bearing-press build, not this spec. Choose Subscription for it on Meet the crew to build this station.')),
          h('a', { class: 'ag-link', href: '#/crew' }, 'Change the models', icon('arrow-right', 14))),
        h('article', { class: 'ag-card ag-launch-how' },
          h('h2', {}, 'How the build goes'),
          h('ol', {},
            h('li', {}, h('span', {}, icon('hammer', 14)), h('p', {}, h('strong', {}, 'The Builder writes the station.'), ' You see what it is doing as it works.')),
            h('li', {}, h('span', {}, icon('shield-check', 14)), h('p', {}, h('strong', {}, 'The automatic checks judge it.'), ' Screenshots, scene checks and every code criterion of the spec.')),
            h('li', {}, h('span', {}, icon('scan-eye', 14)), h('p', {}, h('strong', {}, 'You start the visual review.'), ' The reviewer judges the rest; the Fixer repairs what it finds.')))))));
}

export function renderRun(state, actions) {
  const b = state.build;
  const record = b.build;
  const node = nodeOf(b);
  const at = nodeIndex(node);
  const replay = record.runsOn === 'mock';
  const rounds = b.review?.rounds ?? [];
  const fixes = rounds.filter((r) => r.fix).length;
  const spent = (record.costUsd ?? 0) + (b.review?.costUsd ?? 0);
  return h('section', { class: 'ag-run' },
    h('header', { class: 'ag-run-head' },
      h('div', {},
        h('div', { class: 'ag-spec-meta' },
          h('span', { class: `ag-chip ${replay ? 'is-soon' : 'is-quiet'}` }, icon(replay ? 'flask-conical' : 'bot', 12), replay ? 'Replay of a saved build, $0' : `Built by the crew on ${MODEL_NAME[record.model] ?? record.model}`),
          record.station && h('code', {}, `src/station/generated/${record.station}/`)),
        h('h1', {}, b.spec.current.meta.name)),
      h('button', { type: 'button', class: 'ag-btn is-ghost is-small', onclick: actions.reset }, icon('plus', 14), 'New station')),

    h('ol', { class: 'ag-trail', 'aria-label': 'Where the build is' }, ORDER.filter((n) => n !== 'fix' || fixes > 0).map((n) => {
      const i = ORDER.indexOf(n);
      const cls = i < at || node === 'done' ? 'is-done' : n === node ? 'is-now' : '';
      return h('li', { class: cls }, h('span', { class: 'ag-trail-dot' }, cls === 'is-done' ? icon('check', 12) : n === 'approve' ? icon('lock', 12) : null), h('span', {}, NODE_LABEL[n]), h('code', {}, n));
    })),

    h('div', { class: 'ag-run-grid' },
      h('aside', { class: 'ag-plan' },
        h('h2', {}, 'This build'),
        h('ol', {}, stagesOf(b).map((p, i) => h('li', { class: p.state === 'done' ? 'is-approved' : p.state === 'now' ? 'is-building is-working' : p.state === 'bad' ? 'is-failed' : 'is-planned' },
          h('span', { class: 'ag-plan-mark' }, p.state === 'done' ? icon('check', 12) : p.state === 'bad' ? icon('x', 12) : String(i + 1)),
          h('span', {}, p.title),
          p.state === 'now' && h('span', { class: 'ag-plan-spin', 'aria-hidden': 'true' })))),
        h('dl', { class: 'ag-run-facts' },
          h('dt', {}, 'Fix rounds'), h('dd', {}, `${fixes} of 2`),
          h('dt', {}, 'Spent'), h('dd', { title: 'At API prices; on the subscription nothing is billed per token' }, money(spent)),
          record.result?.summary?.minutes != null && [h('dt', {}, 'Build time'), h('dd', {}, `${record.result.summary.minutes} min`)])),
      h('div', { class: 'ag-run-main' }, mainCard(state, actions))),

    (record.events?.length ?? 0) > 0 && h('details', { class: 'ag-card ag-more ag-log' },
      h('summary', {}, icon('chevron-down', 16), 'Builder log'),
      h('ol', {}, [...record.events].reverse().map((e) => h('li', {}, h('time', {}, e.t != null ? clock(e.t) : ''), h('code', {}, e.kind === 'tool' ? e.tool : e.kind), h('span', {}, e.text))))),
    (b.review?.lines?.length ?? 0) > 0 && h('details', { class: 'ag-card ag-more ag-log' },
      h('summary', {}, icon('chevron-down', 16), 'Review loop log'),
      h('ol', {}, [...b.review.lines].reverse().map((line) => h('li', {}, h('span', {}, line))))));
}

/** The steps of this build, for the side list. */
function stagesOf(b) {
  const build = b.build;
  const review = b.review;
  const states = [{ title: 'Builder writes the station', state: build.status === 'running' ? 'now' : build.status === 'passed' ? 'done' : 'bad' }];
  states.push({ title: 'Automatic checks', state: build.status === 'running' ? 'todo' : build.result?.report?.passed ? 'done' : build.result ? 'bad' : 'todo' });
  if (!review) states.push({ title: 'Visual review', state: 'todo' });
  else {
    review.rounds.forEach((r) => {
      states.push({ title: `Review round ${r.round + 1}: ${r.accepted ? 'accepted' : 'fix asked'}`, state: 'done' });
      if (r.fix) states.push({ title: `Fix ${r.fix.round}`, state: 'done' });
    });
    if (review.status === 'running') states.push({ title: review.rounds.length ? 'Fixing, then reviewing again' : 'Visual review', state: 'now' });
  }
  return states;
}

function mainCard(state, actions) {
  const b = state.build;
  const record = b.build;
  if (record.status === 'running') return buildingView(state, actions);
  if (!record.result) {
    return h('article', { class: 'ag-card ag-error' },
      h('header', {}, h('h2', {}, icon('circle-alert', 16), record.status === 'stopped' ? 'The build was stopped' : 'The Builder stopped')),
      h('p', {}, b.error ?? record.lines?.at(-1) ?? 'It ended without a result.'),
      h('footer', {}, h('a', { class: 'ag-btn is-ghost', href: '#/crew' }, icon('settings-2', 16), 'Meet the crew'), h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: actions.buildStart }, icon('refresh-ccw', 16), 'Build again')));
  }
  const review = b.review;
  return h('div', { class: 'ag-done' },
    review?.status === 'running' ? reviewingView(state, actions) : review && review.status !== 'stopped' ? reviewResult(b) : reviewLaunch(state, actions),
    review?.rounds?.length > 0 && [...review.rounds].reverse().map((r) => roundCard(r, review)),
    checksCard(b));
}

// ---------- the Builder at work ----------

/** While the Builder works: what it has done so far, what it is doing now, the time against the cap. */
function buildingView(state, actions) {
  const record = state.build.build;
  const replay = record.runsOn === 'mock';
  const steps = h('ol', { class: 'ag-build-steps' });
  const clockEl = h('span', { class: 'ag-build-clock' });
  const now = h('p', { class: 'ag-building-now' });
  const log = h('ol', { class: 'ag-build-log', 'aria-label': 'What the Builder did last' });
  const update = () => {
    if (!steps.isConnected && steps.childNodes.length) return;
    const p = buildProgress(record.events);
    steps.replaceChildren(...BUILD_STEPS.map(([, ic, name, line], i) => h('li', { class: i < p.at ? 'is-done' : i === p.at ? 'is-now' : '', style: { '--i': i } },
      h('span', { class: 'ag-reading-mark' }, icon(i < p.at ? 'check' : ic, i < p.at ? 14 : 15)), h('div', {}, h('strong', {}, name), h('small', {}, line)))));
    now.textContent = p.last ? p.last.text : 'Starting the sandbox…';
    log.replaceChildren(...(record.events ?? []).slice(-6).reverse().map((e) => h('li', {}, h('time', {}, e.t != null ? clock(e.t) : ''), h('span', {}, e.text))));
  };
  const tick = () => {
    if (!clockEl.isConnected && clockEl.textContent) return clearInterval(timer);
    clockEl.textContent = replay ? `${clock(elapsed(record.startedAt))} · replaying` : `${clock(elapsed(record.startedAt))} of ${CAP_MINUTES}:00`;
    return null;
  };
  const timer = setInterval(tick, 1000);
  tick();
  update();
  state.live = update;
  return h('article', { class: 'ag-card ag-building', 'aria-busy': 'true', 'aria-live': 'polite' },
    h('div', { class: 'ag-building-top' },
      h('div', { class: 'ag-building-bot' }, botHead('scene')),
      h('div', { class: 'ag-building-title' },
        h('span', { class: 'ag-building-sub' }, replay ? 'Replaying a saved build' : `${MODEL_NAME[record.model] ?? record.model} in the sandbox`, h('span', { class: 'ag-build-sep' }), clockEl),
        h('h2', {}, `Building ${state.build.spec.current.meta.name}`),
        now)),
    h('div', { class: 'ag-building-body' },
      steps,
      h('div', { class: 'ag-building-side' }, blueprint(4), log)),
    h('footer', {}, h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.sending, onclick: actions.buildStop }, icon('circle-stop', 16), 'Stop the build')));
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

// ---------- the automatic checks ----------

function checksCard(b) {
  const result = b.build.result;
  const report = result.report;
  const c = criteriaOf(report);
  const ok = b.build.status === 'passed';
  const station = b.build.station;
  return h('article', { class: `ag-card ag-result-full${ok ? ' is-ok' : ''}` },
    h('div', { class: 'ag-result' },
      h('span', { class: 'ag-result-mark' }, icon(ok ? 'shield-check' : 'triangle-alert', 22)),
      h('div', {},
        h('h2', {}, ok ? `Built, and all ${c.code.length} code criteria pass` : c.failed ? `${c.failed} of ${c.code.length} code criteria fail` : 'Built; the automatic checks found problems'),
        h('p', {}, `${station} in src/station/generated/. ${report ? `${report.triangles?.toLocaleString() ?? '?'} triangles, ${report.meshes ?? '?'} meshes, ${report.consoleErrors} console errors.` : 'No verify report was found.'}`),
        station && h('a', { class: 'ag-link', href: `/?scene=${encodeURIComponent(station)}` }, 'Open this station in the twin', icon('arrow-right', 14)))),
    result.shots?.length > 0 && h('div', { class: 'ag-shots' }, result.shots.map((shot) => h('a', { class: 'ag-shot', href: fileUrl(shot.file), target: '_blank', rel: 'noopener' },
      h('img', { src: fileUrl(shot.file), alt: `${station} at ${shot.time} s, ${shot.cam} view`, loading: 'lazy' }),
      h('small', {}, `${shot.time} s · ${shot.cam}${shot.criterion ? ` · ${shot.criterion}` : ''}`)))),
    report && h('details', { class: 'ag-station-notes', open: !ok },
      h('summary', {}, icon('list-checks', 14), `Acceptance criteria: ${c.passed} of ${c.code.length} code criteria pass, ${c.reviewer.length} for the visual review`),
      h('table', { class: 'ag-diff ag-criteria' },
        h('tbody', {}, [...c.code, ...c.reviewer].map((x) => h('tr', { class: `is-${x.result}` },
          h('td', {}, h('span', { class: `ag-verdict is-${x.result}` }, x.result)),
          h('td', {}, h('code', {}, x.id), h('div', {}, x.text), x.detail && h('small', { class: 'ag-muted' }, x.detail)))))),
      [...(report.problems ?? []), ...(report.warnings ?? [])].length > 0 && h('ul', { class: 'ag-findings' },
        (report.problems ?? []).map((p) => h('li', { class: 'is-error' }, icon('circle-alert', 13), typeof p === 'string' ? p : p.message ?? JSON.stringify(p))),
        (report.warnings ?? []).map((p) => h('li', {}, icon('info', 13), typeof p === 'string' ? p : p.message ?? JSON.stringify(p))))),
    result.notes && h('details', { class: 'ag-station-notes' },
      h('summary', {}, icon('file-text', 14), 'The Builder’s notes (NOTES.md)'),
      h('pre', { class: 'ag-json ag-notes-text' }, result.notes)));
}

// ---------- the visual review ----------

function reviewLaunch(state, actions) {
  const b = state.build;
  const reviewer = roleChip(state.crew, 'reviewer');
  const fixer = roleChip(state.crew, 'fixer');
  const replay = b.build.runsOn === 'mock';
  const mock = reviewer?.mock || fixer?.mock;
  return h('article', { class: 'ag-card ag-editor' },
    h('header', {}, h('h2', {}, icon('scan-eye', 16), 'Visual review'), h('span', { class: 'ag-card-sub' }, 'The criteria code cannot judge, seen like a customer would')),
    h('p', {}, 'The Visual reviewer sees only the screenshots and the spec. When it finds problems, the Fixer changes the code and the station is shot and reviewed again: two fix rounds at most, then it is handed to you.'),
    b.review?.status === 'stopped' && h('p', { class: 'ag-muted' }, 'The last review was stopped.'),
    mock && h('div', { class: 'ag-banner' }, icon('triangle-alert', 16), h('p', {}, h('strong', {}, 'The review is on Mock.'), ' It replays the saved ST2 review loop (accepted after two fixes), not this station.')),
    !mock && replay && h('div', { class: 'ag-banner is-danger' }, icon('circle-alert', 16), h('p', {}, 'This build was a replay, so there is no station of this build to review live. Put the reviewer on Mock, or build the station on the subscription.')),
    h('footer', {},
      h('span', { class: 'ag-muted' }, `Reviewer: ${reviewer?.text ?? '?'} · Fixer: ${fixer?.text ?? '?'}`),
      h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy || (!mock && replay), onclick: actions.reviewStart }, icon('scan-eye', 16), 'Start the visual review')));
}

function reviewingView(state, actions) {
  const review = state.build.review;
  const last = review.lines?.at(-1) ?? 'Taking the screenshots…';
  return h('article', { class: 'ag-card ag-building', 'aria-busy': 'true', 'aria-live': 'polite' },
    h('div', { class: 'ag-building-top' },
      h('div', { class: 'ag-building-bot' }, botHead('scene')),
      h('div', { class: 'ag-building-title' },
        h('span', { class: 'ag-building-sub' }, review.runsOn === 'mock' ? 'Replaying a saved review' : `Reviewer ${MODEL_NAME[review.reviewer] ?? review.reviewer}, Fixer ${MODEL_NAME[review.fixer] ?? review.fixer}`, h('span', { class: 'ag-build-sep' }), `round ${review.rounds.length + 1}`),
        h('h2', {}, review.rounds.length ? 'Fixing, then reviewing again' : 'Reviewing the station'),
        h('p', { class: 'ag-building-now' }, last))),
    h('footer', {}, h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.sending, onclick: actions.reviewStop }, icon('circle-stop', 16), 'Stop the review')));
}

function reviewResult(b) {
  const review = b.review;
  const accepted = review.status === 'accepted';
  const station = review.station ?? b.build.station;
  return h('article', { class: `ag-card ag-result${accepted ? ' is-ok' : ''}` },
    h('span', { class: 'ag-result-mark' }, icon(accepted ? 'shield-check' : 'triangle-alert', 22)),
    h('div', {},
      h('h2', {}, accepted ? `The review accepts it${review.end?.fixRounds ? ` after ${review.end.fixRounds} fix round${review.end.fixRounds === 1 ? '' : 's'}` : ''}` : review.status === 'failed' ? 'The review loop stopped early' : 'Handed to you: the review still has findings'),
      h('p', {}, accepted ? 'Every criterion is judged. The station is in the twin under Scene, next to the hand-written ones.' : 'The last round’s findings are below. Fix them by hand, or build again with a changed spec.'),
      review.runsOn === 'mock' && h('p', { class: 'ag-muted' }, `A replay: these rounds are the saved review of ${review.station}.`),
      station && h('a', { class: 'ag-link', href: `/?scene=${encodeURIComponent(station)}` }, 'Open this station in the twin', icon('arrow-right', 14))));
}

/** One review round: its verdict, what failed or stayed unsure, the problems with their screenshots, the fix. */
function roundCard(round, review) {
  const problems = roundProblems(round);
  return h('article', { class: 'ag-card ag-round' },
    h('header', {},
      h('h2', {}, icon(round.accepted ? 'shield-check' : 'scan-eye', 16), `Round ${round.round + 1}: ${round.accepted ? 'accepted' : 'fix asked'}`),
      h('span', { class: 'ag-card-sub' }, `${round.major} major, ${round.minor} minor${round.failed?.length ? ` · failed ${round.failed.join(', ')}` : ''}${round.unsure?.length ? ` · unsure ${round.unsure.join(', ')}` : ''}${review.runsOn === 'mock' ? '' : ` · ${money(round.costUsd)}`}`)),
    round.review?.summary && h('div', { class: 'ag-round-summary' }, prose(round.review.summary)),
    problems.length > 0 && h('details', { class: 'ag-station-notes', open: !round.accepted },
      h('summary', {}, icon('list-checks', 14), `${problems.length} problem${problems.length === 1 ? '' : 's'}`),
      h('ul', { class: 'ag-problems' }, problems.map((p) => h('li', { class: `is-${p.severity}` },
        h('div', { class: 'ag-problem-top' }, h('span', { class: `ag-verdict is-${p.severity === 'major' ? 'fail' : 'unsure'}` }, p.severity), p.criterion && h('code', {}, p.criterion), p.where && h('code', {}, p.where)),
        h('p', {}, p.what),
        p.fix && h('p', { class: 'ag-muted' }, h('strong', {}, 'Fix: '), p.fix),
        p.files.length > 0 && h('div', { class: 'ag-shots is-small' }, p.files.map((s) => h('a', { class: 'ag-shot', href: fileUrl(s.file), target: '_blank', rel: 'noopener' }, h('img', { src: fileUrl(s.file), alt: s.name, loading: 'lazy' })))))))),
    round.fix && h('p', { class: 'ag-shell-line' }, icon('wrench', 14), h('span', {}, `Fixer, round ${round.fix.round}: ${round.fix.minutes ?? '?'} min${review.runsOn === 'mock' ? '' : `, ${money(round.fix.costUsd)}`}`)));
}
