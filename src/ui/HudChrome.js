// Interface glue for the HUD layout. It only reads and presses the controls the app already has,
// so nothing in the 3D view, the machines or the scenes changes behaviour.
//
//   View / Space switches: two-option controls in the command bar. The view managers keep their
//   own toggle button and label (hidden); the switch shows the label's value and presses the
//   button when the other option is chosen.
//   Machine inspector tabs: Operate, Rig and Animate. Joint Setup starts and stops part picking
//   when its card opens and closes, so the Rig tab opens and closes that card the way the old
//   accordion did, and follows it when the app opens or closes it itself.
//   Side panel: the button at the left of the command bar (or Ctrl/Cmd+B) slides it away for
//   more view; remembered between visits.

import { createElement, PanelLeftClose, PanelLeftOpen } from 'lucide';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const SIDEBAR_OPEN_KEY = 'digital-twin:sidebar-open';
let setSidebarOpen = () => {};

function setupSidebarToggle() {
  const button = $('[data-sidebar-toggle]');
  const workspace = $('.workspace');
  const sidebar = $('.sidebar');
  const resizer = $('[data-sidebar-resizer]');
  if (!button || !workspace || !sidebar) return;
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘B' : 'Ctrl+B';
  const iconOptions = { width: 18, height: 18, 'stroke-width': 1.7, 'aria-hidden': 'true' };
  const icons = { open: createElement(PanelLeftClose, iconOptions), closed: createElement(PanelLeftOpen, iconOptions) };
  let open = true;

  setSidebarOpen = (next, remember = true) => {
    open = next;
    workspace.classList.toggle('is-sidebar-closed', !open);
    // Out of the tab order and away from screen readers while it is slid away.
    sidebar.inert = !open;
    if (resizer) resizer.inert = !open;
    const label = `${open ? 'Hide' : 'Show'} the side panel`;
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', label);
    button.title = `${label} (${shortcut})`;
    button.replaceChildren(open ? icons.open : icons.closed);
    if (remember) {
      try { window.localStorage.setItem(SIDEBAR_OPEN_KEY, String(open)); } catch { /* not remembered */ }
    }
  };

  button.addEventListener('click', () => setSidebarOpen(!open));
  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'b') return;
    if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    event.preventDefault();
    setSidebarOpen(!open);
  });

  let saved = null;
  try { saved = window.localStorage.getItem(SIDEBAR_OPEN_KEY); } catch { /* open by default */ }
  setSidebarOpen(saved !== 'false', false);
}

function setupSwitch(name, labelSelector, buttonSelector) {
  const root = $(`[data-hud-switch="${name}"]`);
  const label = $(labelSelector);
  const button = $(buttonSelector);
  if (!root || !label || !button) return;
  const options = $$('[data-hud-option]', root);
  const sync = () => {
    const current = label.textContent.trim();
    options.forEach((option) => option.setAttribute('aria-pressed', String(option.dataset.hudOption === current)));
    root.title = button.title || '';
  };
  options.forEach((option) => option.addEventListener('click', () => {
    if (option.getAttribute('aria-pressed') !== 'true') button.click();
  }));
  new MutationObserver(sync).observe(label, { childList: true, characterData: true, subtree: true });
  new MutationObserver(sync).observe(button, { attributes: true, attributeFilter: ['title'] });
  sync();
}

function setupInspectorTabs() {
  const tabs = $$('[data-inspector-tab]');
  const panes = $$('[data-inspector-pane]');
  const rigCard = $('[data-rig-editor]');
  const animationCard = $('[data-animation-editor]');
  if (!tabs.length) return;
  let current = 'operate';

  const show = (name) => {
    current = name;
    tabs.forEach((tab) => tab.setAttribute('aria-selected', String(tab.dataset.inspectorTab === name)));
    panes.forEach((pane) => { pane.hidden = pane.dataset.inspectorPane !== name; });
    // Opening or closing Joint Setup is what turns its part picking on and off.
    if (rigCard && rigCard.open !== (name === 'rig')) rigCard.open = name === 'rig';
    if (animationCard && name === 'animate') animationCard.open = true;
  };

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => show(tab.dataset.inspectorTab));
    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const index = tabs.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : -1);
      const next = tabs[(index + tabs.length) % tabs.length];
      next.focus();
      show(next.dataset.inspectorTab);
    });
  });

  // The app opens Joint Setup itself ("Set up joints", "Edit joints" from a scene) and closes it
  // when leaving the Machine tab: follow it.
  rigCard?.addEventListener('toggle', () => {
    if (rigCard.open) setSidebarOpen(true);
    if (rigCard.open && current !== 'rig') show('rig');
    else if (!rigCard.open && current === 'rig') show('operate');
  });

  show(rigCard?.open ? 'rig' : 'operate');
}

setupSidebarToggle();
setupSwitch('view', '[data-view-mode]', '[data-view-toggle]');
setupSwitch('environment', '[data-environment-mode]', '[data-environment-toggle]');
setupInspectorTabs();
