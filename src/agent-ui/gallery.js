// Screenshot strips and their viewer. A click on a screenshot opens it large in a dialog with
// previous / next buttons (also the arrow keys, and a swipe on touch screens) through the other
// screenshots of the same strip; Escape, the close button or a click beside the picture closes it.
// A click with Ctrl / Cmd / Shift or the middle button still opens the file in a new tab.
import { h, icon } from './dom.js';

/**
 * The strip: shots are { src, alt, caption? }. `small` is the compact strip of a review problem.
 */
export function shotStrip(shots, { small = false } = {}) {
  return h('div', { class: `ag-shots${small ? ' is-small' : ''}` }, shots.map((shot, i) => h('a', {
    class: 'ag-shot',
    href: shot.src,
    target: '_blank',
    rel: 'noopener',
    onclick: (event) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openViewer(shots, i);
    },
  },
  h('img', { src: shot.src, alt: shot.alt, loading: 'lazy' }),
  shot.caption && h('small', {}, shot.caption))));
}

/** Opens the viewer on shots[start]. */
export function openViewer(shots, start = 0) {
  let at = start;
  const many = shots.length > 1;
  const img = h('img', { class: 'ag-viewer-img', alt: '' });
  const caption = h('span', { class: 'ag-viewer-caption' });
  const count = h('span', { class: 'ag-viewer-count', 'aria-live': 'polite' });
  const full = h('a', { class: 'ag-viewer-full', target: '_blank', rel: 'noopener' }, icon('external-link', 14), 'Open full size');
  const step = (by) => { at = (at + by + shots.length) % shots.length; show(); };
  const prev = many && h('button', { type: 'button', class: 'ag-viewer-nav is-prev', 'aria-label': 'Previous screenshot', onclick: () => step(-1) }, icon('chevron-left', 22));
  const next = many && h('button', { type: 'button', class: 'ag-viewer-nav is-next', 'aria-label': 'Next screenshot', onclick: () => step(1) }, icon('chevron-right', 22));
  const close = h('button', { type: 'button', class: 'ag-viewer-close', 'aria-label': 'Close', onclick: () => dialog.close() }, icon('x', 18));
  const stage = h('div', { class: 'ag-viewer-stage' }, prev, img, next);
  const dialog = h('dialog', { class: 'ag-viewer', 'aria-label': 'Screenshots' },
    h('header', { class: 'ag-viewer-bar' }, count, caption, h('span', { class: 'ag-viewer-tools' }, full, close)),
    stage);

  function show() {
    const shot = shots[at];
    img.src = shot.src;
    img.alt = shot.alt ?? '';
    caption.textContent = shot.caption ?? shot.alt ?? '';
    count.textContent = many ? `${at + 1} / ${shots.length}` : '';
    full.href = shot.src;
    // The neighbours load ahead, so stepping through doesn't wait on each picture.
    if (many) [at - 1, at + 1].forEach((i) => { new Image().src = shots[(i + shots.length) % shots.length].src; });
  }

  dialog.addEventListener('keydown', (event) => {
    if (!many) return;
    if (event.key === 'ArrowLeft') { event.preventDefault(); step(-1); }
    if (event.key === 'ArrowRight') { event.preventDefault(); step(1); }
  });
  // A click on the dark area around the picture closes, like Escape.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || event.target === stage) dialog.close();
  });
  let touchX = null;
  stage.addEventListener('touchstart', (event) => { touchX = event.touches[0].clientX; }, { passive: true });
  stage.addEventListener('touchend', (event) => {
    if (touchX === null || !many) return;
    const dx = event.changedTouches[0].clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
  });
  dialog.addEventListener('close', () => dialog.remove());

  show();
  document.body.append(dialog);
  dialog.showModal();
  (next || close).focus();
  return dialog;
}
