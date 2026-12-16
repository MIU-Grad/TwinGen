// The Station Builder page: a five-step wizard. 1 Crew (meet the crew, choose what they run on),
// 2 Brief (describe the station, answer the Clarifier), 3 Documents (the spec, approved there),
// 4 Build (the Builder in its sandbox, the automatic checks, the visual review) and 5 Simulation
// (a line's SimPy model over many shifts: KPIs, what-ifs, the Analyst; simulation crew batch 7).
// Hash routes #/crew, #/brief, #/documents, #/build, #/simulation; a step opens once the one
// before it is done (Simulation: once the Sim validator accepts the line's model). Everything
// the page knows comes from the agent server (npm run agent) under /agent-api.
import './agent.css';
import { api, money } from './api.js';
import { h, icon, hydrateIcons } from './dom.js';
import { renderCrew } from './crew-view.js';
import { leaveNew, renderNew } from './new-view.js';
import { emblem } from './brand.js';
import { spotlight } from './spotlight.js';
import { crewConsole } from './controls.js';

export const STEPS = [
  { id: 'crew', short: 'Crew', title: 'Meet the crew' },
  { id: 'brief', short: 'Brief', title: 'Brief' },
  { id: 'documents', short: 'Documents', title: 'Documents' },
  { id: 'build', short: 'Build', title: 'Build' },
  { id: 'simulation', short: 'Simulation', title: 'Simulation' },
];
/** Why a step is still closed, shown on its Next button. */
const LOCKED = { documents: 'Finish the brief first', build: 'Approve the documents first', simulation: 'Model the line first' };
const REACH_KEY = 'twingen.agent.reach';
const BUILT_KEY = 'twingen.agent.builtStation';

const main = document.getElementById('agent');
const stepsLeft = document.querySelector('[data-steps-left]');
const stepsRight = document.querySelector('[data-steps-right]');
const hub = document.querySelector('[data-hub]');
const footer = document.querySelector('[data-stepfoot]');
let current = 0;
/** A step's own Back / Next, for a walkthrough inside it: { prev, next, pips }. Reset on every route. */
let nav = null;
export function setNav(n) {
  nav = n;
  paintChrome();
}

/** How far the work has got, as a step number (2 to 5): the Brief is always open. */
const reach = () => Math.min(STEPS.length, Math.max(2, Number(localStorage.getItem(REACH_KEY)) || 2));

/** The twin's address for the station just built, or the plain twin. */
export const twinHref = () => {
  const line = localStorage.getItem(BUILT_KEY);
  return line ? `/?scene=${encodeURIComponent(line)}` : '/';
};

/** The station the last build wrote (its folder name is its scene id), or null. */
export function setBuiltLine(id) {
  if ((localStorage.getItem(BUILT_KEY) || null) === (id || null)) return;
  if (id) localStorage.setItem(BUILT_KEY, id);
  else localStorage.removeItem(BUILT_KEY);
  paintChrome();
}

export function setReach(n) {
  if (n === reach() && localStorage.getItem(REACH_KEY)) return;
  const before = reach();
  localStorage.setItem(REACH_KEY, String(Math.min(STEPS.length, Math.max(2, n))));
  paintChrome();
  if (reach() > before) celebrate(reach() - 1);
}

/** A step just opened: the emblem sends out a ring and the step lights up. */
function celebrate(index) {
  hub.classList.remove('is-levelup');
  void hub.offsetWidth;
  hub.classList.add('is-levelup');
  setTimeout(() => hub.classList.remove('is-levelup'), 1600);
  justOpened = { id: STEPS[index]?.id, until: Date.now() + 2600 };
  paintChrome();
}
let justOpened = null;

export const goTo = (id) => { location.hash = `#/${id}`; };

export async function refreshSpend() {
  const el = document.querySelector('[data-spend]');
  try {
    const { spent } = await api('/crew');
    // Every run on this machine, at API prices (D17). On the subscription nothing is billed per token.
    el.replaceChildren(h('span', { class: 'ag-spend-label' }, 'Spent'), h('strong', {}, money(spent.totalUsd)), h('span', { class: 'ag-spend-cap' }, 'at API prices'));
    el.title = 'Every agent run on this machine, its tokens priced at the API rates. On the subscription nothing is billed per token.';
    el.hidden = false;
  } catch {
    el.hidden = true;
  }
}

function paintChrome() {
  const open = reach();
  // The steps sit around the emblem, two before it and three after; the rail between Brief and
  // Documents runs into it.
  const item = (s, i) => {
    const state = i < current ? 'done' : i === current ? 'current' : 'todo';
    const reachable = i + 1 <= open;
    const inner = [h('span', { class: 'ag-stepper-dot' }, state === 'done' ? icon('check', 12) : String(i + 1)), h('span', { class: 'ag-stepper-label' }, s.short)];
    const fresh = justOpened?.id === s.id && Date.now() < justOpened.until ? ' is-opened' : '';
    return reachable
      ? h('a', { class: `ag-stepper-item is-${state}${fresh}`, href: `#/${s.id}`, 'data-step': s.id, 'aria-current': state === 'current' ? 'step' : null }, inner)
      : h('span', { class: `ag-stepper-item is-${state} is-locked`, 'data-step': s.id, 'aria-disabled': 'true', title: LOCKED[s.id] }, inner);
  };
  const bar = (i, extra = '') => h('span', { class: `ag-stepper-bar${extra}${i < current ? ' is-done' : ''}`, 'aria-hidden': 'true' });
  stepsLeft.replaceChildren(item(STEPS[0], 0), bar(0), item(STEPS[1], 1), bar(1, ' is-hub'));
  stepsRight.replaceChildren(bar(1, ' is-hub'), item(STEPS[2], 2), bar(2), item(STEPS[3], 3), bar(3), item(STEPS[4], 4));
  hub.classList.toggle('is-past', current >= 2);

  const prev = STEPS[current - 1];
  const next = STEPS[current + 1];
  const nextOpen = next && current + 2 <= open;
  const own = (b, kind) => h('button', { type: 'button', class: `ag-btn ${kind}`, onclick: b.onClick },
    kind === 'is-ghost' && icon('arrow-left', 16), b.label, kind === 'is-primary' && icon('arrow-right', 16));
  const pips = nav?.pips && h('div', { class: 'ag-pips', role: 'tablist', 'aria-label': 'Walkthrough' },
    nav.pips.labels.map((label, i) => h('button', { type: 'button', role: 'tab', class: `ag-pip${i === nav.pips.at ? ' is-current' : i < nav.pips.at ? ' is-done' : ''}`,
      'aria-selected': String(i === nav.pips.at), 'aria-label': label, title: label, onclick: () => nav.pips.onPick(i) })));
  // Three balanced zones: going back and where you are; the crew console (always there: what the
  // crew is doing, Stop, Start over); going on.
  footer.replaceChildren(h('div', { class: 'ag-stepfoot-inner' },
    h('div', { class: 'ag-stepfoot-start' },
      nav?.prev ? own(nav.prev, 'is-ghost') : prev && h('a', { class: 'ag-btn is-ghost', href: `#/${prev.id}` }, icon('arrow-left', 16), prev.short),
      pips || h('span', { class: 'ag-stepfoot-count' },
        h('span', { class: 'ag-stepfoot-segs', 'aria-hidden': 'true' }, STEPS.map((_, i) => h('i', { class: i < current ? 'is-done' : i === current ? 'is-current' : '' }))),
        `Step ${current + 1} of ${STEPS.length}`)),
    crewBox.el,
    nav?.next
      ? own(nav.next, 'is-primary')
      : next
      ? nextOpen
        ? h('a', { class: 'ag-btn is-primary', href: `#/${next.id}` }, `Next: ${next.short}`, icon('arrow-right', 16))
        : h('span', { class: 'ag-stepfoot-locked' }, h('small', {}, LOCKED[next.id]), h('button', { type: 'button', class: 'ag-btn is-primary', disabled: true }, `Next: ${next.short}`, icon('arrow-right', 16)))
      : localStorage.getItem(BUILT_KEY)
      ? h('a', { class: 'ag-btn is-primary', href: twinHref() }, icon('play', 16), 'Open it in the twin')
      : h('span', { class: 'ag-stepfoot-locked' }, h('small', {}, 'Build it first'), h('button', { type: 'button', class: 'ag-btn is-primary', disabled: true }, icon('play', 16), 'Open it in the twin'))));
}

/** The footer's crew console: kept across repaints, so its state and timers live on. */
const crewBox = crewConsole({
  beforeReset: () => leaveNew(),
  afterReset: () => {
    current = 0;
    if (location.hash === '#/crew') route();
    else goTo('crew');
    refreshSpend();
  },
});

async function route() {
  let id = location.hash.match(/^#\/(\w+)/)?.[1] ?? 'crew';
  if (id === 'new') id = 'brief'; // the old New station link
  let index = STEPS.findIndex((s) => s.id === id);
  if (index < 0) index = 0;
  if (index + 1 > reach()) index = reach() - 1; // a closed step opens the furthest open one
  if (`#/${STEPS[index].id}` !== location.hash) history.replaceState(null, '', `#/${STEPS[index].id}`);
  current = index;
  leaveNew(); // the last step stops following its build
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
document.querySelector('.ag-hub-disc').append(emblem());
spotlight();
window.addEventListener('hashchange', route);
route();
refreshSpend();
