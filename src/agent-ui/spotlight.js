// A soft light under the pointer on the page's panels: one listener for the whole page sets the
// pointer's place on the panel it is over (--mx, --my), and the panel's ::after draws the light
// there (agent.css, "spotlight"). Nothing happens on touch screens or with reduced motion.
const PANELS = '.ag-card, .ag-tile, .ag-q, .ag-teaser, .ag-agent, .ag-start-crew, .ag-work-given, .ag-work-plan, .ag-work-board, .ag-number';

export function spotlight() {
  if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let frame = 0;
  let last = null;
  document.addEventListener('pointermove', (event) => {
    last = event;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const panel = last.target instanceof Element ? last.target.closest(PANELS) : null;
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      panel.style.setProperty('--mx', `${Math.round(last.clientX - rect.left)}px`);
      panel.style.setProperty('--my', `${Math.round(last.clientY - rect.top)}px`);
    });
  }, { passive: true });
}
