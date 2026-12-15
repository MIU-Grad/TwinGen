// The "agent at work" views. readingView fills the page while the Clarifier reads a new
// description (or the Spec writer writes the first spec), with a live clock.
//   Brief: what you wrote, with its sizes, times and machines highlighted; what the Clarifier
//   does (a plain list, not a fake progress); who is working and how long it usually takes; and
//   the Clarifier bot at its desk, a cartoon of its job: reading, then dealing out blank question
//   cards where your questions will appear. Nothing here claims to show the model's inside.
//   Spec: the steps lighting in turn and the spec's sections being written.
// thinkingCard is the same signal in a smaller space, over the questions while answers are read.
import { h, icon } from './dom.js';
import { botHead } from './crew-view.js';

/** What the Clarifier does with a new description (CLARIFIER.md): a description, not a progress bar. */
const CLARIFIER_DOES = [
  ['scan-text', 'Reads your description against its checklist', 'Everything a station needs: the product, the steps, the machines, the space, the speed'],
  ['message-circle-question-mark', 'Asks only what is still open', 'At most 10 questions, and none about what you already said'],
  ['sparkles', 'Suggests an answer for each', 'Take it in one click; anything it assumes is marked for you to check'],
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

/**
 * The full-page working view. `kind` 'brief' shows the topics being checked; 'spec' shows the
 * spec's sections being written.
 */
export function readingView(text, {
  title = 'Reading your brief',
  lede = 'The Clarifier is working out the few questions that matter.',
  steps: list = [],
  every = 1100,
  since = null,
  kind = 'brief',
  who = null,
  status = null,
} = {}) {
  if (kind === 'brief') return briefWorkView(text, { title, lede, since, who });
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

  const board = h('div', { class: 'ag-work-board' },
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
        text ? h('article', { class: 'ag-work-given' }, h('header', {}, icon('scan-text', 14), 'What you wrote'), markedText(text)) : null,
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
      h('p', {}, rotatingLine(lines ?? ['Reading your answers', 'Fitting them into the brief', 'Looking for anything that conflicts', 'Deciding what is still open'])),
      h('div', { class: 'ag-work-bar is-inline', 'aria-hidden': 'true' }, h('span'))),
    liveClock(since));
}

// ---------- the brief's working view ----------

const THINGS = ['six-axis arm', '6-axis arm', 'scara', 'gantry', 'cobot', 'robot', 'arm', 'conveyor', 'belt', 'turntable', 'press', 'camera', 'vision', 'label', 'printer',
  'feeder', 'gripper', 'vacuum cup', 'pallet', 'fixture', 'screwdriver', 'screws', 'bearing', 'shaft', 'carton', 'box', 'bottle', 'tray', 'pusher', 'chute', 'laser', 'stop pin',
  'agv', 'buffer', 'operator', 'panel'];

/**
 * The sizes, times and machines a description names, as { start, end, kind } over the text
 * (kind 'size' | 'time' | 'thing'), in order and never overlapping. Found by plain matching in the
 * page, so the page says so: it marks your words, it doesn't claim the agent picked them.
 */
export function highlights(text) {
  const words = String(text ?? '');
  const found = [];
  const free = (start, end) => !found.some((f) => start < f.end && end > f.start);
  const add = (start, end, kind) => { if (free(start, end)) found.push({ start, end, kind }); };
  for (const m of words.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:mm|cm|m)?\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(?:mm|cm|m)?(?:\s*[x×]\s*(\d+(?:[.,]\d+)?))?\s*(mm|cm|m)(?![a-z])/gi)) add(m.index, m.index + m[0].length, 'size');
  for (const m of words.matchAll(/(\d+(?:[.,]\d+)?)\s*(mm|cm|m|kg|%|s|secs?|seconds?|min(?:utes?)?|per hour|an hour)(?![a-z])/gi)) {
    add(m.index, m.index + m[0].length, /^(mm|cm|m|kg|%)$/i.test(m[2]) ? 'size' : 'time');
  }
  const lower = words.toLowerCase();
  for (const thing of THINGS) {
    for (const m of lower.matchAll(new RegExp(`\\b${thing.replace(/-/g, '[- ]')}s?\\b`, 'g'))) add(m.index, m.index + m[0].length, 'thing');
  }
  return found.sort((a, b) => a.start - b.start);
}

/** The description with its highlights as <mark>s, the scan passing over it. */
function markedText(text) {
  const words = String(text).trim();
  const parts = [];
  let at = 0;
  highlights(words).forEach((m, i) => {
    if (m.start > at) parts.push(words.slice(at, m.start));
    parts.push(h('mark', { class: `is-${m.kind}`, style: { '--i': i } }, words.slice(m.start, m.end)));
    at = m.end;
  });
  parts.push(words.slice(at));
  return h('div', { class: 'ag-scan' }, h('p', { class: 'ag-scan-text is-marked' }, parts), h('span', { class: 'ag-scan-beam' }));
}

/** Who is working: the Clarifier on its model and plan, or replaying a saved run; and how long it takes. */
function whoIsWorking(who) {
  const mock = who?.runsOn === 'mock';
  return h('dl', { class: 'ag-who' },
    h('div', {}, h('dt', {}, 'Working'), h('dd', {}, icon('message-circle-question-mark', 14), 'Clarifier',
      h('span', { class: `ag-chip ${mock ? 'is-warn' : 'is-quiet'}` }, mock ? `Mock: “${who.mockName ?? 'saved run'}”` : `${who?.modelName ?? 'Claude'}${who?.runsOn === 'subscription' ? ', on your plan' : ''}`))),
    h('div', {}, h('dt', {}, 'Usually'), h('dd', {}, icon('clock', 14), mock ? 'A replay answers in a second or two' : 'The first reply takes 20 to 50 seconds')));
}

/**
 * The Clarifier at its desk, a cartoon of what it does: it reads (its eyes sweep), a thought comes
 * (the bubble fills, a "?" pops) and a blank question card is dealt onto the deck, three in turn,
 * then the deck clears. The cards are blanks: your questions appear when it replies.
 */
function clarifierDesk() {
  const card = (i) => h('div', { class: `ag-deal-card is-${i + 1}` },
    h('span', { class: 'ag-deal-q' }, `Q${i + 1}`),
    h('span', { class: 'ag-deal-line' }), h('span', { class: 'ag-deal-line is-short' }),
    h('span', { class: 'ag-deal-pill' }, icon('sparkles', 10), h('i')));
  return h('div', { class: 'ag-desk-stage', 'aria-hidden': 'true' },
    h('div', { class: 'ag-desk-bot' },
      h('span', { class: 'ag-orb-ring' }), h('span', { class: 'ag-orb-ring is-2' }),
      botHead('spec', 'is-large'),
      h('span', { class: 'ag-desk-paper' }, h('i'), h('i'), h('i'))),
    h('div', { class: 'ag-bubble' },
      h('span', { class: 'ag-bubble-trail is-1' }), h('span', { class: 'ag-bubble-trail is-2' }),
      h('span', { class: 'ag-bubble-body' }, h('span', { class: 'ag-bubble-dots' }, h('i'), h('i'), h('i')), h('b', {}, '?'))),
    h('div', { class: 'ag-deal' }, [0, 1, 2].map(card)));
}

/** The brief's full-page working view, while the Clarifier reads a new description. */
function briefWorkView(text, { title, lede, since, who }) {
  const marked = text ? highlights(text) : [];
  const kinds = ['size', 'time', 'thing'].filter((k) => marked.some((m) => m.kind === k));
  const KIND = { size: 'Sizes', time: 'Times', thing: 'Machines and parts' };
  return h('section', { class: 'ag-work is-brief', 'aria-busy': 'true', 'aria-live': 'polite' },
    h('header', { class: 'ag-work-head' },
      agentOrb('spec', 'is-big'),
      h('div', {},
        h('h1', {}, title),
        h('p', { class: 'ag-lede' }, lede),
        h('p', { class: 'ag-work-status' }, h('span', { class: 'ag-live-dot' }), 'Waiting for its first reply', liveClock(since)))),
    h('div', { class: 'ag-work-grid' },
      h('div', { class: 'ag-work-side' },
        text ? h('article', { class: 'ag-work-given' },
          h('header', {}, icon('scan-text', 14), 'What you wrote'),
          markedText(text),
          kinds.length > 0 && h('footer', { class: 'ag-mark-key' }, h('span', {}, 'Highlighted in your words:'), kinds.map((k) => h('span', { class: `is-${k}` }, h('i'), KIND[k])))) : null,
        h('article', { class: 'ag-work-plan' },
          h('header', { class: 'ag-does-head' }, 'What the Clarifier does'),
          h('ul', { class: 'ag-does' }, CLARIFIER_DOES.map(([ic, name, line]) => h('li', {}, h('span', { class: 'ag-work-mark' }, icon(ic, 15)), h('div', {}, h('strong', {}, name), h('small', {}, line))))))),
      h('div', { class: 'ag-work-board ag-desk' },
        h('header', {}, h('strong', {}, 'At work'), h('span', { class: 'ag-desk-live' }, h('i'), 'reading')),
        clarifierDesk(),
        h('p', { class: 'ag-desk-caption' }, 'Your questions will appear here, each with a suggested answer.'),
        whoIsWorking(who))),
    h('div', { class: 'ag-work-bar', 'aria-hidden': 'true' }, h('span')));
}
