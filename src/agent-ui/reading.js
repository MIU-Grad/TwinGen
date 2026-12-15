// The "agent at work" views. readingView fills the page while the Clarifier reads a new
// description (or the Spec writer writes the first spec): what it was given, scanned; its steps
// lighting in turn; the 17 topics (or the spec's sections) being gone through; a live clock.
// thinkingCard is the same signal in a smaller space, over the questions while answers are read.
import { h, icon } from './dom.js';
import { botHead } from './crew-view.js';

/** The checklist's topics (D33), for the moment before the server has sent their titles. */
const TOPICS = ['What the station does', 'The product', 'Parts handled here', 'Where parts wait', 'Colours and materials', 'Operations, in order',
  'What does the work', 'Tools', 'How the product moves', 'Panel, lights and signs', 'Floor space', 'Speed', 'Different paths', 'Neighbours',
  'What it is judged by', 'What must be right', 'Variation and breakdowns'];

const READING_STEPS = [
  ['scan-text', 'Reading your description', 'The station, its product and the steps you named'],
  ['list-checks', 'Going through the 17 topics', 'Settled by you, safe to assume, or still open'],
  ['message-circle-question-mark', 'Writing the questions', 'Each with a default you can take'],
];

/** Seconds since `since`, kept up to date while the element is on the page. */
function liveClock(since) {
  const el = h('span', { class: 'ag-clock', 'aria-hidden': 'true' }, '0:00');
  const start = since ?? Date.now();
  const tick = () => {
    const s = Math.max(0, Math.floor((Date.now() - start) / 1000));
    el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  tick();
  const timer = setInterval(() => (el.isConnected || Date.now() - start < 1500 ? tick() : clearInterval(timer)), 1000);
  return el;
}

/** One line that changes every few seconds, so a long wait never looks frozen. */
function rotatingLine(lines, every = 2800) {
  const el = h('span', { class: 'ag-rotate' }, lines[0]);
  let at = 0;
  const start = Date.now();
  const timer = setInterval(() => {
    if (!el.isConnected && Date.now() - start > 1500) return clearInterval(timer);
    at = (at + 1) % lines.length;
    el.classList.remove('is-in');
    void el.offsetWidth;
    el.textContent = lines[at];
    el.classList.add('is-in');
  }, every);
  return el;
}

/** The agent's mark: its bot inside two slow rings, the signal that it is working. */
export const agentOrb = (kind = 'spec', size = '') => h('span', { class: `ag-orb ${size}`.trim(), 'aria-hidden': 'true' },
  h('span', { class: 'ag-orb-ring' }), h('span', { class: 'ag-orb-ring is-2' }), botHead(kind, 'is-small'));

/** The text the agent was given, word by word, so a scan can pass over it. */
function scannedText(text) {
  const words = String(text).trim().split(/\s+/).slice(0, 140);
  return h('div', { class: 'ag-scan' },
    h('p', { class: 'ag-scan-text' }, words.map((w, i) => [h('span', { style: { '--w': i } }, w), ' '])),
    h('span', { class: 'ag-scan-beam' }));
}

/**
 * The full-page working view. `kind` 'brief' shows the topics being checked; 'spec' shows the
 * spec's sections being written.
 */
export function readingView(text, {
  title = 'Reading your brief',
  lede = 'The Clarifier is working out the few questions that matter.',
  steps: list = READING_STEPS,
  every = 1100,
  since = null,
  topics = null,
  kind = 'brief',
  status = ['Matching your words to the checklist', 'Checking sizes, speeds and parts', 'Finding what is still unclear', 'Picking safe defaults'],
} = {}) {
  const steps = h('ol', { class: 'ag-work-steps' }, list.map(([ic, name, line], i) => h('li', { class: i === 0 ? 'is-now' : '', style: { '--i': i } },
    h('span', { class: 'ag-work-mark' }, icon(ic, 15)), h('div', {}, h('strong', {}, name), h('small', {}, line)))));
  // The steps light in turn while the answer is on its way; the last one waits for it.
  const items = [...steps.children];
  let at = 0;
  const timer = setInterval(() => {
    if (!steps.isConnected || at >= items.length - 1) return clearInterval(timer);
    items[at].className = 'is-done';
    items[at].querySelector('.ag-work-mark').replaceChildren(icon('check', 14));
    at += 1;
    items[at].className = 'is-now';
  }, every);

  const names = topics?.length ? topics : TOPICS;
  const board = kind === 'brief'
    ? h('div', { class: 'ag-work-board' },
      h('header', {}, h('strong', {}, 'The checklist'), h('span', {}, `${names.length} topics`)),
      h('ol', { class: 'ag-topic-scan', style: { '--n': names.length } }, names.map((name, i) => h('li', { style: { '--i': i } }, h('span', { class: 'ag-topic-tick' }, icon('check', 11)), name))))
    : h('div', { class: 'ag-work-board' },
      h('header', {}, h('strong', {}, 'The station spec'), h('span', {}, 'being written')),
      h('div', { class: 'ag-doc-skel' }, [['layout-grid', 'Layout'], ['wrench', 'Equipment'], ['workflow', 'Process'], ['shield-check', 'Acceptance criteria']].map(([ic, name], i) =>
        h('div', { class: 'ag-doc-row', style: { '--i': i } }, h('span', { class: 'ag-doc-icon' }, icon(ic, 15)), h('div', {}, h('strong', {}, name),
          h('span', { class: 'ag-doc-line' }), h('span', { class: 'ag-doc-line is-short' }))))));

  return h('section', { class: `ag-work is-${kind}`, 'aria-busy': 'true', 'aria-live': 'polite' },
    h('header', { class: 'ag-work-head' },
      agentOrb('spec', 'is-big'),
      h('div', {},
        h('h1', {}, title),
        h('p', { class: 'ag-lede' }, lede),
        h('p', { class: 'ag-work-status' }, h('span', { class: 'ag-live-dot' }), rotatingLine(status), liveClock(since)))),
    h('div', { class: 'ag-work-grid' },
      h('div', { class: 'ag-work-side' },
        text ? h('article', { class: 'ag-work-given' }, h('header', {}, icon('scan-text', 14), 'What you wrote'), scannedText(text)) : null,
        h('article', { class: 'ag-work-plan' }, steps)),
      board),
    h('div', { class: 'ag-work-bar', 'aria-hidden': 'true' }, h('span')));
}

/** The same signal in a card: the agent is reading what you sent. */
export function thinkingCard({ who = 'The Clarifier', title, lines, since = null }) {
  return h('article', { class: 'ag-thinking', role: 'status', 'aria-live': 'polite' },
    agentOrb('spec'),
    h('div', { class: 'ag-thinking-body' },
      h('strong', {}, title ?? `${who} is thinking`),
      h('p', {}, rotatingLine(lines ?? ['Reading your answers', 'Checking them against the 17 topics', 'Looking for anything that conflicts', 'Deciding what is still open'])),
      h('div', { class: 'ag-work-bar is-inline', 'aria-hidden': 'true' }, h('span'))),
    liveClock(since));
}
