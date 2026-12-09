// The Station Builder page: a four-step wizard. 1 Crew (meet the crew, choose what they run on),
// 2 Brief (describe the line, answer the Clarifier), 3 Documents (the spec, approved there) and
// 4 Build (the Builder, phase by phase). Hash routes #/crew, #/brief, #/documents, #/build; a step
// opens once the one before it is done. Everything the page knows comes from /api/*.
import './agent.css';
import { api, money } from './api.js';
import { h, icon, hydrateIcons } from './dom.js';
import { renderCrew } from './crew-view.js';
import { renderNew } from './new-view.js';

export const STEPS = [
  { id: 'crew', short: 'Crew', title: 'Meet the crew' },
  { id: 'brief', short: 'Brief', title: 'Brief' },
  { id: 'documents', short: 'Documents', title: 'Documents' },
  { id: 'build', short: 'Build', title: 'Build' },
];
/** Why a step is still closed, shown on its Next button. */
const LOCKED = { documents: 'Finish the brief first', build: 'Approve the documents first' };
const REACH_KEY = 'twingen.agent.reach';
const BUILT_KEY = 'twingen.agent.builtLine';

const main = document.getElementById('agent');
const stepper = document.querySelector('[data-stepper]');
const footer = document.querySelector('[data-stepfoot]');
let current = 0;
/** A step's own Back / Next, for a walkthrough inside it: { prev, next, pips }. Reset on every route. */
let nav = null;
export function setNav(n) {
  nav = n;
  paintChrome();
}

/** How far the work has got, as a step number (2 to 4): the Brief is always open. */
const reach = () => Math.min(4, Math.max(2, Number(localStorage.getItem(REACH_KEY)) || 2));

/** The twin's address for the line just built (its full-line scene), or the plain twin. */
export const twinHref = () => {
  const line = localStorage.getItem(BUILT_KEY);
  return line ? `/?scene=${encodeURIComponent(line)}` : '/';
};

/** The line the last build wrote (its id is its full-line scene's id), or null. */
export function setBuiltLine(id) {
  if ((localStorage.getItem(BUILT_KEY) || null) === (id || null)) return;
  if (id) localStorage.setItem(BUILT_KEY, id);
  else localStorage.removeItem(BUILT_KEY);
  paintChrome();
}

export function setReach(n) {
  if (n === reach() && localStorage.getItem(REACH_KEY)) return;
  localStorage.setItem(REACH_KEY, String(Math.min(4, Math.max(2, n))));
  paintChrome();
}

export const goTo = (id) => { location.hash = `#/${id}`; };

export async function refreshSpend() {
  const el = document.querySelector('[data-spend]');
  try {
    const s = await api('/llm/status');
    // OpenAI credit left when .env gives the balance; otherwise what is left of the total spending cap.
    if (s.credit) {
      el.replaceChildren(h('span', { class: 'ag-spend-label' }, 'OpenAI credit'), h('strong', {}, money(s.credit.left)), h('span', { class: 'ag-spend-cap' }, 'left'));
      el.title = `${money(s.credit.balance)} on the billing page${s.credit.asOf ? ` on ${new Date(s.credit.asOf).toLocaleString()}` : ''}, less ${money(s.credit.spent)} spent here since. Billing page has the exact figure.`;
    } else {
      el.replaceChildren(h('span', { class: 'ag-spend-label' }, 'Budget'), h('strong', {}, money(s.remaining.total)), h('span', { class: 'ag-spend-cap' }, `left of ${money(s.caps.total)}`));
      el.title = 'What is left of the total spending cap. Add OPENAI_CREDIT_BALANCE to .env to show your OpenAI credit instead.';
    }
    el.hidden = false;
  } catch {
    el.hidden = true;
  }
}

function paintChrome() {
  const open = reach();
  stepper.replaceChildren(...STEPS.flatMap((s, i) => {
    const state = i < current ? 'done' : i === current ? 'current' : 'todo';
    const reachable = i + 1 <= open;
    const inner = [h('span', { class: 'ag-stepper-dot' }, state === 'done' ? icon('check', 12) : String(i + 1)), h('span', { class: 'ag-stepper-label' }, s.short)];
    const item = reachable
      ? h('a', { class: `ag-stepper-item is-${state}`, href: `#/${s.id}`, 'aria-current': state === 'current' ? 'step' : null }, inner)
      : h('span', { class: `ag-stepper-item is-${state} is-locked`, 'aria-disabled': 'true', title: LOCKED[s.id] }, inner);
    return i < STEPS.length - 1 ? [item, h('span', { class: `ag-stepper-bar${i < current ? ' is-done' : ''}`, 'aria-hidden': 'true' })] : [item];
  }));

  const prev = STEPS[current - 1];
  const next = STEPS[current + 1];
  const nextOpen = next && current + 2 <= open;
  const own = (b, kind) => h('button', { type: 'button', class: `ag-btn ${kind}`, onclick: b.onClick },
    kind === 'is-ghost' && icon('arrow-left', 16), b.label, kind === 'is-primary' && icon('arrow-right', 16));
  const pips = nav?.pips && h('div', { class: 'ag-pips', role: 'tablist', 'aria-label': 'Walkthrough' },
    nav.pips.labels.map((label, i) => h('button', { type: 'button', role: 'tab', class: `ag-pip${i === nav.pips.at ? ' is-current' : i < nav.pips.at ? ' is-done' : ''}`,
      'aria-selected': String(i === nav.pips.at), 'aria-label': label, title: label, onclick: () => nav.pips.onPick(i) })));
  footer.replaceChildren(h('div', { class: 'ag-stepfoot-inner' },
    nav?.prev ? own(nav.prev, 'is-ghost') : prev ? h('a', { class: 'ag-btn is-ghost', href: `#/${prev.id}` }, icon('arrow-left', 16), prev.short) : h('span'),
    pips || h('span', { class: 'ag-stepfoot-count' }, `Step ${current + 1} of ${STEPS.length}`),
    nav?.next
      ? own(nav.next, 'is-primary')
      : next
      ? nextOpen
        ? h('a', { class: 'ag-btn is-primary', href: `#/${next.id}` }, `Next: ${next.short}`, icon('arrow-right', 16))
        : h('span', { class: 'ag-stepfoot-locked' }, h('small', {}, LOCKED[next.id]), h('button', { type: 'button', class: 'ag-btn is-primary', disabled: true }, `Next: ${next.short}`, icon('arrow-right', 16)))
      : localStorage.getItem(BUILT_KEY)
      ? h('a', { class: 'ag-btn is-primary', href: twinHref() }, icon('play', 16), 'Open the line in the twin')
      : h('span', { class: 'ag-stepfoot-locked' }, h('small', {}, 'Build the line first'), h('button', { type: 'button', class: 'ag-btn is-primary', disabled: true }, icon('play', 16), 'Open the line in the twin'))));
}

async function route() {
  let id = location.hash.match(/^#\/(\w+)/)?.[1] ?? 'crew';
  if (id === 'new') id = 'brief'; // the old New station link
  let index = STEPS.findIndex((s) => s.id === id);
  if (index < 0) index = 0;
  if (index + 1 > reach()) index = reach() - 1; // a closed step opens the furthest open one
  if (`#/${STEPS[index].id}` !== location.hash) history.replaceState(null, '', `#/${STEPS[index].id}`);
  current = index;
  const step = STEPS[index];
  document.title = `${step.title} · TwinGen Station Builder`;
  main.dataset.view = step.id;
  nav = null;
  paintChrome();
  main.replaceChildren();
  main.classList.remove('is-entering');
  void main.offsetWidth; // restart the enter animation
  main.classList.add('is-entering');
  window.scrollTo({ top: 0 });
  if (step.id === 'crew') await renderCrew(main, { refreshSpend, setNav });
  else await renderNew(main, { refreshSpend, step: step.id, setReach, goTo, setBuiltLine });
}

hydrateIcons();
window.addEventListener('hashchange', route);
route();
refreshSpend();
