// The Station Builder page: a four-step wizard. 1 Crew (meet the crew, choose what they run on),
// 2 Brief (describe the station, answer the Clarifier), 3 Documents (the spec, approved there),
// 4 Build (the Builder in its sandbox, the automatic checks, the visual review, and for a line the
// simulation crew). After Build comes the digital twin (#/simulation: the line's SimPy model over
// many shifts, KPIs, what-ifs, the Analyst, the 3D theatre). It is not a step in the header: it
// lives in the emblem, the notch in the middle of the bar, which opens once the Sim validator
// accepts the line's model, shows the line's name, and is where the Build pill flies to.
// Hash routes #/crew, #/brief, #/documents, #/build, #/simulation; a step opens once the one
// before it is done. Everything the page knows comes from the agent server (npm run agent) under
// /agent-api.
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
  { id: 'simulation', short: 'Digital twin', title: 'Digital twin' },
];
/** The steps the header and the footer count: the digital twin is the notch, not a step. */
const SHOWN = STEPS.length - 1;
const TWIN = SHOWN; // its index in STEPS
/** Why a step is still closed, shown on its Next button. */
const LOCKED = { documents: 'Finish the brief first', build: 'Approve the documents first', simulation: 'Model the line first' };
const REACH_KEY = 'twingen.agent.reach';
const TWIN_KEY = 'twingen.agent.twinTitle';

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

/** The digital twin's name (the line's title), shown under the notch once the twin is open. */
export function setTwin(title) {
  const now = localStorage.getItem(TWIN_KEY) || null;
  if (now === (title || null)) return;
  if (title) localStorage.setItem(TWIN_KEY, title);
  else localStorage.removeItem(TWIN_KEY);
  paintChrome();
}
const twinOpen = () => reach() > TWIN;


export function setReach(n) {
  if (n === reach() && localStorage.getItem(REACH_KEY)) return;
  const before = reach();
  localStorage.setItem(REACH_KEY, String(Math.min(STEPS.length, Math.max(2, n))));
  paintChrome();
  if (reach() > before) celebrate(reach() - 1);
}

/** The Build pill flies into the notch: a comet with a tail along an arc, then the disc opens. */
function flyToNotch() {
  const from = stepsRight.querySelector('[data-step="build"]');
  const disc = hub.querySelector('.ag-hub-disc');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!from || !disc || still || !hub.offsetParent || !from.animate) return arrive();
  const a = from.getBoundingClientRect();
  const b = disc.getBoundingClientRect();
  const start = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
  const end = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  // A quadratic arc that dips below the bar and rises into the disc.
  const ctrl = { x: (start.x + end.x) / 2, y: Math.max(start.y, end.y) + 70 };
  const at = (t) => ({
    x: (1 - t) ** 2 * start.x + 2 * (1 - t) * t * ctrl.x + t ** 2 * end.x,
    y: (1 - t) ** 2 * start.y + 2 * (1 - t) * t * ctrl.y + t ** 2 * end.y,
  });
  const frames = Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    const p = at(t);
    return { transform: `translate(${p.x}px, ${p.y}px) scale(${1 - 0.35 * Math.sin(Math.PI * t) + 0.2 * t})`, opacity: t > 0.94 ? 0 : 1 };
  });
  const layer = h('div', { class: 'ag-comet-layer', 'aria-hidden': 'true' });
  document.body.append(layer);
  from.classList.add('is-launching');
  const parts = [0, 1, 2, 3, 4, 5].map((k) => {
    const dot = h('i', { class: k ? 'ag-comet-tail' : 'ag-comet' , style: k ? `--k:${k}` : null });
    layer.append(dot);
    return dot.animate(frames, { duration: 820, delay: k * 34, easing: 'cubic-bezier(0.55, 0, 0.25, 1)', fill: 'both' });
  });
  parts[0].finished.then(() => {
    arrive();
    from.classList.remove('is-launching');
  });
  Promise.all(parts.map((p) => p.finished)).finally(() => layer.remove());
}

/** The disc takes the comet in: it swells, sends out two rings, and the twin's name unfurls. */
function arrive() {
  hub.classList.remove('is-arriving');
  void hub.offsetWidth;
  hub.classList.add('is-arriving');
  setTimeout(() => hub.classList.remove('is-arriving'), 1500);
}

/** A step just opened: the emblem sends out a ring and the step lights up. */
function celebrate(index) {
  hub.classList.remove('is-levelup');
  void hub.offsetWidth;
  hub.classList.add('is-levelup');
  setTimeout(() => hub.classList.remove('is-levelup'), 1600);
  justOpened = { id: STEPS[index]?.id, until: Date.now() + 2600 };
  paintChrome();
  if (index === TWIN) flyToNotch(); // the twin opened: the Build pill hands it to the notch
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
  // The steps sit around the emblem, two before it and two after; the rail between Brief and
  // Documents runs into it. The digital twin is the emblem itself.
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
  stepsRight.replaceChildren(bar(1, ' is-hub'), item(STEPS[2], 2), bar(2), item(STEPS[3], 3));
  hub.classList.toggle('is-past', current >= 2);
  paintHub();

  const inTwin = current === TWIN;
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
      pips || (inTwin
        ? h('span', { class: 'ag-stepfoot-count is-twin' }, h('i', { class: 'ag-stepfoot-twin', 'aria-hidden': 'true' }), 'Digital twin')
        : h('span', { class: 'ag-stepfoot-count' },
          h('span', { class: 'ag-stepfoot-segs', 'aria-hidden': 'true' }, STEPS.slice(0, SHOWN).map((_, i) => h('i', { class: i < current ? 'is-done' : i === current ? 'is-current' : '' }))),
          `Step ${current + 1} of ${SHOWN}`))),
    crewBox.el,
    nav?.next
      ? own(nav.next, 'is-primary')
      : next?.id === 'simulation'
      ? nextOpen
        ? h('a', { class: 'ag-btn is-primary ag-twin-go', href: '#/simulation' }, icon('boxes', 16), 'Open the digital twin', icon('arrow-right', 16))
        : h('span', { class: 'ag-stepfoot-locked' }, h('small', {}, LOCKED.simulation), h('button', { type: 'button', class: 'ag-btn is-primary', disabled: true }, icon('boxes', 16), 'Open the digital twin'))
      : next
      ? nextOpen
        ? h('a', { class: 'ag-btn is-primary', href: `#/${next.id}` }, `Next: ${next.short}`, icon('arrow-right', 16))
        : h('span', { class: 'ag-stepfoot-locked' }, h('small', {}, LOCKED[next.id]), h('button', { type: 'button', class: 'ag-btn is-primary', disabled: true }, `Next: ${next.short}`, icon('arrow-right', 16)))
      // The digital twin is the last place: nothing after it. The twin app (the scene builder,
      // every station and machine) opens only from the TwinGen logo at the top left.
      : h('span', { 'aria-hidden': 'true' })));
}

/** The notch: a way into the digital twin once it is open, with the twin's name under it. */
function paintHub() {
  const open = twinOpen();
  const here = current === TWIN;
  const title = localStorage.getItem(TWIN_KEY) || 'Production line';
  hub.classList.toggle('is-ready', open && !here);
  hub.classList.toggle('is-twin', here);
  document.body.classList.toggle('ag-in-twin', here);
  const disc = hub.querySelector('.ag-hub-disc');
  if (open) {
    disc.setAttribute('role', 'link');
    disc.tabIndex = 0;
    disc.setAttribute('aria-label', here ? `Digital twin: ${title}` : `Open the digital twin: ${title}`);
  } else {
    disc.removeAttribute('role');
    disc.removeAttribute('tabindex');
    disc.removeAttribute('aria-label');
  }
  hub.title = open ? (here ? `Digital twin · ${title}` : `Open the digital twin · ${title}`) : 'TwinGen: AI-generated digital twins for industry';
  let plate = hub.querySelector('.ag-twin-plate');
  if (!open) return plate?.remove();
  if (!plate) {
    plate = h('a', { class: 'ag-twin-plate', href: '#/simulation' });
    hub.append(plate);
  }
  const text = [h('small', {}, h('i', { 'aria-hidden': 'true' }), 'Digital twin'), h('strong', {}, title)];
  if (plate.textContent !== text.map((n) => n.textContent).join('')) plate.replaceChildren(...text);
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
  if (index + 1 > reach()) index = Math.min(reach(), SHOWN) - 1; // a closed step opens the furthest open one
  const fromBuild = current === 3 && index === TWIN && main.dataset.view === 'build';
  if (`#/${STEPS[index].id}` !== location.hash) history.replaceState(null, '', `#/${STEPS[index].id}`);
  current = index;
  leaveNew(); // the last step stops following its build
  const step = STEPS[index];
  const twinTitle = localStorage.getItem(TWIN_KEY);
  document.title = step.id === 'simulation' && twinTitle ? `${twinTitle} · Digital twin · TwinGen` : `${step.title} · TwinGen Station Builder`;
  main.dataset.view = step.id;
  nav = null;
  paintChrome();
  if (fromBuild) flyToNotch();
  main.replaceChildren();
  main.classList.remove('is-entering');
  void main.offsetWidth; // restart the enter animation
  main.classList.add('is-entering');
  window.scrollTo({ top: 0 });
  if (step.id === 'crew') await renderCrew(main, { refreshSpend, setNav });
  else await renderNew(main, { refreshSpend, step: step.id, setReach, goTo, setTwin });
}

hydrateIcons();
document.querySelector('.ag-hub-disc').append(emblem());
// The notch opens the digital twin once it is ready.
hub.querySelector('.ag-hub-disc').addEventListener('click', () => { if (twinOpen() && current !== TWIN) goTo('simulation'); });
hub.querySelector('.ag-hub-disc').addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && twinOpen() && current !== TWIN) { e.preventDefault(); goTo('simulation'); }
});
spotlight();
window.addEventListener('hashchange', route);
// Scrolled down, the twin's name folds back into the notch, so it never covers the page.
const onScroll = () => document.body.classList.toggle('ag-scrolled', window.scrollY > 24);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();
route();
refreshSpend();
