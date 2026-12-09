// The conversation with a composer, shared by the Clarifier and the Spec writer views.
import { h, icon } from './dom.js';

/** The conversation, with a composer. Shared by the Clarifier and the Spec writer. */
export function thread(s, state, actions, placeholder) {
  const list = h('ol', { class: 'ag-thread-list' },
    s.thread.map((m) => h('li', { class: `ag-msg from-${m.from}` },
      m.from !== 'you' && h('span', { class: 'ag-msg-who' }, icon(m.from === 'clarifier' ? 'message-circle-question-mark' : 'scroll-text', 14), m.from === 'clarifier' ? 'Clarifier' : 'Spec writer'),
      h('p', {}, m.text))),
    state.busy && h('li', { class: 'ag-msg from-clarifier is-typing', 'aria-label': 'Working' }, h('span'), h('span'), h('span')));
  const input = h('textarea', { rows: 1, maxlength: 2000, placeholder, 'aria-label': placeholder,
    onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } } });
  const send = () => {
    const text = input.value.trim();
    if (text) actions.say(text);
  };
  queueMicrotask(() => { list.scrollTop = list.scrollHeight; });
  return h('div', { class: 'ag-thread' }, list,
    h('div', { class: 'ag-thread-compose' }, input, h('button', { type: 'button', class: 'ag-icon-btn', 'aria-label': 'Send', disabled: state.busy, onclick: send }, icon('send', 16))));
}
