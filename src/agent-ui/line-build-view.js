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
// The simulation (simulation crew, batch 5): once the line passes, the build models it (record.sim:
// params.json, the 3D line's own run, the Sim modeller → Sim validator → Sim fixer loop). It has its
// own row under the steps, its live card while it runs, and its card under the line's: the rounds,
// what the validator found, one shift's output, SimPy against the 3D line, the model and its notes.
// "Model again" runs it once more.
// While it runs, updates change the page in place (state.live): the bot's animation never restarts.
import { fileUrl, money } from './api.js';
import { botHead, mockReviewBanner } from './crew-view.js';
import { agentOrb } from './reading.js';
import { h, icon } from './dom.js';
import { shotStrip } from './gallery.js';
import { BUILD_STEPS, buildProgress, clock, criteriaOf, lineBuildNow, lineBuildRows, lineRetryable, lineRetryPlan, lineRetryQuestion, lineReviewable, lineSimAgain, mockReviewNote, sandboxProblem, simOutcome } from './model.js';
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
const SIM_ICON = { waiting: 'chart-network', running: 'chart-network', accepted: 'shield-check', needsAttention: 'triangle-alert', failed: 'circle-alert', stopped: 'circle-stop', skipped: 'minus' };
const SIM_TONE = { waiting: 'quiet', running: 'writing', accepted: 'ok', needsAttention: 'repairing', failed: 'repairing', stopped: 'quiet', skipped: 'quiet' };
/** The simulation's phases, in order, as its live card lists them. */
const SIM_PHASES = [
  ['params', 'file-text', 'params.json', 'Plain code: every number of the model, from line.json and the approved specs'],
  ['recording', 'box', 'The 3D line\'s own run', 'The line runs once headless and records what it did, for the comparison'],
  ['modelling', 'chart-network', 'The Sim modeller', 'Writes model.py on the twinsim library'],
  ['validating', 'shield-check', 'The Sim validator', 'Plain code: the lint, five runs (one a whole shift), every log checked, SimPy against 3D'],
  ['fixing', 'bandage', 'The Sim fixer', 'Corrects model.py from the problems, at most 2 rounds'],
];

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
  const sim = roleChip(state.crew, 'simModeller');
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
        h('ol', { class: 'ag-launch-stations ag-lb-plan' }, [...steps.map((step, i) => h('li', { style: { '--i': i } },
          h('span', { class: 'ag-launch-num' }, String(i + 1)),
          h('div', { class: 'ag-launch-st' },
            h('div', { class: 'ag-launch-st-top' }, h('span', { class: 'ag-wstep-code' }, step.code), h('strong', {}, step.name)),
            h('small', {}, step.does),
            h('div', { class: 'ag-launch-tags' }, h('span', {}, TYPICAL[step.key === 'product' || step.key === 'line' ? step.key : 'station']))))),
        h('li', { class: 'ag-lb-plan-sim', style: { '--i': steps.length } },
          h('span', { class: 'ag-launch-num' }, icon('chart-network', 13)),
          h('div', { class: 'ag-launch-st' },
            h('div', { class: 'ag-launch-st-top' }, h('span', { class: 'ag-wstep-code' }, 'Sim'), h('strong', {}, 'The line\'s SimPy model')),
            h('small', {}, 'The simulation crew writes the twin\'s engine and proves it matches the specs and the 3D line'),
            h('div', { class: 'ag-launch-tags' }, h('span', {}, sim?.mock ? 'under a minute on Mock' : 'a few minutes, after the line'))))])),
      h('aside', { class: 'ag-launch-side' },
        h('article', { class: 'ag-card ag-launch-how' },
          h('h2', {}, 'How a line is built'),
          h('ol', {},
            h('li', {}, h('span', {}, icon('package', 14)), h('p', {}, h('strong', {}, 'The product first.'), ' Every station imports it, so it is checked before any station is built: if it fails, the line stops there.')),
            h('li', {}, h('span', {}, icon('hammer', 14)), h('p', {}, h('strong', {}, 'Then each station.'), ' It sees the product but can\'t change it, and is checked on its own. One that fails doesn\'t stop the next.')),
            h('li', {}, h('span', {}, icon('route', 14)), h('p', {}, h('strong', {}, 'Then the line.'), ' Plain code places the stations and lays the belts from the specs, and the whole run must reach the end.')),
            h('li', {}, h('span', {}, icon('scan-eye', 14)), h('p', {}, h('strong', {}, 'Each one looked at.'), ' The visual reviewer judges each station right after its build, and the whole line at the end, above all that nothing passes through anything or floats; the fixer mends what it finds.')),
            h('li', {}, h('span', {}, icon('chart-network', 14)), h('p', {}, h('strong', {}, 'Then the simulation.'), ' The Sim modeller writes the line\'s SimPy model; plain code runs it five times, one of them a whole shift with its break, and checks every event against the specs and the 3D line\'s own run; the Sim fixer mends what it finds, at most twice.')))),
        h('article', { class: 'ag-card ag-lb-who' },
          h('div', { class: 'ag-launch-bot' }, botHead('scene')),
          h('div', {}, h('strong', {}, 'Builder'), h('small', {}, 'Claude Code in its sandbox, one step at a time')),
          builder && h('span', { class: `ag-chip ${builder.mock ? 'is-warn' : 'is-quiet'}` }, builder.text),
          h('a', { class: 'ag-link', href: '#/crew' }, 'Change', icon('arrow-right', 14))),
        sim && h('article', { class: 'ag-card ag-lb-who' },
          h('div', { class: 'ag-launch-bot' }, botHead('simulation')),
          h('div', {}, h('strong', {}, 'Simulation crew'), h('small', {}, sim.mock ? 'Mock: a saved, team-made model of the toy car line, checked for real' : 'Sim modeller and Sim fixer in the sandbox; the model runs with no network')),
          h('span', { class: `ag-chip ${sim.mock ? 'is-warn' : 'is-quiet'}` }, sim.text),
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
    !running && lineSimAgain(record) && h('button', { type: 'button', class: 'ag-btn', disabled: state.busy, title: 'The simulation crew writes and checks the line\'s SimPy model again', onclick: () => simAgain(record, actions) }, icon('chart-network', 16), 'Model again'),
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
      lineReviewable(record, row.key) && reviewAgainButton(record, row, state, actions)))),
  ...[simRow(record, rows.length)].filter(Boolean));

  const spent = record.costUsd ?? 0;
  parts.foot.replaceChildren(...[
    h('span', {}, icon('coins', 13), record.runsOn === 'mock' ? 'Replay: $0' : `${money(spent)} so far`),
    h('span', {}, icon('list-checks', 13), `${now.done} of ${now.total} steps done`),
    h('span', {}, icon('cpu', 13), record.runsOn === 'mock' ? 'a saved build (Mock)' : `${MODEL_NAME[record.model] ?? record.model}, one sandbox run per step`),
  ]);

  parts.main.replaceChildren(...(now.simulating ? [simActiveCard(record)]
    : running && now.active ? [now.reviewing ? reviewingCard(now, record) : activeCard(now, record)]
      : [lineCard(record, rows), simCard(record)]).filter(Boolean));
  // The finished steps' own results, newest first; open ones stay open across updates.
  const open = new Set([...parts.results.querySelectorAll('details[open]')].map((el) => el.dataset.key));
  const finished = rows.filter((row) => ['passed', 'failed'].includes(row.status) && row.key !== 'line');
  parts.results.replaceChildren(...(finished.length ? [h('h2', { class: 'ag-lb-results-head' }, icon('layers', 16), 'Each step')] : []), ...finished.map((row) => stepCard(row, open.has(row.key), record)));
}

/** The simulation's row under the steps: waiting, at work, or what it came to. */
function simRow(record, i) {
  const sim = record.sim;
  const outcome = simOutcome(sim);
  if (!outcome) return null;
  const at = sim.status === 'running';
  const since = Date.parse(sim.startedAt ?? '') || Date.now();
  const took = sim.startedAt && sim.finishedAt ? mmss(Date.parse(sim.finishedAt) - since) : null;
  const done = sim.status === 'accepted';
  return h('li', { class: `ag-lb-simrow is-${at ? 'writing' : done ? 'done' : sim.status === 'needsAttention' || sim.status === 'failed' ? 'failed' : sim.status === 'waiting' ? 'waiting' : sim.status}`, style: { '--i': i } },
    h('span', { class: 'ag-wstep-mark' }, at ? h('i', { class: 'ag-wspin' }) : done ? icon('check', 14) : icon('chart-network', 13)),
    h('div', { class: 'ag-wstep-body' },
      h('div', { class: 'ag-wstep-top' },
        h('span', { class: 'ag-wstep-code' }, 'Sim'),
        h('strong', {}, 'The line\'s SimPy model'),
        took ? h('time', {}, took) : at ? h('time', { class: 'is-live', 'data-since': String(since) }, mmss(Date.now() - since)) : null),
      h('small', {}, 'The simulation crew: Sim modeller → Sim validator → Sim fixer'),
      sim.status !== 'waiting' && h('span', { class: `ag-wstep-now is-${SIM_TONE[sim.status]}` }, icon(SIM_ICON[sim.status], 12), outcome.text)));
}

/** The simulation at work: its phases, the rounds so far, the last line of the 3D run. */
function simActiveCard(record) {
  const sim = record.sim;
  const at = SIM_PHASES.findIndex(([phase]) => phase === sim.phase);
  const name = { sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku' };
  return h('div', { class: 'ag-lb-reviewing' },
    h('article', { class: 'ag-card ag-building ag-lb-active ag-lb-simlive', 'aria-busy': 'true', 'aria-live': 'polite' },
      h('div', { class: 'ag-building-top' },
        h('div', { class: 'ag-building-bot' }, botHead('simulation')),
        h('div', { class: 'ag-building-title' },
          h('span', { class: 'ag-building-sub' }, sim.runsOn === 'mock' ? `Replaying the saved set ${sim.mock ?? ''} (team-made); every check is real` : `${name[sim.modeller] ?? sim.modeller} models, ${name[sim.fixer] ?? sim.fixer} fixes`),
          h('h2', {}, 'Modelling the line in SimPy'),
          h('p', { class: 'ag-building-now' }, simOutcome(sim).text))),
      h('div', { class: 'ag-building-body' },
        h('ol', { class: 'ag-build-steps' }, SIM_PHASES.map(([phase, ic, title, line], i) => {
          const fixing = phase === 'fixing';
          const state = fixing ? (sim.phase === 'fixing' ? 'is-now' : sim.rounds.length > 1 ? 'is-done' : '')
            : i < at || (phase === 'validating' && sim.phase === 'fixing') ? 'is-done' : i === at ? 'is-now' : '';
          return h('li', { class: state, style: { '--i': i } },
            h('span', { class: 'ag-reading-mark' }, icon(state === 'is-done' ? 'check' : ic, state === 'is-done' ? 14 : 15)),
            h('div', {}, h('strong', {}, title), h('small', {}, line)));
        })))),
    ...[...(sim.rounds ?? [])].reverse().map((round) => simRoundCard(round)));
}

/** One round of the loop: who wrote the model, what the validator found, the notes. */
function simRoundCard(round, open = true) {
  const who = round.role === 'simModeller' ? 'The Sim modeller wrote model.py' : `The Sim fixer corrected it (fix round ${round.n})`;
  return h('details', { class: `ag-card ag-lb-step ag-lb-simround is-${round.ok ? 'passed' : 'failed'}`, open },
    h('summary', {},
      h('span', { class: 'ag-wstep-code' }, `Round ${round.n}`),
      h('strong', {}, who),
      h('span', { class: `ag-verdict is-${round.ok ? 'pass' : 'fail'}` }, round.ok ? 'Accepted' : `${round.problems.length} problem${round.problems.length === 1 ? '' : 's'}`),
      round.costUsd > 0 && h('small', {}, money(round.costUsd)),
      icon('chevron-down', 16)),
    round.problems.length > 0 && h('ul', { class: 'ag-findings' }, round.problems.map((p) => h('li', { class: 'is-error' }, icon('circle-alert', 13), h('span', {}, h('code', {}, p.check), ` ${p.where === p.check ? '' : `${p.where}: `}${p.message}`)))),
    round.notes.length > 0 && h('ul', { class: 'ag-lb-simnotes' }, round.notes.map((note) => h('li', {}, note))));
}

/** "Model again": the simulation once more; on a model it is a paid run, asked first. */
function simAgain(record, actions) {
  const sim = record.sim ?? {};
  if (sim.runsOn !== 'mock') {
    const spent = (sim.costUsd ?? 0) + (sim.earlierCostUsd ?? 0);
    const ask = `Model the line again? The Sim modeller writes a new model.py and the Sim fixer corrects it if the Sim validator finds problems (at most 2 rounds), paid.${spent ? ` The simulation so far cost $${spent.toFixed(2)}.` : ''}`;
    if (!window.confirm(ask)) return;
  }
  actions.simAgain();
}

/** The simulation's card under the line's: what it came to, one shift's output, SimPy against 3D, the model. */
function simCard(record) {
  const sim = record.sim;
  const outcome = simOutcome(sim);
  if (!outcome || sim.status === 'waiting') return null;
  const ok = sim.status === 'accepted';
  const runs = sim.validation?.runs ?? {};
  const nominal = runs.nominal;
  const shift = outcome.shift;
  const target = shift?.target;
  const code = (id) => sim.params?.stations?.find((st) => st.id === id)?.code ?? id ?? 'none';
  const secs = (value) => `${Math.round(value * 10) / 10} s`;
  const facts = [
    shift && ['One shift (seed 7)', `${shift.out.toLocaleString()} good units out in ${shift.hours} h, ${shift.rejected} rejected${target ? `: ${shift.out >= target ? 'meets' : 'below'} the target of ${target.toLocaleString()} (assumed)` : ''}`],
    nominal && ['Nominal run, SimPy', `${nominal.exited} out in ${secs(nominal.makespan)}${sim.twin?.recorded ? `; the 3D line took ${secs(sim.twin.makespan)}` : ''}`],
    runs['seed A'] && ['A run with variation', `${runs['seed A'].exited} out, ${runs['seed A'].rejected} rejected in ${secs(runs['seed A'].makespan)}; bottleneck ${code(runs['seed A'].bottleneck)}`],
    sim.params && ['The stations\' ideal cycles', sim.params.stations.map((st) => `${st.code} ${st.idealCycle} s`).join(' · ')],
  ].filter(Boolean);
  const mock = sim.runsOn === 'mock';
  return h('article', { class: `ag-card ag-result-full ag-lb-sim${ok ? ' is-ok' : ''}` },
    h('div', { class: 'ag-result' },
      h('span', { class: 'ag-result-mark' }, icon(SIM_ICON[sim.status], 22)),
      h('div', {},
        h('h2', {}, ok ? 'The line has a SimPy model that matches it' : sim.status === 'needsAttention' ? 'The SimPy model needs attention' : 'The line wasn\'t modelled'),
        h('p', {}, outcome.text, outcome.rounds ? `. ${outcome.rounds} round${outcome.rounds === 1 ? '' : 's'}${sim.costUsd > 0 ? `, ${money(sim.costUsd)}` : ''}.` : '.'),
        mock && h('p', { class: 'ag-muted' }, `Mock: the saved set "${sim.mock}" gives team-made answers (not a recorded Claude run); the Sim validator, the runs and the comparison with the 3D line are real.`))),
    facts.length > 0 && h('dl', { class: 'ag-facts ag-lb-simfacts' }, facts.flatMap(([term, value]) => [h('dt', {}, term), h('dd', {}, value)])),
    sim.status === 'needsAttention' && outcome.problems.length > 0 && h('ul', { class: 'ag-findings' }, outcome.problems.map((p) => h('li', { class: 'is-error' }, icon('circle-alert', 13), `${p.check} · ${p.where}: ${p.message}`))),
    h('div', { class: 'ag-lb-simmore' },
      outcome.conformance && h('details', { class: 'ag-station-notes' },
        h('summary', {}, icon('git-compare-arrows', 14), `SimPy against the 3D line: ${outcome.conformance.filter((row) => row.ok).length} of ${outcome.conformance.length} within 2 % or 0.6 s`),
        h('table', { class: 'ag-diff' },
          h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Measure'), h('th', {}, 'SimPy'), h('th', {}, '3D'))),
          h('tbody', {}, outcome.conformance.map((row) => h('tr', { class: row.ok ? '' : 'is-fail' }, h('td', {}, h('span', { class: `ag-verdict is-${row.ok ? 'pass' : 'fail'}` }, row.ok ? 'ok' : 'off')), h('td', {}, row.measure), h('td', {}, String(row.simpy)), h('td', {}, String(row.twin))))))),
      outcome.warnings.length > 0 && h('details', { class: 'ag-station-notes' },
        h('summary', {}, icon('info', 14), `${outcome.warnings.length} warning${outcome.warnings.length === 1 ? '' : 's'} from the Sim validator`),
        h('ul', { class: 'ag-findings' }, outcome.warnings.map((p) => h('li', {}, icon('info', 13), `${p.check} · ${p.where}: ${p.message}`)))),
      (sim.rounds ?? []).length > 0 && h('details', { class: 'ag-station-notes' },
        h('summary', {}, icon('list-checks', 14), `The ${sim.rounds.length} round${sim.rounds.length === 1 ? '' : 's'}: what the validator found and what the crew noted`),
        h('div', { class: 'ag-lb-review-rounds' }, sim.rounds.map((round) => simRoundCard(round, false)))),
      sim.model && h('details', { class: 'ag-station-notes' },
        h('summary', {}, icon('code-xml', 14), 'model.py, the model the validator accepted last'),
        h('pre', { class: 'ag-json ag-notes-text' }, sim.model)),
      (sim.folder || sim.saved) && h('p', { class: 'ag-muted ag-lb-run' }, icon('folder', 12), h('code', {}, sim.saved ?? sim.folder), sim.saved ? ' (npm run sim finds it here)' : mock ? ' (Mock writes nothing beside the line)' : '')));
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
