// The conversation with a composer, shared by the Clarifier, the Spec writer and the Analyst views.
import { h, icon, prose } from './dom.js';

const WHO = {
  clarifier: ['message-circle-question-mark', 'Clarifier'],
  specWriter: ['scroll-text', 'Spec writer'],
  analyst: ['chart-column', 'Analyst'],
};

/**
 * The conversation, with a composer. `items` are { from: 'you' | 'clarifier' | 'specWriter' | 'analyst', text }.
 * `suggestion` (Mock only) is the message the saved run recorded next: one click sends it.
 */
export function thread(items, state, { placeholder, onSend, typing = 'clarifier', suggestion = null, draftKey = 'draft' }) {
  const list = h('ol', { class: 'ag-thread-list' },
    items.map((m) => h('li', { class: `ag-msg from-${m.from}` },
      m.from !== 'you' && h('span', { class: 'ag-msg-who' }, icon(WHO[m.from]?.[0] ?? 'bot', 14), WHO[m.from]?.[1] ?? m.from),
      m.from === 'you' ? h('p', {}, m.text) : h('div', { class: 'ag-msg-body' }, prose(m.text)))),
    state.busy && h('li', { class: `ag-msg from-${typing} is-typing`, 'aria-label': 'Working' }, h('span'), h('span'), h('span'), h('em', {}, `${WHO[typing]?.[1] ?? 'The agent'} is thinking`)));
  const input = h('textarea', { rows: 1, maxlength: 4000, placeholder, 'aria-label': placeholder, value: state[draftKey] ?? '',
    oninput: (e) => { state[draftKey] = e.target.value; },
    onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } } });
  const send = () => {
    const text = input.value.trim();
    if (!text || state.busy) return;
    state[draftKey] = '';
    onSend(text);
  };
  queueMicrotask(() => { list.scrollTop = list.scrollHeight; });
  return h('div', { class: 'ag-thread' }, list,
    suggestion && !state.busy && h('button', { type: 'button', class: 'ag-suggest', title: 'Mock replays a saved conversation: this is what was written next in it', onclick: () => onSend(suggestion) },
      h('span', { class: 'ag-chip is-quiet' }, 'Saved run'), h('span', { class: 'ag-suggest-text' }, suggestion)),
    h('div', { class: 'ag-thread-compose' }, input, h('button', { type: 'button', class: 'ag-icon-btn', 'aria-label': 'Send', disabled: state.busy, onclick: send }, icon('send', 16))));
}
