// Steps 2 to 4 of the wizard, on one station build of the agent server (agent/builds/<id>/).
// Brief: describe the station and answer the Clarifier's questions (each with a one-click default).
// Documents: the Spec writer's spec as cards, changed through chat as a before / after, approved
// there. Build: the Builder in its sandbox, the automatic checks, then the visual review loop.
// Simulation (a line whose SimPy model was accepted): KPIs over many shifts, what-ifs, the Analyst.
// The page moves to the next step by itself when one is done. Long steps run on the server; the
// page follows them through its events (and asks again every few seconds while one runs).
import { api, ApiUnavailable, follow } from './api.js';
import { h, icon, notice, prose, toast } from './dom.js';
import { renderSpec } from './spec-cards.js';
import { writingView } from './spec-writing.js';
import { renderLineDocs } from './line-docs.js';
import { thread } from './thread.js';
import { buildLaunch, renderRun } from './run-view.js';
import { renderLineBuild } from './line-build-view.js';
import { renderSim } from './sim-view.js';
import { agentOrb, readingView, thinkingCard } from './reading.js';
import { autopilotHeld, autopilotNext, autopilotOn, setApprovalsMode, setAutopilotHeld } from './autopilot.js';
import { SOURCES, answersMessage, clarifierThread, lastTurn, preparingNote, questionLimit, questionsOf, reachOf, replyIntro, briefSections, topicCells, topicCounts } from './model.js';

const BUILD_KEY = 'twingen.agent.build';
const CONFIRM = 'Yes, that is right. Go ahead.';

const EXAMPLES = [
  'A six-axis arm places a ball bearing on an upright shaft and a hydraulic press pushes it 40 mm down, one shaft every 20 seconds.',
  'A carton labelling station: cartons come in on a belt, a label is applied on the side and checked by a camera, one every 12 seconds.',
  'A gantry picks screws from a feeder and screws a printer frame together on a pallet.',
];

let leave = () => {};
/** Stops following the build when the page moves to another step. */
export function leaveNew() {
  leave();
  leave = () => {};
}

export async function renderNew(root, { refreshSpend, step = 'brief', setReach = () => {}, goTo = () => {}, setTwin = () => {} }) {
  const state = { build: null, crew: null, health: null, answers: {}, sending: false, changing: false, autoWrite: null, autoDone: new Set(), autoStatus: null };
  let alive = true;
  let stopEvents = () => {};
  let poll = 0;
  // The footer's Stop and Resume (controls.js) hold or free autopilot: show it at once.
  const onControl = () => paint();
  window.addEventListener('twingen:control', onControl);
  leave = () => {
    alive = false;
    window.removeEventListener('twingen:control', onControl);
    document.body.classList.remove('ag-is-working');
    stopEvents();
    clearTimeout(poll);
  };

  const saved = localStorage.getItem(BUILD_KEY);
  root.append(h('div', { class: 'ag-skel ag-skel-title' }));
  try {
    const [build, crew] = await Promise.all([
      saved ? api(`/builds/${encodeURIComponent(saved)}`).catch((error) => {
        if (error instanceof ApiUnavailable) throw error;
        localStorage.removeItem(BUILD_KEY);
        return null;
      }) : null,
      api('/crew'),
    ]);
    state.build = build;
    state.crew = crew;
  } catch (error) {
    return root.replaceChildren(unavailable(error));
  }
  if (!alive) return;

  // ---- talking to the server ----

  function watch() {
    stopEvents();
    if (!state.build) return;
    stopEvents = follow(state.build.id, {
      onBuild: (next) => { if (next) take(next); },
      onEvent: (message) => {
        const record = state.build?.[message.stage];
        if (!record) return;
        record.events = [...(record.events ?? []), message.event].slice(-240);
        state.live?.();
      },
      onProgress: (message) => { state.progress = message.text; state.live?.(); },
    });
  }

  /** What changes the screen (anything else, such as a new builder event, updates in place). */
  const shape = (b) => JSON.stringify(b && [b.stage, b.busy?.label, Boolean(b.busy?.preparing), b.error, b.title, b.clarifier.log.length, b.clarifier.done,
    b.spec?.current?.meta?.revision, b.spec?.current?.meta?.status, Boolean(b.spec?.proposal), b.spec?.thread?.length, b.spec?.history?.length,
    b.build?.status, b.build?.station, b.review?.status, b.review?.rounds?.length, b.review?.rounds?.map((r) => Boolean(r.fix)).join(),
    simShape(b.simulation)]);
  /** The Simulation step's part of shape(): its record changes only when something finished or started. */
  const simShape = (s) => s && [s.ready, s.rev, s.overview?.status, s.overview?.at, s.whatIfs.map((w) => `${w.id}:${w.status}`).join(), s.analyst?.status, s.analyst?.thread?.length, s.analyst?.runsOn, JSON.stringify(s.settings), (s.saved ?? []).map((x) => x.id).join()];

  function take(next) {
    if (!alive) return;
    const before = shape(state.build);
    const wasError = state.build?.error;
    state.build = next;
    if (next.error && next.error !== wasError) toast(next.error, 'error');
    if (shape(next) !== before) {
      if (!next.busy) refreshSpend();
      paint();
    } else state.live?.();
    schedulePoll();
  }

  // A safety net under the events: while something runs, ask for the build every few seconds.
  function schedulePoll() {
    clearTimeout(poll);
    const b = state.build;
    if (!alive || !b || !(b.busy || b.build?.status === 'running' || b.review?.status === 'running')) return;
    poll = setTimeout(async () => {
      try { take(await api(`/builds/${b.id}`)); } catch { schedulePoll(); }
    }, 4000);
  }

  async function post(action, body = {}) {
    if (!state.build) return null;
    state.sending = true;
    paint();
    try {
      take(await api(`/builds/${state.build.id}/${action}`, { method: 'POST', body }));
      return true;
    } catch (error) {
      if (error instanceof ApiUnavailable) root.replaceChildren(unavailable(error));
      else toast(error.message, 'error');
      return null;
    } finally {
      state.sending = false;
      if (alive) paint();
    }
  }

  const actions = {
    start: async (message) => {
      state.pending = message;
      state.sending = true;
      paint();
      try {
        state.build = await api('/builds', { method: 'POST', body: { title: 'New station' } });
        localStorage.setItem(BUILD_KEY, state.build.id);
        watch();
        await post('clarifier/send', { text: message });
      } catch (error) {
        if (error instanceof ApiUnavailable) return root.replaceChildren(unavailable(error));
        toast(error.message, 'error');
      } finally {
        state.pending = null;
        state.sending = false;
        if (alive) paint();
      }
      return null;
    },
    say: (text) => { state.answers = {}; return post('clarifier/send', { text }); },
    confirm: () => post('clarifier/send', { text: CONFIRM }),
    /** One card's answer, kept until every open question has one; then they go as one message. */
    answer: (id, value) => {
      state.answers = { ...state.answers, [id]: value };
      const open = questionsOf(state.build.clarifier).filter((q) => !q.answered);
      if (open.every((q) => state.answers[q.id])) return actions.sendAnswers(open);
      return paint();
    },
    unanswer: (id) => {
      const { [id]: _, ...rest } = state.answers;
      state.answers = rest;
      paint();
    },
    sendAnswers: (questions) => {
      const text = answersMessage(questions, state.answers);
      if (!text) return toast('Answer a question first, or take its default', 'error');
      return actions.say(text);
    },
    takeDefaults: (open) => {
      state.answers = { ...Object.fromEntries(open.map((q) => [q.id, { byDefault: true }])), ...state.answers };
      return actions.sendAnswers(open);
    },
    specWrite: () => post('spec/write'),
    specChange: (request) => post('spec/change', { request }),
    specAccept: () => post('spec/accept'),
    specReject: () => post('spec/reject'),
    specRevert: (revision) => post('spec/revert', { revision }),
    specApprove: () => post('spec/approve'),
    buildStart: () => post('build/start'),
    buildStop: () => post('build/stop'),
    stepRetry: (step, { review = false } = {}) => post('build/retry', { step, review }),
    simAgain: () => post('build/sim-again'),
    simExperiment: () => post('sim/experiment'),
    simWhatIf: (body) => post('sim/what-if', body),
    simSettings: (body) => post('sim/settings', body),
    simAsk: (text) => { state.simAsk = ''; return post('sim/analyst/message', { text }); },
    simRun: () => post('sim/analyst/run'),
    simRestart: () => post('sim/analyst/restart'),
    simSave: (body) => post('sim/save', body),
    simForget: (id) => post('sim/forget', { id }),
    /** "Try a what-if here" from the theatre's station panel: the form, on that station. */
    simTryStation: (index) => {
      const options = state.build?.simulation?.whatIfOptions ?? [];
      const station = options.find((o) => o.index === index) ?? options[0];
      if (!station) return;
      state.simWhatIf = { station: station.index, field: station.fields[0].key, value: '' };
      paint();
      const form = document.getElementById('ag-sim-whatif');
      form?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      form?.classList.add('is-flash');
      setTimeout(() => form?.querySelector('input')?.focus({ preventScroll: true }), 400);
    },
    reviewStart: () => post('review/start'),
    reviewStop: () => post('review/stop'),
    repaint: () => paint(),
    reset: () => {
      localStorage.removeItem(BUILD_KEY);
      stopEvents();
      Object.assign(state, { build: null, answers: {}, changing: false, autoWrite: null });
      reached = 2;
      setReach(2);
      setTwin(null);
      if (step !== 'brief') return goTo('brief');
      return paint();
    },
  };

  const STEP_OF = { 2: 'brief', 3: 'documents', 4: 'build', 5: 'simulation' };
  let reached = reachOf(state.build);
  setReach(reached);

  function paint() {
    if (!alive) return;
    const b = state.build;
    state.busy = Boolean(state.sending || b?.busy);
    // The top bar's emblem and its chip show that a crew is at work.
    document.body.classList.toggle('ag-is-working', Boolean(state.busy || b?.build?.status === 'running' || b?.review?.status === 'running'));
    // When the agent started on what you sent, for the clock in the working views.
    const started = Date.parse(b?.busy?.startedAt ?? '');
    if (state.busy) state.busySince = Number.isFinite(started) ? started : state.busySince ?? Date.now();
    else state.busySince = null;
    state.live = null;
    // A step just finished: open the next one and go there.
    const now = reachOf(b);
    // The notch carries the digital twin's name once the line's model is accepted.
    setTwin(now >= 5 ? b?.title || 'Production line' : null);
    if (now !== reached) {
      // The digital twin opens without taking you there: the Build step shows the model first, and
      // the Build pill flies into the notch (main.js).
      const moved = now > reached && now < 5 && STEP_OF[reached] === step;
      reached = now;
      setReach(now);
      if (moved) return goTo(STEP_OF[now]);
    }
    // The brief is confirmed: the Spec writer starts by itself (once; after a failure you retry).
    if (b?.clarifier.done && !b.spec && !b.busy && !b.error && state.autoWrite !== b.id && !state.sending) {
      state.autoWrite = b.id;
      queueMicrotask(() => actions.specWrite());
    }
    runAutopilot(b);
    let view;
    if (step === 'brief') {
      view = !b || !b.clarifier.log.length
        ? (state.busy && (state.pending || b) ? readingView(state.pending ?? b?.clarifier?.log?.[0]?.user ?? '', { since: state.busySince, who: clarifierWho(b, state.crew), ...preparingNote(b) }) : composerView(state, actions))
        : b.clarifier.done ? briefDoneView(state, actions) : clarifyView(state, actions);
    } else if (step === 'documents') {
      if (!b?.clarifier.done) view = stepEmpty('scroll-text', 'No documents yet', 'The Spec writer writes them once the brief is confirmed.', 'brief', 'Back to the brief');
      else if (!b.spec?.current) {
        view = b.error && !b.busy
          ? notice({ iconName: 'circle-alert', title: 'The Spec writer stopped', body: b.error, action: h('button', { type: 'button', class: 'ag-btn is-primary is-small ag-notice-action', disabled: state.busy, onclick: () => actions.specWrite() }, icon('refresh-ccw', 14), 'Try again') })
          : writingView(state, actions);
      } else view = b.spec.kind === 'line' ? renderLineDocs(state, actions) : renderSpec(state, actions);
    } else if (step === 'simulation') {
      view = renderSim(state, actions);
    } else if (b?.spec?.kind === 'line' && b.spec.current?.meta?.status === 'approved') {
      // A line: the product, each station, then the line the program joins (step 1.4).
      view = renderLineBuild(state, actions);
      if (!state.health) api('/health').then((r) => { state.health = r; paint(); }).catch(() => { state.health = {}; });
    } else if (b?.spec?.current?.meta?.status === 'approved') {
      view = b.build ? renderRun(state, actions) : buildLaunch(state, actions);
      if (!state.health) api('/health').then((r) => { state.health = r; paint(); }).catch(() => { state.health = {}; });
    } else {
      view = stepEmpty('hammer', 'Nothing to build yet', 'Approve the documents first: nothing is built before you do.', 'documents', 'Go to the documents');
    }
    const active = document.activeElement;
    const keep = active && root.contains(active) && active.matches('textarea, input') ? { name: active.getAttribute('aria-label'), at: active.selectionStart } : null;
    root.replaceChildren(...(autopilotOn() ? [autopilotBar(state, b, step, actions)] : []), view);
    // Typing goes on where it was after a repaint.
    const again = keep && [...root.querySelectorAll('textarea, input')].find((el) => el.getAttribute('aria-label') === keep.name);
    if (again) {
      again.focus({ preventScroll: true });
      if (keep.at != null) again.setSelectionRange?.(keep.at, keep.at);
    } else view.querySelector('[data-autofocus]')?.focus({ preventScroll: true });
  }

  /** Autopilot (autopilot.js): take the next step once, through the same actions as the buttons. */
  function runAutopilot(b) {
    state.autoStatus = null;
    if (!autopilotOn() || !b || state.sending) return;
    if (autopilotHeld()) {
      state.autoStatus = { pause: 'You stopped the crew. Nothing new starts until you resume.', held: true };
      return;
    }
    if (b.error && !b.busy) {
      state.autoStatus = { pause: b.error, retry: true };
      return;
    }
    const next = autopilotNext(b);
    if (!next) return;
    if (next.pause) {
      state.autoStatus = { pause: next.pause };
      return;
    }
    state.autoStatus = { label: next.label };
    if (state.autoDone.has(next.key)) return;
    state.autoDone.add(next.key);
    queueMicrotask(() => actions[next.action](next.arg));
  }
  actions.takeOver = () => {
    setApprovalsMode('manual');
    toast('Autopilot off: you approve each step');
    paint();
  };
  actions.autoResume = () => {
    setAutopilotHeld(false);
    state.autoDone.clear();
    window.dispatchEvent(new Event('twingen:control'));
  };
  actions.autoRetry = () => {
    state.autoDone.clear();
    paint();
  };

  watch();
  schedulePoll();
  paint();
}

/** The autopilot's strip over every step: what it is doing, or why it waits for you. */
function autopilotBar(state, b, step, actions) {
  const s = state.autoStatus;
  const working = state.busy || b?.build?.status === 'running' || b?.review?.status === 'running';
  const idle = !b || !b.clarifier?.log?.length
    ? 'Describe the station: the crew does the rest, from the questions to the visual review.'
    : b.review?.status && b.review.status !== 'running' ? 'Done: the station is built and reviewed.'
      : working ? 'The crew is working. Autopilot takes the next step when it finishes.' : 'Nothing to do right now.';
  return h('div', { class: `ag-autobar${s?.pause ? ' is-paused' : working || s?.label ? ' is-on' : ''}`, role: 'status' },
    h('span', { class: 'ag-autobar-mark' }, icon(s?.held ? 'pause' : s?.pause ? 'circle-alert' : 'zap', 15)),
    h('p', {}, h('strong', {}, s?.held ? 'Autopilot is paused. ' : s?.pause ? 'Autopilot is waiting for you. ' : 'Autopilot. '), s?.pause ?? s?.label ?? idle),
    h('div', { class: 'ag-autobar-actions' },
      s?.held && h('button', { type: 'button', class: 'ag-btn is-small', onclick: actions.autoResume }, icon('play', 14), 'Resume'),
      s?.pause && s.retry && h('button', { type: 'button', class: 'ag-btn is-small', onclick: actions.autoRetry }, icon('rotate-ccw', 14), 'Try again'),
      s?.pause && step !== 'brief' && /saved run/.test(s.pause) && h('a', { class: 'ag-btn is-small', href: '#/crew' }, 'Meet the crew'),
      h('button', { type: 'button', class: 'ag-btn is-small is-ghost', onclick: actions.takeOver, title: 'Switch to approving each step yourself' }, icon('user', 14), 'Take over')));
}

/** Who reads the description: the build's Clarifier once it exists, else the crew's choice. */
function clarifierWho(b, crew) {
  const choice = b?.clarifier?.runsOn ? b.clarifier : crew?.crew?.roles?.clarifier;
  if (!choice) return null;
  const sets = crew?.mockSets?.clarifier ?? [];
  const set = sets.find((x) => x.id === choice.mock) ?? sets[0];
  return {
    runsOn: choice.runsOn,
    modelName: crew?.prices?.models?.[choice.model]?.name ?? (choice.model ? choice.model[0].toUpperCase() + choice.model.slice(1) : null),
    mockName: set?.name?.split(/[,(:]/)[0].trim(),
  };
}

/** A step whose work is not there yet: say why, and link to the step that makes it. */
function stepEmpty(iconName, title, body, to, label) {
  return notice({ iconName, title, body, action: h('a', { class: 'ag-btn is-primary is-small ag-notice-action', href: `#/${to}` }, label, icon('arrow-right', 14)) });
}

function unavailable(error) {
  return notice({ iconName: 'cloud', title: 'The Station Builder needs the agent server', body: error.message });
}

/** The Clarifier's saved opening description when it is on Mock ({ text, name }), else null. */
function mockOpening(crew) {
  const choice = crew?.crew?.roles?.clarifier;
  if (choice?.runsOn !== 'mock') return null;
  const set = (crew.mockSets?.clarifier ?? []).find((s) => s.id === choice.mock) ?? crew.mockSets?.clarifier?.[0];
  return set?.opening ? { text: set.opening, name: set.name } : null;
}

/** Mock replays a saved conversation: say so where you write. */
function mockNote(crew, role, what) {
  const choice = crew?.crew?.roles?.[role];
  if (choice?.runsOn !== 'mock') return null;
  const set = (crew.mockSets[role] ?? []).find((s) => s.id === choice.mock) ?? crew.mockSets[role]?.[0];
  return h('div', { class: 'ag-banner' }, icon('triangle-alert', 16),
    h('p', {}, h('strong', {}, `The ${what} is on Mock.`), ` It replays the saved run “${set?.name ?? 'saved run'}” whatever you write, for free. `, h('a', { class: 'ag-link', href: '#/crew' }, 'Choose what it runs on')));
}

/** The brief, once the Clarifier has it confirmed: your request, where every value came from, the board. */
function briefDoneView(state, actions) {
  const c = state.build.clarifier;
  const request = c.log[0]?.user ?? '';
  return h('section', { class: 'ag-brief-done' },
    h('header', { class: 'ag-clarify-head' },
      h('div', {},
        h('span', { class: 'ag-chip is-soon ag-head-chip' }, icon('check', 12), 'Brief confirmed'),
        h('h1', {}, c.brief?.station ?? 'The brief'),
        h('p', { class: 'ag-lede' }, 'You confirmed it. The Spec writer turns it into the documents.')),
      h('div', { class: 'ag-head-actions' },
        h('button', { type: 'button', class: 'ag-btn is-ghost is-small', onclick: actions.reset }, icon('rotate-ccw', 14), 'Start over'),
        h('a', { class: 'ag-btn is-primary', href: '#/documents' }, 'See the documents', icon('arrow-right', 16)))),
    h('article', { class: 'ag-asked' },
      h('span', { class: 'ag-asked-mark' }, icon('message-square-reply', 18)),
      h('div', {}, h('small', {}, 'What you asked for'), h('blockquote', {}, request))),
    briefBoard(c, state, actions));
}

/**
 * The brief as a board: a bar of where the values came from (each part a filter), then the line's
 * topics and one part per station (D42), each in its groups. Assumed ones stand out: they are the
 * ones to read.
 */
function briefBoard(c, state, actions) {
  const counts = topicCounts(c.brief);
  const filter = state.briefFilter ?? 'all';
  const setFilter = (f) => { state.briefFilter = filter === f ? 'all' : f; actions.repaint(); };
  const sections = briefSections(c.brief, c.topicTitles, filter);
  const parts = ['user', 'accepted', 'assumed', 'open'].filter((k) => counts[k] > 0);
  const total = Math.max(1, counts.total);
  const fresh = state.lastBoard !== filter;
  state.lastBoard = filter;
  const all = filter === 'all' ? sections : briefSections(c.brief, c.topicTitles);
  state.briefClosed ??= new Set(); // parts the user folded; every part starts open
  let g = 0; // runs across the parts, so the groups come in one after the other
  return h('div', { class: `ag-board${fresh ? ' is-fresh' : ''}` },
    h('div', { class: 'ag-board-head' },
      h('div', { class: 'ag-board-split', role: 'img', 'aria-label': parts.map((k) => `${counts[k]} ${SOURCES[k].label.toLowerCase()}`).join(', ') },
        parts.map((k) => h('span', { class: `is-${k}`, style: { flexGrow: counts[k] / total } }))),
      h('div', { class: 'ag-board-filters', role: 'group', 'aria-label': 'Show topics' },
        h('button', { type: 'button', class: `ag-filter${filter === 'all' ? ' is-on' : ''}`, 'aria-pressed': String(filter === 'all'), onclick: () => setFilter('all') }, 'All', h('b', {}, String(counts.total))),
        parts.map((k) => h('button', { type: 'button', class: `ag-filter is-${k}${filter === k ? ' is-on' : ''}`, 'aria-pressed': String(filter === k), onclick: () => setFilter(k) },
          h('i', { class: 'ag-swatch' }), SOURCES[k].label, h('b', {}, String(counts[k])))),
        sections.length > 1 && h('button', { type: 'button', class: 'ag-link-btn ag-fold-all', onclick: (e) => foldAll(e, state) },
          icon(state.briefClosed.size ? 'chevrons-up-down' : 'chevrons-down-up', 14), state.briefClosed.size ? 'Open all' : 'Close all'))),
    all.length > 2 && lineRoute(all, state, actions),
    counts.assumed > 0 && filter === 'all' && h('p', { class: 'ag-board-hint' }, icon('lightbulb', 14),
      `${counts.assumed} ${counts.assumed === 1 ? 'value was' : 'values were'} assumed. They are marked in amber: read those first.`),
    h('div', { class: 'ag-board-parts' }, sections.map((part, pi) => {
      const open = !state.briefClosed.has(part.id);
      const groups = part.groups.map((group) => h('section', { class: 'ag-board-group', style: { '--g': g++ } },
        h('h3', {}, icon(group.icon, 15), group.name, h('span', {}, String(group.items.length))),
        h('div', { class: 'ag-tiles' }, group.items.map((t, i) => topicTile(t, i)))));
      return h('section', { class: `ag-part${part.code ? '' : ' is-line'}${open ? '' : ' is-closed'}`, id: `brief-part-${part.id}`, 'data-part': part.id, style: { '--p': pi } },
        partHead(part, open, { at: all.findIndex((x) => x.id === part.id), of: all.length - 1 }, state),
        h('div', { class: 'ag-part-body', id: `brief-body-${part.id}`, inert: open ? undefined : '' }, h('div', { class: 'ag-part-inner' }, h('div', { class: 'ag-board-groups' }, groups))));
    })),
    (c.brief?.conflicts ?? []).filter((x) => !x.resolved).length > 0 && h('div', { class: 'ag-banner' }, icon('triangle-alert', 16),
      h('div', {}, c.brief.conflicts.filter((x) => !x.resolved).map((x) => h('p', {}, x.text)))),
    (c.brief?.notes ?? []).length > 0 && h('aside', { class: 'ag-worth' }, h('strong', {}, icon('info', 14), 'Worth knowing'), h('ul', {}, c.brief.notes.map((n) => h('li', {}, n)))));
}

/**
 * A part's header, which opens and closes it: the station's code as a badge (a route for the
 * line), its name, what it is about in one line, and its own bar of where the values came from.
 */
function partHead(part, open, place, state) {
  const c = part.counts;
  const kinds = ['user', 'accepted', 'assumed', 'open'].filter((k) => c[k] > 0);
  return h('button', { type: 'button', class: 'ag-part-head', 'aria-expanded': String(open), 'aria-controls': `brief-body-${part.id}`, onclick: (e) => togglePart(e.currentTarget.closest('.ag-part'), state) },
    h('span', { class: 'ag-part-badge', 'aria-hidden': 'true' }, part.code ? h('b', {}, part.code) : icon('route', 22)),
    h('span', { class: 'ag-part-title' },
      h('small', {}, part.code ? `Station ${place.at} of ${place.of}` : 'The whole line'),
      h('strong', {}, part.code ? part.stationName ?? part.name : part.name),
      part.lede && h('em', {}, part.lede)),
    h('span', { class: 'ag-part-meta' },
      h('span', { class: 'ag-part-bar', role: 'img', 'aria-label': kinds.map((k) => `${c[k]} ${SOURCES[k].label.toLowerCase()}`).join(', ') },
        kinds.map((k) => h('i', { class: `is-${k}`, style: { flexGrow: c[k] } }))),
      h('span', { class: 'ag-part-stats' },
        c.user > 0 && h('span', { class: 'is-user' }, `${c.user} from you`),
        c.assumed > 0 && h('span', { class: 'is-assumed' }, `${c.assumed} assumed`),
        c.open > 0 && h('span', { class: 'is-open' }, `${c.open} open`),
        h('span', {}, `${c.total} topics`))),
    h('span', { class: 'ag-part-chev', 'aria-hidden': 'true' }, icon('chevron-down', 18)));
}

/** Opens or closes one part in place (a repaint would replay every tile's entrance), and remembers it. */
function togglePart(section, state, force) {
  const open = force ?? section.classList.contains('is-closed');
  section.classList.toggle('is-closed', !open);
  section.querySelector('.ag-part-head')?.setAttribute('aria-expanded', String(open));
  const body = section.querySelector('.ag-part-body');
  if (open) body.removeAttribute('inert'); else body.setAttribute('inert', '');
  if (open) state.briefClosed.delete(section.dataset.part); else state.briefClosed.add(section.dataset.part);
  syncFoldAll(section.closest('.ag-board'), state);
}

/** "Close all" while anything is open, "Open all" once something is closed. */
function foldAll(e, state) {
  const board = e.currentTarget.closest('.ag-board');
  const open = state.briefClosed.size > 0;
  board.querySelectorAll('.ag-part').forEach((section) => togglePart(section, state, open));
}
function syncFoldAll(board, state) {
  const button = board?.querySelector('.ag-fold-all');
  if (!button) return;
  const closed = state.briefClosed.size > 0;
  button.replaceChildren(icon(closed ? 'chevrons-up-down' : 'chevrons-down-up', 14), closed ? 'Open all' : 'Close all');
}

/**
 * The line at a glance, above the parts: the line, then each station joined by a moving belt.
 * A click opens that part and scrolls to it (clearing a filter that hides it).
 */
function lineRoute(parts, state, actions) {
  const go = (id) => {
    let section = document.getElementById(`brief-part-${id}`);
    if (!section) {
      state.briefFilter = 'all';
      actions.repaint();
      section = document.getElementById(`brief-part-${id}`);
    }
    if (!section) return;
    if (section.classList.contains('is-closed')) togglePart(section, state, true);
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const stations = parts.filter((p) => p.code);
  const line = parts.find((p) => !p.code);
  return h('nav', { class: 'ag-route', 'aria-label': 'Jump to a part of the brief' },
    line && h('button', { type: 'button', class: 'ag-route-stop is-line', onclick: () => go(line.id) },
      h('span', { class: 'ag-route-dot' }, icon('route', 14)), h('span', {}, h('b', {}, 'Line'), h('small', {}, `${stations.length} stations`))),
    stations.map((p, i) => [
      h('span', { class: 'ag-route-belt', 'aria-hidden': 'true', style: { '--i': i } }),
      h('button', { type: 'button', class: 'ag-route-stop', onclick: () => go(p.id), title: p.lede || p.name },
        h('span', { class: 'ag-route-dot' }, p.code), h('span', {}, h('b', {}, p.stationName ?? p.name), h('small', {}, `${p.counts.user} from you · ${p.counts.assumed} assumed`))),
    ]));
}

/** One topic: its title, where its value came from, the value (long ones open on a click). */
function topicTile(t, i) {
  const long = t.value.length > 150;
  // Opens in place: a repaint would replay every tile's entrance.
  const toggle = (e) => {
    const tile = e.currentTarget.closest('.ag-tile');
    const open = tile.classList.toggle('is-open');
    e.currentTarget.setAttribute('aria-expanded', String(open));
    e.currentTarget.textContent = open ? 'Show less' : 'Read all';
  };
  return h('article', { class: `ag-tile is-${t.source}`, style: { '--i': i } },
    h('header', {}, h('strong', {}, t.title), h('span', { class: `ag-src is-${t.source}` }, SOURCES[t.source]?.short ?? t.source)),
    h('p', {}, t.value || 'Not settled yet'),
    long && h('button', { type: 'button', class: 'ag-tile-more', 'aria-expanded': 'false', onclick: toggle }, 'Read all'));
}

/** Empty state: describe the station. */
function composerView(state, actions) {
  const input = h('textarea', { class: 'ag-compose-input', rows: 4, maxlength: 8000, placeholder: 'For example: a six-axis arm places a bearing on a shaft and a press pushes it down, one every 20 seconds…', 'aria-label': 'Describe the station', 'data-autofocus': true,
    onkeydown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(); } });
  // On Mock the Clarifier replays a saved conversation: its own opening description is filled in,
  // so the brief, the documents and the build all match that saved run.
  const opening = mockOpening(state.crew);
  if (opening) input.value = opening.text;
  const send = () => {
    const text = input.value.trim();
    if (!text) return input.focus();
    return actions.start(text);
  };
  return h('section', { class: 'ag-start' },
    h('div', { class: 'ag-start-copy' },
      h('h1', {}, 'Describe the station', h('br'), 'you need.'),
      h('p', { class: 'ag-lede' }, 'The Spec extraction crew asks only what matters, shows what it assumed, and writes a spec you approve.'),
      mockNote(state.crew, 'clarifier', 'Clarifier'),
      h('div', { class: `ag-compose${state.busy ? ' is-busy' : ''}` },
        input,
        h('div', { class: 'ag-compose-bar' },
          h('span', { class: 'ag-compose-hint' }, h('kbd', {}, '⌘'), h('kbd', {}, 'Enter'), 'to send'),
          h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: send }, state.busy ? 'Reading…' : 'Start', icon('arrow-right', 16)))),
      opening
        ? h('p', { class: 'ag-compose-mock' }, icon('flask-conical', 13), `Filled in from the saved run “${opening.name}”: send it as it is, and every step replays that run.`)
        : h('div', { class: 'ag-examples' },
          h('span', {}, 'Try'),
          EXAMPLES.map((ex) => h('button', { type: 'button', class: 'ag-example', onclick: () => { input.value = ex; input.focus(); } }, ex)))),
    h('aside', { class: 'ag-start-crew', 'aria-label': 'Who works on this' },
      h('h2', {}, 'Spec extraction crew'),
      crewCard('message-circle-question-mark', 'Clarifier', 'Goes through the line and each of its stations with you. Asks at most 10 questions (3 more per extra station), each with a default, and marks what it assumed.'),
      crewCard('scroll-text', 'Spec writer', 'Writes the station spec from the brief, lists every guess, and shows each change you ask for as a before and after.'),
      autopilotOn()
        ? h('div', { class: 'ag-start-gate is-auto' }, h('span', { class: 'ag-gate-mark' }, icon('zap', 14)), h('p', {}, h('strong', {}, 'Autopilot is on.'), ' The crew takes its suggested answers, approves the spec once its checks pass, then builds and reviews the station.'))
        : h('div', { class: 'ag-start-gate' }, h('span', { class: 'ag-gate-mark' }, icon('lock', 14)), h('p', {}, h('strong', {}, 'Nothing is built before you approve.'), ' The Builder then works from the approved spec, in its sandbox.')),
      h('a', { class: 'ag-link', href: '#/crew' }, 'Choose what they run on', icon('arrow-right', 14))));
}

const crewCard = (iconName, name, text) => h('div', { class: 'ag-mini-member' }, h('span', { class: 'ag-role-icon' }, icon(iconName, 18)), h('div', {}, h('strong', {}, name), h('p', {}, text)));

/**
 * Clarify: the Clarifier's few words and its questions as cards, one at a time in focus; the
 * topics being settled and the conversation on the side. Once it has what it needs: the summary
 * to confirm, with the board of what it settled on.
 */
function clarifyView(state, actions) {
  const c = state.build.clarifier;
  const last = lastTurn(c);
  const questions = questionsOf(c);
  const open = questions.filter((q) => !q.answered);
  const ready = open.filter((q) => state.answers[q.id]);
  const summary = last?.kind === 'summary';
  const said = replyIntro(last?.reply);
  // The cards animate in when a new turn brings them, not on every repaint.
  const turnKey = `${state.build.id}:${c.log.length}`;
  const fresh = state.lastTurn !== turnKey;
  state.lastTurn = turnKey;
  const waiting = preparingNote(state.build);
  const thinking = state.busy && thinkingCard({ since: state.busySince, title: waiting?.title ?? (summary ? 'The Clarifier is reading your change' : 'The Clarifier is reading your answers'), lines: waiting?.lines });
  return h('section', { class: `ag-clarify${state.busy ? ' is-busy' : ''}` },
    h('header', { class: 'ag-clarify-head' },
      h('div', {},
        h('h1', {}, summary ? 'Is this the station?' : 'A few questions'),
        h('p', { class: 'ag-lede' }, summary ? 'The Clarifier has what it needs. Confirm the brief, or say what to change.' : 'Answer what you know. Every question has a suggested answer you can take in one click.')),
      h('button', { type: 'button', class: 'ag-btn is-ghost is-small', onclick: actions.reset }, icon('rotate-ccw', 14), 'Start over')),
    mockNote(state.crew, 'clarifier', 'Clarifier'),
    h('div', { class: 'ag-clarify-grid' },
      h('div', { class: 'ag-clarify-main' },
        thinking,
        !thinking && said.before.length > 0 && h('div', { class: 'ag-said' }, agentOrb('spec'), h('div', { class: 'ag-said-bubble' }, h('small', {}, 'Clarifier'), prose(summary ? said.before.slice(0, 2).join('\n\n') : said.before.join('\n\n')))),
        summary
          ? [
            h('article', { class: 'ag-confirm' },
              h('div', {}, h('strong', {}, 'Does this match what you need?'), h('p', {}, 'Confirming hands the brief to the Spec writer. You approve the spec before anything is built.')),
              h('button', { type: 'button', class: 'ag-btn is-primary is-big', disabled: state.busy, onclick: actions.confirm }, icon('check', 16), 'Confirm the brief')),
            briefBoard(c, state, actions),
          ]
          : [
            h('ol', { class: `ag-qlist${fresh ? ' is-fresh' : ''}` }, questions.map((q, i) => questionCard(q, i, state, actions))),
            open.length > 0 && h('div', { class: 'ag-q-actions' },
              ready.length > 0 && ready.length < open.length && h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: () => actions.sendAnswers(open) },
                icon('send', 15), `Send ${ready.length} answer${ready.length === 1 ? '' : 's'} now`),
              open.length - ready.length > 1 && h('button', { type: 'button', class: 'ag-btn', disabled: state.busy, onclick: () => actions.takeDefaults(open) },
                icon('zap', 15), `Take the suggested answer for the ${open.length - ready.length} left`)),
            said.after.length > 0 && h('p', { class: 'ag-said-after' }, icon('info', 14), said.after.join(' ')),
          ]),
      h('aside', { class: 'ag-clarify-side' },
        topicMap(c),
        h('div', { class: `ag-talk${state.showThread ? ' is-open' : ''}` },
          h('button', { type: 'button', class: 'ag-talk-toggle', 'aria-expanded': String(Boolean(state.showThread)), onclick: () => { state.showThread = !state.showThread; actions.repaint(); } },
            icon('message-circle-question-mark', 15), h('span', {}, state.showThread ? 'Hide the conversation' : 'The whole conversation'), h('b', {}, String(c.log.length * 2)), icon('chevron-down', 15)),
          state.showThread
            ? thread(clarifierThread(c), state, { placeholder: summary ? 'Say what to change…' : 'Ask about the station, or add something…', onSend: actions.say, suggestion: c.suggestion })
            : h('div', { class: 'ag-talk-compose' }, threadComposer(state, summary ? 'Say what to change…' : 'Add something, or ask a question…', actions.say))))));
}

/** Every topic as a grid of cells, lit as they are settled: the brief filling up. One row of cells per part (line, then each station). */
function topicMap(c) {
  const counts = topicCounts(c.brief);
  const cells = topicCells(c.brief, c.topicTitles);
  const parts = [...new Set(cells.map((t) => t.code))];
  const pct = counts.total ? Math.round((counts.settled / counts.total) * 100) : 0;
  return h('article', { class: 'ag-map' },
    h('header', {},
      h('div', { class: 'ag-ring', style: { '--p': pct } }, h('strong', {}, String(counts.settled)), h('small', {}, `of ${counts.total}`)),
      h('div', {}, h('strong', {}, 'Topics settled'), h('p', {}, `${c.questionsAsked ?? 0} of ${c.questionLimit ?? questionLimit(c.brief)} questions asked so far`))),
    parts.map((code) => h('div', { class: 'ag-map-part' },
      parts.length > 1 && h('small', {}, code === 'Line' ? 'The line' : code),
      h('ol', { class: 'ag-map-grid' }, cells.filter((t) => t.code === code).map((t) => h('li', { class: `is-${t.source}`, title: `${t.fullTitle}: ${SOURCES[t.source]?.label ?? t.source}` },
        h('span', {}, t.title)))))),
    h('div', { class: 'ag-map-key' }, ['user', 'accepted', 'assumed', 'open'].map((k) => h('span', { class: `is-${k}` }, h('i'), SOURCES[k].short))));
}

/** The composer alone, for when the conversation is folded away. */
function threadComposer(state, placeholder, onSend) {
  const input = h('textarea', { rows: 1, maxlength: 4000, placeholder, 'aria-label': placeholder, value: state.draft ?? '',
    oninput: (e) => { state.draft = e.target.value; },
    onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } } });
  const send = () => {
    const text = input.value.trim();
    if (!text || state.busy) return;
    state.draft = '';
    onSend(text);
  };
  return h('div', { class: 'ag-thread-compose' }, input, h('button', { type: 'button', class: 'ag-icon-btn', 'aria-label': 'Send', disabled: state.busy, onclick: send }, icon('send', 16)));
}

/** One question: the suggested answer to take in one click, or your own. Answers go together, as one message. */
function questionCard(q, index, state, actions) {
  const num = h('span', { class: 'ag-q-num' }, String(index + 1).padStart(2, '0'));
  if (q.answered) {
    return h('li', { class: 'ag-q is-answered', style: { '--i': index } },
      h('span', { class: 'ag-q-check' }, icon('check', 13)),
      h('div', {}, h('small', { class: 'ag-q-topic' }, q.title), h('p', { class: 'ag-q-text' }, q.text),
        h('p', { class: 'ag-q-answer' }, q.answer, q.by === 'default' && h('span', { class: 'ag-src is-accepted' }, 'Default'))));
  }
  const given = state.answers[q.id];
  if (given) {
    return h('li', { class: 'ag-q is-answered is-pending', style: { '--i': index } },
      h('span', { class: 'ag-q-check' }, icon('corner-down-left', 13)),
      h('div', {}, h('small', { class: 'ag-q-topic' }, q.title), h('p', { class: 'ag-q-text' }, q.text),
        h('p', { class: 'ag-q-answer' }, given.byDefault ? q.defaultLabel : given.text, given.byDefault && h('span', { class: 'ag-src is-accepted' }, 'Suggested'),
          h('button', { type: 'button', class: 'ag-link-btn', disabled: state.busy, onclick: () => actions.unanswer(q.id) }, icon('undo-2', 13), 'Change'))));
  }
  const input = h('input', { type: 'text', class: 'ag-input', 'aria-label': q.text, placeholder: 'Or write your own answer', maxlength: 1000,
    onkeydown: (e) => { if (e.key === 'Enter') send(); } });
  const send = () => {
    const text = input.value.trim();
    if (!text) return toast('Type an answer first, or take the suggested one', 'error');
    return actions.answer(q.id, { text });
  };
  return h('li', { class: 'ag-q', style: { '--i': index } },
    h('div', { class: 'ag-q-head' }, num, h('div', {}, h('small', { class: 'ag-q-topic' }, q.title), h('p', { class: 'ag-q-text' }, q.text))),
    h('button', { type: 'button', class: 'ag-suggested', disabled: state.busy, onclick: () => actions.answer(q.id, { byDefault: true }) },
      h('span', { class: 'ag-suggested-label' }, icon('sparkles', 13), 'Suggested'),
      h('span', { class: 'ag-suggested-text' }, q.defaultLabel),
      h('span', { class: 'ag-suggested-take' }, icon('check', 14), 'Use this')),
    h('div', { class: 'ag-q-row' }, input, h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, onclick: send }, 'Answer')));
}
