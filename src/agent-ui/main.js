// The Station Builder page: New station (Spec extraction, then the build) and Meet the crew.
// Hash routes: #/new, #/crew. Everything the page knows comes from /api/*.
import './agent.css';
import { api, money } from './api.js';
import { h, hydrateIcons } from './dom.js';
import { renderCrew } from './crew-view.js';
import { renderNew } from './new-view.js';

const ROUTES = { crew: renderCrew, new: renderNew };
const main = document.getElementById('agent');

export async function refreshSpend() {
  const el = document.querySelector('[data-spend]');
  try {
    const s = await api('/llm/status');
    el.replaceChildren(h('span', { class: 'ag-spend-label' }, 'Session'), h('strong', {}, money(s.spent.session)), h('span', { class: 'ag-spend-cap' }, `of ${money(s.caps.session)}`));
    el.hidden = false;
  } catch {
    el.hidden = true;
  }
}

async function route() {
  const name = (location.hash.match(/^#\/(\w+)/)?.[1]) ?? 'new';
  const render = ROUTES[name] ?? ROUTES.new;
  for (const a of document.querySelectorAll('[data-route]')) a.toggleAttribute('aria-current', a.dataset.route === name);
  main.dataset.view = name;
  main.replaceChildren();
  await render(main, { refreshSpend });
}

hydrateIcons();
window.addEventListener('hashchange', route);
route();
refreshSpend();
