// Steps 2 to 4 of the wizard, on one station build of the agent server (agent/builds/<id>/).
// Brief: describe the station and answer the Clarifier's questions (each with a one-click default).
// Documents: the Spec writer's spec as cards, changed through chat as a before / after, approved
// there. Build: the Builder in its sandbox, the automatic checks, then the visual review loop.
// The page moves to the next step by itself when one is done. Long steps run on the server; the
// page follows them through its events (and asks again every few seconds while one runs).
import { api, ApiUnavailable, follow } from './api.js';
import { h, icon, notice, toast } from './dom.js';
import { renderSpec, writingView } from './spec-cards.js';
import { thread } from './thread.js';
import { buildLaunch, renderRun } from './run-view.js';
import { readingView } from './reading.js';
import { answersMessage, builtStation, clarifierThread, lastTurn, questionsOf, reachOf, topicCounts } from './model.js';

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

export async function renderNew(root, { refreshSpend, step = 'brief', setReach = () => {}, goTo = () => {}, setBuiltLine = () => {} }) {
  const state = { build: null, crew: null, health: null, answers: {}, sending: false, changing: false, autoWrite: null };
  let alive = true;
  let stopEvents = () => {};
  let poll = 0;
  leave = () => {
    alive = false;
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
  const shape = (b) => JSON.stringify(b && [b.stage, b.busy?.label, b.error, b.title, b.clarifier.log.length, b.clarifier.done,
    b.spec?.current?.meta?.revision, b.spec?.current?.meta?.status, Boolean(b.spec?.proposal), b.spec?.thread?.length, b.spec?.history?.length,
    b.build?.status, b.build?.station, b.review?.status, b.review?.rounds?.length, b.review?.rounds?.map((r) => Boolean(r.fix)).join()]);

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
    reviewStart: () => post('review/start'),
    reviewStop: () => post('review/stop'),
    repaint: () => paint(),
    reset: () => {
      localStorage.removeItem(BUILD_KEY);
      stopEvents();
      Object.assign(state, { build: null, answers: {}, changing: false, autoWrite: null });
      reached = 2;
      setReach(2);
      setBuiltLine(null);
      if (step !== 'brief') return goTo('brief');
      return paint();
    },
  };

  const STEP_OF = { 2: 'brief', 3: 'documents', 4: 'build' };
  let reached = reachOf(state.build);
  setReach(reached);

  function paint() {
    if (!alive) return;
    const b = state.build;
    state.busy = Boolean(state.sending || b?.busy);
    state.live = null;
    // The twin's "Open the station" buttons go to the station this build wrote.
    setBuiltLine(builtStation(b));
    // A step just finished: open the next one and go there.
    const now = reachOf(b);
    if (now !== reached) {
      const moved = now > reached && STEP_OF[reached] === step;
      reached = now;
      setReach(now);
      if (moved) return goTo(STEP_OF[now]);
    }
    // The brief is confirmed: the Spec writer starts by itself (once; after a failure you retry).
    if (b?.clarifier.done && !b.spec && !b.busy && !b.error && state.autoWrite !== b.id && !state.sending) {
      state.autoWrite = b.id;
      queueMicrotask(() => actions.specWrite());
    }
    let view;
    if (step === 'brief') {
      view = !b || !b.clarifier.log.length
        ? (state.busy && (state.pending || b) ? readingView(state.pending ?? '') : composerView(state, actions))
        : b.clarifier.done ? briefDoneView(state, actions) : clarifyView(state, actions);
    } else if (step === 'documents') {
      if (!b?.clarifier.done) view = stepEmpty('scroll-text', 'No documents yet', 'The Spec writer writes them once the brief is confirmed.', 'brief', 'Back to the brief');
      else if (!b.spec?.current) {
        view = b.error && !b.busy
          ? notice({ iconName: 'circle-alert', title: 'The Spec writer stopped', body: b.error, action: h('button', { type: 'button', class: 'ag-btn is-primary is-small ag-notice-action', disabled: state.busy, onclick: () => actions.specWrite() }, icon('refresh-ccw', 14), 'Try again') })
          : writingView(b);
      } else view = renderSpec(state, actions);
    } else if (b?.spec?.current?.meta?.status === 'approved') {
      view = b.build ? renderRun(state, actions) : buildLaunch(state, actions);
      if (!state.health) api('/health').then((r) => { state.health = r; paint(); }).catch(() => { state.health = {}; });
    } else {
      view = stepEmpty('hammer', 'Nothing to build yet', 'Approve the documents first: nothing is built before you do.', 'documents', 'Go to the documents');
    }
    const active = document.activeElement;
    const keep = active && root.contains(active) && active.matches('textarea, input') ? { name: active.getAttribute('aria-label'), at: active.selectionStart } : null;
    root.replaceChildren(view);
    // Typing goes on where it was after a repaint.
    const again = keep && [...root.querySelectorAll('textarea, input')].find((el) => el.getAttribute('aria-label') === keep.name);
    if (again) {
      again.focus({ preventScroll: true });
      if (keep.at != null) again.setSelectionRange?.(keep.at, keep.at);
    } else view.querySelector('[data-autofocus]')?.focus({ preventScroll: true });
  }

  watch();
  schedulePoll();
  paint();
}

/** A step whose work is not there yet: say why, and link to the step that makes it. */
function stepEmpty(iconName, title, body, to, label) {
  return notice({ iconName, title, body, action: h('a', { class: 'ag-btn is-primary is-small ag-notice-action', href: `#/${to}` }, label, icon('arrow-right', 14)) });
}

function unavailable(error) {
  return notice({ iconName: 'cloud', title: 'The Station Builder needs the agent server', body: error.message });
}

/** Mock replays a saved conversation: say so where you write. */
function mockNote(crew, role, what) {
  const choice = crew?.crew?.roles?.[role];
  if (choice?.runsOn !== 'mock') return null;
  const set = (crew.mockSets[role] ?? []).find((s) => s.id === choice.mock) ?? crew.mockSets[role]?.[0];
  return h('div', { class: 'ag-banner' }, icon('triangle-alert', 16),
    h('p', {}, h('strong', {}, `The ${what} is on Mock.`), ` It replays the saved run “${set?.name ?? 'saved run'}” whatever you write, for free. `, h('a', { class: 'ag-link', href: '#/crew' }, 'Choose what it runs on')));
}

/** The brief, once the Clarifier has it confirmed: your request and what every topic settled on. */
function briefDoneView(state, actions) {
  const c = state.build.clarifier;
  const request = c.log[0]?.user ?? '';
  return h('section', { class: 'ag-brief-done' },
    h('header', { class: 'ag-clarify-head' },
      h('div', {}, h('h1', {}, 'The brief'), h('p', { class: 'ag-lede' }, 'You confirmed it. The Spec writer turns it into the documents.')),
      h('button', { type: 'button', class: 'ag-btn is-ghost is-small', onclick: actions.reset }, icon('rotate-ccw', 14), 'Start over')),
    h('div', { class: 'ag-brief-grid' },
      h('div', { class: 'ag-brief-side' },
        h('article', { class: 'ag-card ag-brief-request' },
          h('header', {}, h('h2', {}, icon('message-circle-question-mark', 16), 'What you asked for')),
          h('blockquote', {}, request)),
        h('a', { class: 'ag-btn is-primary', href: '#/documents' }, 'See the documents', icon('arrow-right', 16))),
      topicsCard(c)));
}

/** The brief's topics, each with where its value came from (D33). */
function topicsCard(c) {
  const counts = topicCounts(c.brief);
  const SOURCE = { user: 'You', accepted: 'Default', assumed: 'Assumed', open: 'Open' };
  return h('article', { class: 'ag-card ag-topics' },
    h('header', {}, h('h2', {}, icon('list-checks', 16), c.brief?.station ?? 'The brief'),
      h('span', { class: 'ag-card-sub' }, `${counts.settled} of ${counts.total} topics settled`)),
    h('dl', { class: 'ag-facts ag-topic-list' }, (c.brief?.topics ?? []).flatMap((t) => [
      h('dt', {}, c.topicTitles?.[t.id] ?? t.id, h('span', { class: `ag-chip is-quiet ag-src is-${t.source}` }, SOURCE[t.source] ?? t.source)),
      h('dd', { class: t.source === 'open' ? 'ag-muted' : '' }, t.value || 'Not settled yet'),
    ])),
    (c.brief?.conflicts ?? []).filter((x) => !x.resolved).length > 0 && h('div', { class: 'ag-banner' }, icon('triangle-alert', 16),
      h('div', {}, c.brief.conflicts.filter((x) => !x.resolved).map((x) => h('p', {}, x.text)))),
    (c.brief?.notes ?? []).length > 0 && h('div', { class: 'ag-notes' }, icon('info', 14), h('div', {}, c.brief.notes.map((n) => h('p', {}, n)))));
}

/** Empty state: describe the station. */
function composerView(state, actions) {
  const input = h('textarea', { class: 'ag-compose-input', rows: 4, maxlength: 8000, placeholder: 'For example: a six-axis arm places a bearing on a shaft and a press pushes it down, one every 20 seconds…', 'aria-label': 'Describe the station', 'data-autofocus': true,
    onkeydown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(); } });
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
      h('div', { class: 'ag-examples' },
        h('span', {}, 'Try'),
        EXAMPLES.map((ex) => h('button', { type: 'button', class: 'ag-example', onclick: () => { input.value = ex; input.focus(); } }, ex)))),
    h('aside', { class: 'ag-start-crew', 'aria-label': 'Who works on this' },
      h('h2', {}, 'Spec extraction crew'),
      crewCard('message-circle-question-mark', 'Clarifier', 'Goes through 17 topics with you. Asks at most 10 questions, each with a default, and marks what it assumed.'),
      crewCard('scroll-text', 'Spec writer', 'Writes the station spec from the brief, lists every guess, and shows each change you ask for as a before and after.'),
      h('div', { class: 'ag-start-gate' }, h('span', { class: 'ag-gate-mark' }, icon('lock', 14)), h('p', {}, h('strong', {}, 'Nothing is built before you approve.'), ' The Builder then works from the approved spec, in its sandbox.')),
      h('a', { class: 'ag-link', href: '#/crew' }, 'Choose what they run on', icon('arrow-right', 14))));
}

const crewCard = (iconName, name, text) => h('div', { class: 'ag-mini-member' }, h('span', { class: 'ag-role-icon' }, icon(iconName, 18)), h('div', {}, h('strong', {}, name), h('p', {}, text)));

/** Clarify: the conversation on the left, the question cards (or the summary to confirm) on the right. */
function clarifyView(state, actions) {
  const c = state.build.clarifier;
  const last = lastTurn(c);
  const questions = questionsOf(c);
  const open = questions.filter((q) => !q.answered);
  const ready = open.filter((q) => state.answers[q.id]);
  const counts = topicCounts(c.brief);
  const summary = last?.kind === 'summary';
  return h('section', { class: 'ag-clarify' },
    h('header', { class: 'ag-clarify-head' },
      h('div', {},
        h('h1', {}, summary ? 'Is this the station?' : 'A few questions'),
        h('p', { class: 'ag-lede' }, summary ? 'The Clarifier has what it needs. Confirm the brief, or say what to change.' : 'Answer what you know. Every question has a default you can take in one click.')),
      h('button', { type: 'button', class: 'ag-btn is-ghost is-small', onclick: actions.reset }, icon('rotate-ccw', 14), 'Start over')),
    mockNote(state.crew, 'clarifier', 'Clarifier'),
    h('div', { class: 'ag-clarify-grid' },
      thread(clarifierThread(c), state, { placeholder: summary ? 'Say what to change…' : 'Answer here, or ask about the station…', onSend: actions.say, suggestion: c.suggestion }),
      h('div', { class: 'ag-questions' },
        h('div', { class: 'ag-questions-head' },
          h('div', { class: 'ag-progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(counts.total), 'aria-valuenow': String(counts.settled), 'aria-label': 'Topics settled' },
            (c.brief?.topics ?? []).map((t) => h('span', { class: t.source === 'open' ? '' : 'is-done', title: c.topicTitles?.[t.id] ?? t.id }))),
          h('span', { class: 'ag-progress-text' }, `${counts.settled} of ${counts.total} topics settled`),
          h('span', { class: 'ag-chip is-quiet', title: 'The Clarifier asks at most 10 questions in all' }, `${c.questionsAsked} of 10 questions asked`)),
        summary && h('article', { class: 'ag-card ag-confirm' },
          h('p', {}, 'The summary is in the conversation. Anything you change goes back to the Clarifier first.'),
          h('footer', {},
            h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: actions.confirm }, icon('check', 16), 'Confirm the brief'))),
        summary && topicsCard(c),
        !summary && questions.map((q, i) => questionCard(q, i, state, actions)),
        !summary && ready.length > 0 && ready.length < open.length && h('button', { type: 'button', class: 'ag-btn ag-take-all', disabled: state.busy, onclick: () => actions.sendAnswers(open) },
          icon('send', 15), `Send ${ready.length} answer${ready.length === 1 ? '' : 's'} now`),
        !summary && open.length > 1 && h('button', { type: 'button', class: 'ag-btn is-ghost ag-take-all', disabled: state.busy, onclick: () => actions.takeDefaults(open) },
          icon('zap', 15), `Take the default for the ${open.length - ready.length} left`))));
}

/** One question: a text answer, or the one-click default. Answers go together, as one message. */
function questionCard(q, index, state, actions) {
  if (q.answered) {
    return h('article', { class: 'ag-q is-answered', style: { '--i': index } },
      h('span', { class: 'ag-q-check' }, icon('check', 13)),
      h('div', {}, h('p', { class: 'ag-q-text' }, q.text), h('p', { class: 'ag-q-answer' }, q.answer, q.by === 'default' && h('span', { class: 'ag-chip is-quiet' }, 'Default'))));
  }
  const given = state.answers[q.id];
  if (given) {
    return h('article', { class: 'ag-q is-answered is-pending', style: { '--i': index } },
      h('span', { class: 'ag-q-check' }, icon('corner-down-left', 13)),
      h('div', {}, h('p', { class: 'ag-q-text' }, q.text),
        h('p', { class: 'ag-q-answer' }, given.byDefault ? q.defaultLabel : given.text, given.byDefault && h('span', { class: 'ag-chip is-quiet' }, 'Default'),
          h('button', { type: 'button', class: 'ag-link-btn', disabled: state.busy, onclick: () => actions.unanswer(q.id) }, icon('undo-2', 13), 'Change'))));
  }
  const input = h('input', { type: 'text', class: 'ag-input', 'aria-label': q.text, maxlength: 1000,
    onkeydown: (e) => { if (e.key === 'Enter') send(); } });
  const send = () => {
    const text = input.value.trim();
    if (!text) return toast('Type an answer first, or take the default', 'error');
    return actions.answer(q.id, { text });
  };
  return h('article', { class: 'ag-q', style: { '--i': index } },
    h('p', { class: 'ag-q-text' }, q.text),
    h('div', { class: 'ag-q-row' }, input, h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, onclick: send }, 'Answer')),
    h('button', { type: 'button', class: 'ag-default', disabled: state.busy, onclick: () => actions.answer(q.id, { byDefault: true }) },
      icon('corner-down-left', 14), h('span', {}, 'Use default'), h('strong', {}, q.defaultLabel)));
}
