// The "agent at work" views. readingView fills the page while the Clarifier reads a new
// description (or the Spec writer writes the first spec): what it was given, scanned; its steps
// lighting in turn; the agent's desk (a thinking network, what it is doing typed out, what it
// picked up from your words) or the spec's sections being written; a live clock.
// thinkingCard is the same signal in a smaller space, over the questions while answers are read.
import { h, icon } from './dom.js';
import { botHead } from './crew-view.js';

const READING_STEPS = [
  ['scan-text', 'Reading your description', 'The station, its product and the steps you named'],
  ['lightbulb', 'Thinking it through', 'What is settled, what is safe to assume, what is unclear'],
  ['message-circle-question-mark', 'Writing the questions', 'Only the ones that matter, each with a default'],
];

/** What the Clarifier is doing, typed out one line at a time on its desk. */
const DESK_LINES = [
  'Picturing the station from what you wrote…',
  'Which part moves first, and what moves it?',
  'Sizes, speeds and counts: given, or worth asking?',
  'Looking for anything that pulls two ways…',
  'Choosing defaults you can take in one click…',
  'Keeping the questions few, and only ones that matter.',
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

  const board = kind === 'brief'
    ? agentDesk(text)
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
      h('p', {}, rotatingLine(lines ?? ['Reading your answers', 'Fitting them into the brief', 'Looking for anything that conflicts', 'Deciding what is still open'])),
      h('div', { class: 'ag-work-bar is-inline', 'aria-hidden': 'true' }, h('span'))),
    liveClock(since));
}

// ---------- the agent's desk ----------

/** A small network that thinks: signals run along its links and its nodes light as they arrive. */
function thinkingNet() {
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const layers = [[30, 72, 114], [18, 54, 90, 126], [36, 72, 108], [54, 90], [72]];
  const xs = [28, 108, 188, 268, 340];
  const nodes = layers.map((ys, l) => ys.map((y) => ({ x: xs[l], y })));
  const svg = el('svg', { viewBox: '0 0 368 144', class: 'ag-net', 'aria-hidden': 'true' });
  let k = 0;
  for (let l = 0; l < nodes.length - 1; l += 1) {
    for (const a of nodes[l]) {
      for (const b of nodes[l + 1]) {
        if (Math.abs(a.y - b.y) > 66) continue;
        const d = `M${a.x} ${a.y} C${(a.x + b.x) / 2} ${a.y} ${(a.x + b.x) / 2} ${b.y} ${b.x} ${b.y}`;
        svg.append(el('path', { d, class: 'ag-net-link' }));
        svg.append(el('path', { d, class: 'ag-net-pulse', pathLength: 100, style: `--d:${((k * 0.37) % 2.6).toFixed(2)}s;--l:${l}` }));
        k += 1;
      }
    }
  }
  nodes.forEach((layer, l) => layer.forEach((n, i) => {
    svg.append(el('circle', { cx: n.x, cy: n.y, r: l === nodes.length - 1 ? 9 : 5, class: `ag-net-node${l === nodes.length - 1 ? ' is-out' : ''}`, style: `--d:${(l * 0.45 + i * 0.2).toFixed(2)}s` }));
  }));
  return svg;
}

/** Lines typed out one character at a time; the finished ones step up and fade. */
function typedLines(lines) {
  const done = h('ol', { class: 'ag-type-done' });
  const now = h('span', { class: 'ag-type-text' });
  const box = h('div', { class: 'ag-type', 'aria-hidden': 'true' }, done, h('p', { class: 'ag-type-now' }, h('span', { class: 'ag-type-arrow' }, '›'), now, h('i', { class: 'ag-caret' })));
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let line = 0;
  let at = 0;
  let wait = 0;
  const start = Date.now();
  const timer = setInterval(() => {
    if (!box.isConnected && Date.now() - start > 1500) return clearInterval(timer);
    if (wait > 0) { wait -= 1; return undefined; }
    const text = lines[line % lines.length];
    if (reduced) at = text.length;
    else at += 1;
    now.textContent = text.slice(0, at);
    if (at >= text.length) {
      // Hold the finished line a moment, then file it above and start the next.
      if (!box.dataset.hold) { box.dataset.hold = '1'; wait = 30; return undefined; }
      delete box.dataset.hold;
      done.append(h('li', {}, icon('check', 12), text));
      while (done.children.length > 3) done.firstElementChild.remove();
      line += 1;
      at = 0;
      now.textContent = '';
    }
    return undefined;
  }, 32);
  return box;
}

const THINGS = ['six-axis arm', '6-axis arm', 'scara', 'gantry', 'cobot', 'robot', 'arm', 'conveyor', 'belt', 'turntable', 'press', 'camera', 'vision', 'label', 'printer',
  'feeder', 'gripper', 'vacuum cup', 'pallet', 'fixture', 'screwdriver', 'screws', 'bearing', 'shaft', 'carton', 'box', 'bottle', 'tray', 'pusher', 'chute', 'laser', 'stop pin',
  'agv', 'buffer', 'operator', 'panel'];

/** What the description names that the station hangs on: its sizes, its times and its machines. */
export function noticed(text) {
  const words = String(text ?? '');
  const found = [];
  const seen = new Set();
  const add = (label, kind) => {
    const key = label.toLowerCase();
    if (seen.has(key) || found.length >= 9) return;
    seen.add(key);
    found.push({ label, kind });
  };
  // Sizes given as a × b (× c) first, so their numbers are not picked again one by one.
  const used = [];
  for (const m of words.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:mm|cm|m)?\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(?:mm|cm|m)?(?:\s*[x×]\s*(\d+(?:[.,]\d+)?))?\s*(mm|cm|m)(?![a-z])/gi)) {
    used.push([m.index, m.index + m[0].length]);
    add(`${[m[1], m[2], m[3]].filter(Boolean).join(' × ')} ${m[4].toLowerCase()}`, 'size');
  }
  for (const m of words.matchAll(/(\d+(?:[.,]\d+)?)\s*(mm|cm|m|kg|%|s|secs?|seconds?|min(?:utes?)?|per hour|an hour)(?![a-z])/gi)) {
    if (used.some(([a, b]) => m.index >= a && m.index < b)) continue;
    const unit = m[2].toLowerCase();
    const time = /^(s|secs?|seconds?|min|minutes?|per hour|an hour)$/.test(unit);
    add(`${m[1]}${unit === '%' ? '' : ' '}${unit.replace(/^secs?$|^seconds?$/, 's').replace(/^minutes?$/, 'min')}`, time ? 'time' : 'size');
  }
  const lower = words.toLowerCase();
  const taken = [];
  for (const thing of THINGS) {
    const at = lower.search(new RegExp(`\\b${thing.replace(/[-]/g, '[- ]')}s?\\b`));
    if (at < 0 || taken.some(([a, b]) => at >= a && at < b)) continue;
    taken.push([at, at + thing.length]);
    add(thing === '6-axis arm' ? 'six-axis arm' : thing, 'thing');
  }
  return found;
}

/** The right side of the brief's working view: the agent's desk while it reads. */
function agentDesk(text) {
  const picked = noticed(text);
  const ICON = { time: 'timer', size: 'ruler', thing: 'box' };
  return h('div', { class: 'ag-work-board ag-desk' },
    h('header', {}, h('strong', {}, 'At work'), h('span', { class: 'ag-desk-live' }, h('i'), 'thinking')),
    h('div', { class: 'ag-desk-net' }, thinkingNet(), h('span', { class: 'ag-desk-glow' })),
    typedLines(DESK_LINES),
    picked.length > 0 && h('div', { class: 'ag-desk-picked' },
      h('small', {}, 'Picked up from your words'),
      h('ul', {}, picked.map((p, i) => h('li', { class: `is-${p.kind}`, style: { '--i': i } }, icon(ICON[p.kind], 12), p.label)))));
}
