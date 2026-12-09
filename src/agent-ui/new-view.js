// New station: the Spec extraction crew. Describe the line, answer the Clarifier's few questions
// (each with a one-click default), then read the Spec writer's spec as cards, change it (JSON Patch
// with before / after, undo) and approve it. Talks to /api/extract/* only.
import { api, ApiUnavailable } from './api.js';
import { h, icon, notice, toast } from './dom.js';
import { renderSpec } from './spec-cards.js';
import { thread } from './thread.js';
import { buildChoice, renderRun } from './run-view.js';

const SESSION_KEY = 'twingen.agent.session';
const RUN_KEY = 'twingen.agent.run';

const EXAMPLES = [
  'Glass juice bottles, 1200 per hour: fill, cap, label, inspect and pack.',
  'Jerry cans of motor oil, 240 per hour, filled, capped and palletized.',
  '3D printers assembled on work carriers: assemble, screw, wire, test.',
];

export async function renderNew(root, { refreshSpend }) {
  const state = { session: null, run: null, modes: null, busy: false };
  const savedRun = localStorage.getItem(RUN_KEY);
  if (savedRun) {
    try {
      state.run = (await api(`/run?id=${encodeURIComponent(savedRun)}`)).run;
    } catch (error) {
      if (error instanceof ApiUnavailable) return root.replaceChildren(unavailable(error));
      localStorage.removeItem(RUN_KEY);
    }
  }
  const saved = localStorage.getItem(SESSION_KEY);
  if (saved) {
    root.append(h('div', { class: 'ag-skel ag-skel-title' }));
    try {
      state.session = (await api(`/extract/session?id=${encodeURIComponent(saved)}`)).session;
    } catch (error) {
      if (error instanceof ApiUnavailable) return root.replaceChildren(unavailable(error));
      localStorage.removeItem(SESSION_KEY);
    }
  }

  async function call(path, body) {
    state.busy = true;
    paint();
    try {
      const res = await api(`/extract/${path}`, { method: 'POST', body });
      state.session = res.session;
      localStorage.setItem(SESSION_KEY, res.session.id);
      refreshSpend();
      return res;
    } catch (error) {
      if (error instanceof ApiUnavailable) root.replaceChildren(unavailable(error));
      else toast(error.message, 'error');
      return null;
    } finally {
      state.busy = false;
      paint();
    }
  }

  async function runCall(path, body) {
    state.busy = true;
    paint();
    try {
      const res = await api(`/run/${path}`, { method: 'POST', body });
      state.run = res.run;
      state.editReply = res.reply ?? null;
      localStorage.setItem(RUN_KEY, res.run.id);
      refreshSpend();
    } catch (error) {
      if (error instanceof ApiUnavailable) root.replaceChildren(unavailable(error));
      else toast(error.message, 'error');
    } finally {
      state.busy = false;
      paint();
    }
  }

  const actions = {
    startRun: (mode, rehearsal) => runCall('start', { session: state.session.id, mode, rehearsal }),
    runAct: (name, extra = {}) => runCall(name, { id: state.run.id, ...extra }),
    start: (message) => call('start', { message }),
    say: (message) => call('message', { id: state.session.id, message }),
    answer: (answers) => call('answer', { id: state.session.id, answers }),
    edit: (path, value) => call('edit', { id: state.session.id, path, value }),
    act: (name) => call(name, { id: state.session.id }),
    repaint: () => paint(),
    reset: () => {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(RUN_KEY);
      state.session = null;
      state.run = null;
      state.modes = null;
      state.changing = false;
      paint();
    },
  };

  function paint() {
    const s = state.session;
    let view;
    if (state.run) view = renderRun(state.run, state, actions);
    else if (!s) view = composerView(state, actions);
    else if (s.phase === 'clarify') view = clarifyView(state, actions);
    else {
      view = renderSpec(state, actions);
      if (s.phase === 'approved') {
        if (state.modes) view.querySelector('.ag-approved')?.after(buildChoice(state.modes, state, actions));
        else api(`/run/modes?session=${encodeURIComponent(s.id)}`).then((r) => { state.modes = r.modes; paint(); }).catch((e) => toast(e.message, 'error'));
      }
    }
    root.replaceChildren(view);
    view.querySelector('[data-autofocus]')?.focus({ preventScroll: true });
  }
  paint();
}

function unavailable(error) {
  return notice({ iconName: 'cloud', title: 'The Station Builder needs its server', body: error.message });
}

/** Empty state: describe the line. */
function composerView(state, actions) {
  const input = h('textarea', { class: 'ag-compose-input', rows: 4, maxlength: 4000, placeholder: 'For example: a line that fills and caps 1200 juice bottles per hour…', 'aria-label': 'Describe the line', 'data-autofocus': true,
    onkeydown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(); } });
  const send = () => {
    const text = input.value.trim();
    if (!text) return input.focus();
    actions.start(text);
  };
  return h('section', { class: 'ag-start' },
    h('div', { class: 'ag-start-copy' },
      h('h1', {}, 'Describe the line', h('br'), 'you need.'),
      h('p', { class: 'ag-lede' }, 'The Spec extraction crew asks only what matters, shows what it guessed, and writes a spec you approve.'),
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
      crewCard('message-circle-question-mark', 'Clarifier', 'Finds what your request leaves open and asks the few questions that change the line. Each has a default.'),
      crewCard('scroll-text', 'Spec writer', 'Writes the spec as cards, marks every guess, and applies your changes as patches you can undo.'),
      h('div', { class: 'ag-start-gate' }, h('span', { class: 'ag-gate-mark' }, icon('lock', 14)), h('p', {}, h('strong', {}, 'Nothing is built before you approve.'), ' The Builder then works from the approved spec, and shows every change as a diff.')),
      h('a', { class: 'ag-link', href: '#/crew' }, 'Choose what they run on', icon('arrow-right', 14))));
}

const crewCard = (iconName, name, text) => h('div', { class: 'ag-mini-member' }, h('span', { class: 'ag-role-icon' }, icon(iconName, 18)), h('div', {}, h('strong', {}, name), h('p', {}, text)));

/** Clarify: the conversation on the left, the question cards on the right. */
function clarifyView(state, actions) {
  const s = state.session;
  const open = s.asked.filter((q) => !q.answered);
  const done = s.asked.length - open.length;
  return h('section', { class: 'ag-clarify' },
    h('header', { class: 'ag-clarify-head' },
      h('div', {}, h('h1', {}, 'A few questions'), h('p', { class: 'ag-lede' }, 'Answer what you know. Every question has a default you can take in one click.')),
      h('button', { type: 'button', class: 'ag-btn is-ghost is-small', onclick: actions.reset }, icon('rotate-ccw', 14), 'Start over')),
    h('div', { class: 'ag-clarify-grid' },
      thread(s, state, actions, 'Answer here, or ask about the line…'),
      h('div', { class: 'ag-questions' },
        h('div', { class: 'ag-questions-head' },
          h('div', { class: 'ag-progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(s.asked.length), 'aria-valuenow': String(done), 'aria-label': 'Questions answered' },
            s.asked.map((q) => h('span', { class: q.answered ? 'is-done' : '' }))),
          h('span', { class: 'ag-progress-text' }, `${done} of ${s.asked.length} answered`),
          s.phrasedBy && h('span', { class: 'ag-chip is-quiet', title: s.phrasedBy === 'model' ? 'Worded by the model; chosen by code' : 'Worded by templates (no recording for this request on Mock)' }, s.phrasedBy === 'model' ? 'Worded by the model' : 'Template wording')),
        s.asked.map((q, i) => questionCard(q, i, state, actions)),
        open.length > 1 && h('button', { type: 'button', class: 'ag-btn is-ghost ag-take-all', disabled: state.busy, onclick: () => actions.answer(Object.fromEntries(open.map((q) => [q.id, { default: true }]))) },
          icon('zap', 15), `Take the default for the ${open.length} left`))));
}

/** One question: its control by kind, and the one-click default. */
function questionCard(q, index, state, actions) {
  if (q.answered) {
    return h('article', { class: 'ag-q is-answered', style: { '--i': index } },
      h('span', { class: 'ag-q-check' }, icon('check', 13)),
      h('div', {}, h('p', { class: 'ag-q-text' }, q.text), h('p', { class: 'ag-q-answer' }, labelOf(q, q.answer), q.by === 'default' && h('span', { class: 'ag-chip is-quiet' }, 'Default'))));
  }
  let value = null;
  const send = () => {
    if (value === null || value === '' || (typeof value === 'object' && value !== null && !Array.isArray(value) && !value.height)) return toast('Pick or type an answer first, or take the default', 'error');
    actions.answer({ [q.id]: value });
  };
  let control;
  if (q.kind === 'choice') {
    control = h('div', { class: 'ag-q-options', role: 'radiogroup', 'aria-label': q.text },
      q.options.map((o) => h('button', { type: 'button', role: 'radio', 'aria-checked': 'false', class: 'ag-option', title: o.hint ?? '',
        onclick: (e) => { actions.answer({ [q.id]: o.value }); e.currentTarget.setAttribute('aria-checked', 'true'); } }, o.label)));
  } else if (q.kind === 'boolean') {
    control = h('div', { class: 'ag-q-options' },
      [true, false].map((v) => h('button', { type: 'button', class: 'ag-option', onclick: () => actions.answer({ [q.id]: v }) }, v ? 'Yes' : 'No')));
  } else if (q.kind === 'size') {
    const field = (label, key) => h('label', { class: 'ag-field' }, h('span', {}, label),
      h('span', { class: 'ag-input-unit' }, h('input', { type: 'number', min: '10', max: '1200', step: '1', inputmode: 'numeric',
        oninput: (e) => { value = { ...(value ?? {}), [key]: e.target.value ? Number(e.target.value) / 1000 : undefined }; } }), h('span', {}, 'mm')));
    control = h('div', { class: 'ag-q-row' }, field('Height', 'height'), field('Width', 'width'), h('button', { type: 'button', class: 'ag-btn is-small', onclick: send }, 'Send'));
  } else {
    const isSteps = q.kind === 'steps';
    const input = h('input', { type: q.kind === 'number' ? 'number' : 'text', class: 'ag-input', placeholder: isSteps ? 'fill, cap, label, pack' : q.kind === 'number' ? (q.optional ? 'Leave empty for no limit' : '') : '',
      'aria-label': q.text, oninput: (e) => { value = isSteps ? e.target.value : e.target.value; },
      onkeydown: (e) => { if (e.key === 'Enter') send(); } });
    control = h('div', { class: 'ag-q-row' }, q.unit ? h('span', { class: 'ag-input-unit is-wide' }, input, h('span', {}, q.unit)) : input, h('button', { type: 'button', class: 'ag-btn is-small', onclick: send }, 'Send'));
  }
  return h('article', { class: 'ag-q', style: { '--i': index } },
    h('p', { class: 'ag-q-text' }, q.text),
    control,
    h('button', { type: 'button', class: 'ag-default', disabled: state.busy, onclick: () => actions.answer({ [q.id]: { default: true } }) },
      icon('corner-down-left', 14), h('span', {}, 'Use default'), h('strong', {}, q.defaultLabel)));
}

function labelOf(q, v) {
  if (q.kind === 'choice') return q.options.find((o) => o.value === v)?.label ?? String(v);
  if (q.kind === 'boolean') return v ? 'Yes' : 'No';
  if (q.kind === 'steps') return (Array.isArray(v) ? v : [v]).join(' → ');
  if (q.kind === 'size') return `${Math.round(v.height * 1000)} mm tall${v.width ? `, ${Math.round(v.width * 1000)} mm wide` : ''}`;
  if (v === null) return 'No limit';
  return q.unit ? `${v} ${q.unit}` : String(v);
}
