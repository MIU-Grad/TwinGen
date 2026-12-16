// The Build step for a line (step 1.4 of the line builder, D44). A line is built one step at a time
// (agent/server/line-build.mjs): the product once, each station in line order, then the program
// joins them into the line and runs it once from start to end. Everything here is the build
// record's, as the server reports it:
//   Before     the steps, who builds them and how long each takes, and the button
//   During     the checklist of steps (each with its state and time, finished ones with what they
//              came to), and the step at work: what the Builder is doing now, from its transcript
//   After      the line: its run to the end, its belts (the buffers for the simulation model), its
//              screenshots and the link that opens it in the twin; then each step's own results
// The visual review (step 1.6): each built station is reviewed right after its build, the whole
// line after its check. A row shows its review under its build; the step's card, its rounds (the
// station review's round cards); a review not accepted has Review again on its row.
// While it runs, updates change the page in place (state.live): the bot's animation never restarts.
import { fileUrl, money } from './api.js';
import { botHead, mockReviewBanner } from './crew-view.js';
import { agentOrb } from './reading.js';
import { h, icon } from './dom.js';
import { shotStrip } from './gallery.js';
import { BUILD_STEPS, buildProgress, clock, criteriaOf, lineBuildNow, lineBuildRows, lineRetryable, lineRetryPlan, lineRetryQuestion, lineReviewable, mockReviewNote, sandboxProblem } from './model.js';
import { blueprint, roleChip, roundCard } from './run-view.js';

const MODEL_NAME = { sonnet: 'Sonnet 5.5', opus: 'Opus 5.5', haiku: 'Haiku 5.5' };
const STATUS = {
  waiting: 'Waiting its turn',
  running: 'At work',
  passed: 'Passed',
  failed: 'Has problems',
  skipped: 'Skipped',
  stopped: 'Stopped',
};
const TYPICAL = { product: 'about 15 min', station: '25–35 min, then its review', line: 'about 2 min, no model, then its review' };
const REVIEW_ICON = { running: 'scan-eye', accepted: 'shield-check', handedOver: 'triangle-alert', failed: 'circle-alert', stopped: 'circle-stop', skipped: 'minus' };
const REVIEW_TONE = { running: 'writing', accepted: 'ok', handedOver: 'repairing', failed: 'repairing', stopped: 'quiet', skipped: 'quiet' };

const mmss = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function renderLineBuild(state, actions) {
  return state.build.build ? lineRun(state, actions) : lineLaunch(state, actions);
}

// ---------- before ----------

/** The steps before the build starts, as the server will run them (line-build.mjs lineSteps). */
function plannedSteps(b) {
  const line = b.spec.current;
  return [
    { key: 'product', code: 'Product', name: line.product.name, does: 'The product once, for every station: its parts, its stages and how it changes between them' },
    ...line.stations.map((entry) => ({ key: entry.id, code: entry.code, name: entry.name, does: entry.does })),
    { key: 'line', code: 'Line', name: `${line.meta.name}, joined`, does: 'The program joins the stations with belts, then the whole line runs one full run' },
  ];
}

function lineLaunch(state, actions) {
  const b = state.build;
  const line = b.spec.current;
  const builder = roleChip(state.crew, 'builder');
  const problem = builder && !builder.mock ? sandboxProblem(state.health) : null;
  const steps = plannedSteps(b);
  const stations = line.stations.length;
  return h('section', { class: 'ag-launch ag-lb' },
    h('header', { class: 'ag-step-head ag-launch-head' },
      h('div', {},
        h('h1', {}, 'Build the line'),
        h('p', { class: 'ag-lede' }, `The Builder writes the product once, then each of the ${stations} stations in order, each in its own sandbox run, checked with npm run verify. Then the program joins them with belts and runs the whole line once, from the first unit to the last.`)),
      h('div', { class: 'ag-launch-actions' },
        h('div', { class: 'ag-launch-buttons' },
          h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.busy, onclick: actions.reset, title: 'Keep this build on the server and start a new one' }, icon('plus', 16), 'New build'),
          h('button', { type: 'button', class: 'ag-btn is-primary is-large', disabled: state.busy || Boolean(problem), onclick: actions.buildStart }, icon('hammer', 16), 'Build the line')),
        h('small', {}, builder?.mock ? 'Mock replays a saved build for free, in about a minute.' : `On the subscription: about ${Math.round((15 + 30 * stations) / 60 * 10) / 10} hours for ${stations} stations, one run at a time.`))),
    problem && h('div', { class: 'ag-banner is-danger' }, icon('circle-alert', 16), h('p', {}, h('strong', {}, `${problem}. `), 'The Builder runs in the sandbox: agent/pilot/README.md has the one-time setup.')),
    builder?.mock && h('div', { class: 'ag-banner' }, icon('triangle-alert', 16), h('p', {}, h('strong', {}, 'The Builder is on Mock.'), ' It replays the saved live build of the wooden toy car line, step by step: the product, each station and the line check, as they really ran, at speed and for $0. Choose Subscription for the Builder on Meet the crew to build a line for real.')),
    builder?.mock && mockReviewBanner(mockReviewNote({ name: line.meta.name, own: [], other: [] })),
    h('div', { class: 'ag-launch-grid' },
      h('article', { class: 'ag-card ag-launch-plan' },
        h('header', { class: 'ag-launch-plan-head' },
          h('div', {},
            h('span', { class: 'ag-chip is-soon' }, icon('lock', 12), `Approved, revision ${line.meta.revision}`),
            h('h2', {}, line.meta.name),
            h('p', {}, line.meta.summary))),
        h('ol', { class: 'ag-launch-stations ag-lb-plan' }, steps.map((step, i) => h('li', { style: { '--i': i } },
          h('span', { class: 'ag-launch-num' }, String(i + 1)),
          h('div', { class: 'ag-launch-st' },
            h('div', { class: 'ag-launch-st-top' }, h('span', { class: 'ag-wstep-code' }, step.code), h('strong', {}, step.name)),
            h('small', {}, step.does),
            h('div', { class: 'ag-launch-tags' }, h('span', {}, TYPICAL[step.key === 'product' || step.key === 'line' ? step.key : 'station']))))))),
      h('aside', { class: 'ag-launch-side' },
        h('article', { class: 'ag-card ag-launch-how' },
          h('h2', {}, 'How a line is built'),
          h('ol', {},
            h('li', {}, h('span', {}, icon('package', 14)), h('p', {}, h('strong', {}, 'The product first.'), ' Every station imports it, so it is checked before any station is built: if it fails, the line stops there.')),
            h('li', {}, h('span', {}, icon('hammer', 14)), h('p', {}, h('strong', {}, 'Then each station.'), ' It sees the product but can\'t change it, and is checked on its own. One that fails doesn\'t stop the next.')),
            h('li', {}, h('span', {}, icon('route', 14)), h('p', {}, h('strong', {}, 'Then the line.'), ' Plain code places the stations and lays the belts from the specs, and the whole run must reach the end.')),
            h('li', {}, h('span', {}, icon('scan-eye', 14)), h('p', {}, h('strong', {}, 'Each one looked at.'), ' The visual reviewer judges each station right after its build, and the whole line at the end, above all that nothing passes through anything or floats; the fixer mends what it finds.')))),
        h('article', { class: 'ag-card ag-lb-who' },
          h('div', { class: 'ag-launch-bot' }, botHead('scene')),
          h('div', {}, h('strong', {}, 'Builder'), h('small', {}, 'Claude Code in its sandbox, one step at a time')),
          builder && h('span', { class: `ag-chip ${builder.mock ? 'is-warn' : 'is-quiet'}` }, builder.text),
          h('a', { class: 'ag-link', href: '#/crew' }, 'Change', icon('arrow-right', 14))))));
}

// ---------- during and after ----------

function lineRun(state, actions) {
  const b = state.build;
  const record = b.build;
  const replay = record.runsOn === 'mock';
  const parts = {
    status: h('p', { class: 'ag-work-status' }),
    steps: h('ol', { class: 'ag-wsteps ag-lb-steps' }),
    foot: h('footer', { class: 'ag-wsteps-foot' }),
    main: h('div', { class: 'ag-lb-main' }),
    results: h('div', { class: 'ag-lb-results' }),
    buttons: h('div', { class: 'ag-lb-buttons' }),
  };
  const view = h('section', { class: 'ag-work ag-lb is-building' },
    h('header', { class: 'ag-work-head ag-lb-head' },
      agentOrb('scene', 'is-big'),
      h('div', {},
        h('div', { class: 'ag-spec-meta' },
          h('span', { class: `ag-chip ${replay ? 'is-soon' : 'is-quiet'}` }, icon(replay ? 'flask-conical' : 'bot', 12), replay ? 'Replay of a saved build, $0' : `Built by the crew on ${MODEL_NAME[record.model] ?? record.model}`),
          h('code', {}, `src/station/generated/${record.line}/`)),
        h('h1', {}, b.spec.current.meta.name),
        parts.status),
      parts.buttons),
    // A replay: the saved build was never visually reviewed, said before anything else.
    replay && mockReviewBanner(mockReviewNote({ name: b.spec.current.meta.name, own: [], other: [] })),
    h('div', { class: 'ag-work-grid ag-lb-grid' },
      h('div', { class: 'ag-work-side' }, h('article', { class: 'ag-work-plan ag-wplan' },
        h('header', { class: 'ag-does-head' }, 'The build, one step at a time'),
        parts.steps, parts.foot)),
      parts.main),
    parts.results);
  const update = () => fill(parts, state, actions);
  update();
  state.live = update;
  const timer = setInterval(() => {
    if (!view.isConnected) return clearInterval(timer);
    view.querySelectorAll('[data-since]').forEach((el) => { el.textContent = mmss(Date.now() - Number(el.dataset.since)); });
    return null;
  }, 1000);
  return view;
}

function fill(parts, state, actions) {
  const b = state.build;
  const record = b.build;
  const rows = lineBuildRows(record);
  const now = lineBuildNow(record);
  const running = record.status === 'running';
  const since = (iso) => Date.parse(iso ?? '') || Date.now();

  // (replaceChildren would write a false as text: the parts that aren't there are filtered out)
  parts.status.replaceChildren(...[
    running && h('span', { class: 'ag-live-dot' }),
    h('span', {}, now.text),
    running
      ? h('span', { class: 'ag-clock', 'data-since': String(since(record.startedAt)) }, mmss(Date.now() - since(record.startedAt)))
      : record.finishedAt && h('span', { class: 'ag-clock' }, mmss(Date.parse(record.finishedAt) - since(record.startedAt))),
  ].filter(Boolean));

  const lineStep = rows.at(-1);
  parts.buttons.replaceChildren(...[
    running && h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.sending, onclick: actions.buildStop }, icon('circle-stop', 16), 'Stop the build'),
    !running && h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.busy, onclick: actions.reset }, icon('plus', 16), 'New build'),
    !running && record.status !== 'passed' && h('button', { type: 'button', class: 'ag-btn', disabled: state.busy, title: record.runsOn === 'mock' ? 'Replay the build again' : 'Build the product and every station again, from the start: a new paid run', onclick: () => rebuild(record, actions) }, icon('refresh-ccw', 16), 'Build again'),
    !running && lineStep?.status === 'passed' && h('a', { class: 'ag-btn is-primary', href: `/?scene=${encodeURIComponent(record.station)}` }, icon('box', 16), 'Open the line in the twin'),
  ].filter(Boolean));

  parts.steps.replaceChildren(...rows.map((row, i) => h('li', { class: `is-${row.status === 'running' || row.reviewed?.status === 'running' ? 'writing' : row.status === 'passed' ? 'done' : row.status}`, style: { '--i': i } },
    h('span', { class: 'ag-wstep-mark' }, row.status === 'running' || row.reviewed?.status === 'running' ? h('i', { class: 'ag-wspin' }) : row.status === 'passed' ? icon('check', 14) : row.status === 'failed' ? icon('x', 14) : String(i + 1)),
    h('div', { class: 'ag-wstep-body' },
      h('div', { class: 'ag-wstep-top' },
        h('span', { class: 'ag-wstep-code' }, row.code),
        h('strong', {}, row.name),
        row.took ? h('time', {}, row.took) : row.status === 'running' ? h('time', { class: 'is-live', 'data-since': String(since(row.startedAt)) }, mmss(Date.now() - since(row.startedAt))) : null),
      h('small', {}, row.does),
      row.status === 'running' && h('span', { class: 'ag-wstep-now is-writing' }, icon(row.key === 'line' ? 'route' : 'hammer', 12), row.key === 'line' ? 'Joined by the program; the whole run is checked' : 'The Builder is writing it'),
      row.outcome && h('span', { class: `ag-wstep-now is-${row.status === 'passed' ? 'ok' : row.status === 'failed' ? 'repairing' : 'quiet'}` }, icon(row.status === 'passed' ? 'shield-check' : row.status === 'failed' ? 'triangle-alert' : 'minus', 12), row.outcome),
      // Its visual review, under its build (step 1.6).
      row.reviewed && h('span', { class: `ag-wstep-now ag-lb-reviewed is-${REVIEW_TONE[row.reviewed.status]}` }, icon(REVIEW_ICON[row.reviewed.status], 12), row.reviewed.text),
      // A failed or stopped step can run again on its own (D44): the line check free, a Builder step paid.
      lineRetryable(record, row.key) && retryButton(record, row, state, actions),
      lineReviewable(record, row.key) && reviewAgainButton(record, row, state, actions)))));

  const spent = record.costUsd ?? 0;
  parts.foot.replaceChildren(...[
    h('span', {}, icon('coins', 13), record.runsOn === 'mock' ? 'Replay: $0' : `${money(spent)} so far`),
    h('span', {}, icon('list-checks', 13), `${now.done} of ${now.total} steps done`),
    h('span', {}, icon('cpu', 13), record.runsOn === 'mock' ? 'a saved build (Mock)' : `${MODEL_NAME[record.model] ?? record.model}, one sandbox run per step`),
  ]);

  parts.main.replaceChildren(running && now.active ? (now.reviewing ? reviewingCard(now, record) : activeCard(now, record)) : lineCard(record, rows));
  // The finished steps' own results, newest first; open ones stay open across updates.
  const open = new Set([...parts.results.querySelectorAll('details[open]')].map((el) => el.dataset.key));
  const finished = rows.filter((row) => ['passed', 'failed'].includes(row.status) && row.key !== 'line');
  parts.results.replaceChildren(...(finished.length ? [h('h2', { class: 'ag-lb-results-head' }, icon('layers', 16), 'Each step')] : []), ...finished.map((row) => stepCard(row, open.has(row.key), record)));
}

/** "Try again" on a failed step's row; a paid try (a Builder run) is asked about first. */
function retryButton(record, row, state, actions) {
  const free = !lineRetryPlan(record, row.key).paid.length;
  const onclick = () => {
    const question = lineRetryQuestion(record, row.key);
    if (question && !window.confirm(question)) return;
    actions.stepRetry(row.key);
  };
  return h('button', {
    type: 'button', class: 'ag-btn is-small ag-lb-retry', disabled: state.busy,
    title: free ? 'Write the line again and run the whole line once more on this computer. Free: the product and the stations stay as they are.' : 'Build this step again in the sandbox (a new Builder run, paid), then check the line again',
    onclick,
  }, icon('refresh-ccw', 14), row.key === 'line' ? 'Check the line again' : `Try ${row.code === 'Product' ? 'the product' : row.code} again`);
}

/** "Review again" on a built step whose review wasn't accepted: a new review loop (paid), asked first. */
function reviewAgainButton(record, row, state, actions) {
  const what = row.key === 'line' ? 'the whole line' : row.code;
  const onclick = () => {
    const spent = (row.review?.costUsd ?? 0) + (row.review?.earlierCostUsd ?? 0);
    const ask = `Review ${what} again? Screenshots, the visual reviewer and, if it finds problems, the fixer in the sandbox (${row.key === 'line' ? 'at most 1 fix round' : 'at most 2 fix rounds'}), paid.${spent ? ` Its review so far cost $${spent.toFixed(2)}.` : ''}`
      + (row.key === 'line' ? '' : ' If the fixer changes it, the line is checked again (free).');
    if (!window.confirm(ask)) return;
    actions.stepRetry(row.key, { review: true });
  };
  return h('button', { type: 'button', class: 'ag-btn is-small ag-lb-retry', disabled: state.busy, title: `The review → fix loop on ${what} again, with the crew's reviewer and fixer`, onclick }, icon('scan-eye', 14), `Review ${row.key === 'line' ? 'the line' : row.code} again`);
}

/** "Build again" on a live line builds everything again, a new paid run: asked first. */
function rebuild(record, actions) {
  if (record.runsOn !== 'mock') {
    const spent = record.costUsd ? ` (this build cost $${record.costUsd.toFixed(2)})` : '';
    const ask = `Build the product and all ${record.steps.length - 2} stations again from the start? It is a new paid run of about the same time and cost${spent}.`
      + (record.steps.some((step) => lineRetryable(record, step.key)) ? '\n\nTo build only a failed step again, use "Try again" on its row.' : '');
    if (!window.confirm(ask)) return;
  }
  actions.buildStart();
}

/** The step at work: the Builder in its sandbox (or the program joining the line), live. */
function activeCard(now, record) {
  const step = now.active;
  const events = record.events ?? [];
  if (step.key === 'line') {
    return h('article', { class: 'ag-card ag-building ag-lb-active', 'aria-busy': 'true' },
      h('div', { class: 'ag-building-top' },
        h('div', { class: 'ag-building-bot' }, botHead('scene')),
        h('div', { class: 'ag-building-title' },
          h('span', { class: 'ag-building-sub' }, 'Plain code, no model'),
          h('h2', {}, 'Joining the line'),
          h('p', { class: 'ag-building-now' }, record.lines?.at(-1) ?? 'Writing the line from the specs, then running it in a headless browser…'))),
      h('div', { class: 'ag-building-body' }, h('div', { class: 'ag-building-side' }, blueprint(record.steps.length - 2))));
  }
  const p = buildProgress(events);
  return h('article', { class: 'ag-card ag-building ag-lb-active', 'aria-busy': 'true', 'aria-live': 'polite' },
    h('div', { class: 'ag-building-top' },
      h('div', { class: 'ag-building-bot' }, botHead('scene')),
      h('div', { class: 'ag-building-title' },
        h('span', { class: 'ag-building-sub' }, record.runsOn === 'mock' ? 'Replaying a saved build' : `${MODEL_NAME[record.model] ?? record.model} in the sandbox`, h('span', { class: 'ag-build-sep' }), `step ${now.index + 1} of ${now.total}`),
        h('h2', {}, step.key === 'product' ? `The product: ${step.name}` : `${step.code} · ${step.name}`),
        h('p', { class: 'ag-building-now' }, p.last ? p.last.text : 'Starting the sandbox…'))),
    h('div', { class: 'ag-building-body' },
      h('ol', { class: 'ag-build-steps' }, BUILD_STEPS.map(([, ic, name, line], i) => h('li', { class: i < p.at ? 'is-done' : i === p.at ? 'is-now' : '', style: { '--i': i } },
        h('span', { class: 'ag-reading-mark' }, icon(i < p.at ? 'check' : ic, i < p.at ? 14 : 15)),
        h('div', {}, h('strong', {}, step.key === 'product' && i === 1 ? 'Writing the product' : name), h('small', {}, step.key === 'product' && i === 2 ? 'npm run check:product: every stage made, named and disposed' : line))))),
      h('div', { class: 'ag-building-side' },
        blueprint(Math.min(6, record.steps.length - 2)),
        h('ol', { class: 'ag-build-log', 'aria-label': 'What the Builder did last' }, events.slice(-6).reverse().map((e) => h('li', {}, h('time', {}, e.t != null ? clock(e.t) : ''), h('span', {}, e.text)))))));
}

/** A built step under review: the loop's last line, and the rounds judged so far. */
function reviewingCard(now, record) {
  const step = now.active;
  const review = step.review;
  const name = { sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku' };
  return h('div', { class: 'ag-lb-reviewing' },
    h('article', { class: 'ag-card ag-building ag-lb-active', 'aria-busy': 'true', 'aria-live': 'polite' },
      h('div', { class: 'ag-building-top' },
        h('div', { class: 'ag-building-bot' }, botHead('simulation')),
        h('div', { class: 'ag-building-title' },
          h('span', { class: 'ag-building-sub' }, `${name[review.reviewer] ?? review.reviewer} reviews, ${name[review.fixer] ?? review.fixer} fixes`, h('span', { class: 'ag-build-sep' }), `step ${now.index + 1} of ${now.total}`),
          h('h2', {}, step.key === 'line' ? 'Reviewing the whole line' : `Reviewing ${step.code} · ${step.name}`),
          h('p', { class: 'ag-building-now' }, record.lines?.at(-1) ?? 'Taking the screenshots…'))),
      h('p', { class: 'ag-muted' }, step.key === 'line'
        ? 'Close-ups of every belt hand-over, the layout and the flow at a busy moment, and contact everywhere: nothing passes through anything, nothing floats. At most 1 fix round; the line is checked again after a fix.'
        : 'The station\'s own criteria and contact (nothing passes through anything, nothing floats), at most 2 views a moment. At most 2 fix rounds; a review not accepted doesn\'t stop the line.')),
    ...[...(review.rounds ?? [])].reverse().map((round) => roundCard(round, review)));
}

/** A step's review, in its card: what it came to, and its rounds (folded), the newest first. */
function reviewSection(row) {
  const review = row.review;
  if (!review || !row.reviewed) return null;
  return h('section', { class: 'ag-lb-review' },
    h('h3', {}, icon(REVIEW_ICON[review.status], 14), 'The visual review', h('small', {}, row.reviewed.text), review.costUsd > 0 && h('small', {}, money(review.costUsd + (review.earlierCostUsd ?? 0)))),
    (review.rounds ?? []).length > 0 && h('details', { class: 'ag-station-notes' },
      h('summary', {}, icon('scan-eye', 14), `${review.rounds.length} review round${review.rounds.length === 1 ? '' : 's'}, the newest first: what the reviewer found, with its screenshots, and the fixes`),
      h('div', { class: 'ag-lb-review-rounds' }, [...review.rounds].reverse().map((round) => roundCard(round, review)))),
    review.loop && h('p', { class: 'ag-muted ag-lb-run' }, icon('folder', 12), h('code', {}, review.loop)));
}

/** The line at the end: its run, its belts, its pictures. Before the line step: what is coming. */
function lineCard(record, rows) {
  const step = rows.at(-1);
  const result = step?.result ?? {};
  const report = result.report;
  const ok = step?.status === 'passed';
  if (!report) {
    return h('article', { class: 'ag-card ag-result' },
      h('span', { class: 'ag-result-mark' }, icon(record.status === 'stopped' ? 'circle-stop' : 'triangle-alert', 22)),
      h('div', {}, h('h2', {}, record.status === 'stopped' ? 'The build was stopped' : 'The line wasn\'t joined'), h('p', {}, result.why ?? rows.find((row) => row.status === 'failed')?.outcome ?? 'A step before it didn\'t finish.')));
  }
  const belts = result.data?.belts ?? [];
  const stations = result.data?.stations ?? [];
  const name = (id) => stations.find((station) => station.id === id)?.code ?? id;
  return h('article', { class: `ag-card ag-result-full ag-lb-line${ok ? ' is-ok' : ''}` },
    h('div', { class: 'ag-result' },
      h('span', { class: 'ag-result-mark' }, icon(ok ? 'shield-check' : 'triangle-alert', 22)),
      h('div', {},
        h('h2', {}, ok ? 'The line runs from the first unit to the last' : 'The line check found problems'),
        h('p', {}, `${step.outcome}. ${report.triangles?.toLocaleString() ?? '?'} triangles, ${report.meshes ?? '?'} meshes, ${report.consoleErrors ?? 0} console errors.`),
        result.replayOf && h('p', { class: 'ag-muted' }, `A replay of the saved ${result.replayOf} build: its real line check.`))),
    (report.problems ?? []).length > 0 && h('ul', { class: 'ag-findings' }, report.problems.map((p) => h('li', { class: 'is-error' }, icon('circle-alert', 13), `${p.check}: ${p.message}`))),
    belts.length > 0 && h('div', { class: 'ag-lb-belts' },
      h('h3', {}, icon('waypoints', 14), 'The belts between the stations', h('small', {}, 'the buffers in line.json, for the simulation model')),
      h('table', { class: 'ag-diff' },
        h('thead', {}, h('tr', {}, h('th', {}, 'From'), h('th', {}, 'To'), h('th', {}, 'Length'), h('th', {}, 'Holds'), h('th', {}, 'Travel'))),
        h('tbody', {}, belts.map((belt) => h('tr', {}, h('td', {}, name(belt.from)), h('td', {}, name(belt.to)), h('td', {}, `${belt.length} m`), h('td', {}, `${belt.capacity} unit${belt.capacity === 1 ? '' : 's'}`), h('td', {}, `${belt.travelSeconds} s`)))))),
    (result.shots ?? []).length > 0 && shotStrip(result.shots.map((shot) => ({ src: fileUrl(shot.file), alt: `The line at ${shot.time} s, ${shot.cam} view`, caption: `${shot.time} s · ${shot.cam}` }))),
    reviewSection(step));
}

/** One finished step's own results: the product's check, or a station's criteria, pictures and notes. */
function stepCard(row, open, record) {
  const result = row.result ?? {};
  const report = result.report;
  const c = criteriaOf(report);
  return h('details', { class: `ag-card ag-lb-step is-${row.status}`, open, 'data-key': row.key },
    h('summary', {},
      h('span', { class: 'ag-wstep-code' }, row.code),
      h('strong', {}, row.name),
      h('span', { class: `ag-verdict is-${row.status === 'passed' ? 'pass' : 'fail'}` }, STATUS[row.status]),
      h('small', {}, row.outcome),
      row.took && h('time', {}, row.took),
      record.runsOn !== 'mock' && row.costUsd > 0 && h('small', {}, money(row.costUsd)),
      icon('chevron-down', 16)),
    result.replayOf && h('p', { class: 'ag-muted' }, `A replay of the saved ${result.replayOf} build${result.recordedCostUsd ? `, which cost ${money(result.recordedCostUsd)} live` : ''}.`),
    row.key === 'product' && report && h('div', { class: 'ag-lb-product' },
      h('p', {}, h('strong', {}, 'Stages: '), report.stages.join(' → ')),
      report.problems.length > 0 && h('ul', { class: 'ag-findings' }, report.problems.map((p) => h('li', { class: 'is-error' }, icon('circle-alert', 13), p))),
      result.doc && h('details', { class: 'ag-station-notes' }, h('summary', {}, icon('file-text', 14), 'PRODUCT.md, what the stations read'), h('pre', { class: 'ag-json ag-notes-text' }, result.doc))),
    row.key !== 'product' && (result.shots ?? []).length > 0 && shotStrip(result.shots.map((shot) => ({ src: fileUrl(shot.file), alt: `${row.code} at ${shot.time} s, ${shot.cam} view`, caption: `${shot.time} s · ${shot.cam}${shot.criterion ? ` · ${shot.criterion}` : ''}` })), { small: true }),
    row.key !== 'product' && report && h('details', { class: 'ag-station-notes' },
      h('summary', {}, icon('list-checks', 14), `Acceptance criteria: ${c.passed} of ${c.code.length} code criteria pass, ${c.reviewer.length} for a visual review`),
      h('table', { class: 'ag-diff ag-criteria' }, h('tbody', {}, [...c.code, ...c.reviewer].map((x) => h('tr', { class: `is-${x.result}` },
        h('td', {}, h('span', { class: `ag-verdict is-${x.result}` }, x.result)),
        h('td', {}, h('code', {}, x.id), h('div', {}, x.text), x.detail && h('small', { class: 'ag-muted' }, x.detail))))))),
    result.notes && h('details', { class: 'ag-station-notes' }, h('summary', {}, icon('file-text', 14), 'The Builder’s notes (NOTES.md)'), h('pre', { class: 'ag-json ag-notes-text' }, result.notes)),
    row.run && h('p', { class: 'ag-muted ag-lb-run' }, icon('folder', 12), h('code', {}, row.run)),
    reviewSection(row));
}
