// The "working" view: an agent at work on what you sent, its steps lighting in turn while the
// answer is on its way. Used while the Clarifier reads a description and the Spec writer writes.
import { h, icon } from './dom.js';
import { botHead } from './crew-view.js';

/** While the Clarifier reads a new description: what it is doing, and the questions taking shape. */
const READING_STEPS = [
  ['scan-text', 'Reading your description', 'The station, its product and the steps you named'],
  ['list-checks', 'Going through the 17 topics', 'Settled by you, safe to assume, or still open'],
  ['message-circle-question-mark', 'Writing the questions', 'Each with a default you can take'],
];
export function readingView(text, { title = 'Reading your brief', lede = 'The Clarifier is working out the few questions that matter.', steps: list = READING_STEPS, every = 1100 } = {}) {
  const steps = h('ol', { class: 'ag-reading-steps' }, list.map(([ic, name, line], i) => h('li', { class: i === 0 ? 'is-now' : '', style: { '--i': i } },
    h('span', { class: 'ag-reading-mark' }, icon(ic, 15)), h('div', {}, h('strong', {}, name), h('small', {}, line)))));
  // The steps light in turn while the answer is on its way; the last one waits for it.
  const items = [...steps.children];
  let at = 0;
  const timer = setInterval(() => {
    if (!steps.isConnected || at >= items.length - 1) return clearInterval(timer);
    items[at].className = 'is-done';
    items[at].querySelector('.ag-reading-mark').replaceChildren(icon('check', 14));
    at += 1;
    items[at].className = 'is-now';
  }, every);
  return h('section', { class: 'ag-reading', 'aria-busy': 'true', 'aria-live': 'polite' },
    h('header', { class: 'ag-clarify-head' },
      h('div', {}, h('h1', {}, title), h('p', { class: 'ag-lede' }, lede))),
    h('div', { class: 'ag-clarify-grid' },
      h('div', { class: 'ag-reading-side' },
        text && h('blockquote', { class: 'ag-reading-quote' }, text),
        h('div', { class: 'ag-reading-bot' }, botHead('spec'), steps)),
      h('div', { class: 'ag-reading-cards', 'aria-hidden': 'true' },
        [0, 1, 2].map((i) => h('div', { class: 'ag-reading-card', style: { '--i': i } },
          h('span', { class: 'ag-skel ag-skel-q' }),
          h('div', { class: 'ag-reading-chips' }, [0, 1, 2, 3].map(() => h('span', { class: 'ag-skel ag-skel-chip' }))))))));
}

