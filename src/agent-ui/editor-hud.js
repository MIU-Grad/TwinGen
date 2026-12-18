// The Editor Agent's HUD on the Simulation theatre's full-screen 3D view.
//
// PartEditor (src/part-editor/) owns the editing: picking parts, asking the agent server, previews,
// keep / discard / undo / save. It builds its own bar, panel and request box and finds them again
// only through its own references, so this HUD can lay those very nodes out as a chat without
// changing what they do: the bar becomes the toolbar under the header, the panel's part card and
// the agent's answer become the conversation, and the request box becomes the composer.
//
// The HUD is a glass dock at the right of the stage. It can be dragged by its header (the place is
// remembered), folded to its header, and put back in its dock with a double click on the header.
//
//   const hud = new EditorHud({ host, editor, onClose });
//   hud.open() / hud.close()     shown while the editor is on
//   hud.sync()                   every frame: status, the request bubble, a part chosen or not
//   hud.rect()                   where it is, to frame the line beside it
import { Crosshair, GripHorizontal, Keyboard, Minus, MousePointerClick, MousePointer2, Plus, X, createElement } from 'lucide';
import { h } from './dom.js';

const STORE = 'twingen.editorHud';
const EDGE = 12; // px kept free at the stage's edges

const svg = (node, size = 16) => createElement(node, { width: size, height: size, 'stroke-width': 1.75, 'aria-hidden': 'true' });

const SVG = 'http://www.w3.org/2000/svg';

/** The Editor Agent's mark: a rounded bot head with a dark visor, two lit eyes and an antenna. */
export function botMark(size = 18) {
  const node = document.createElementNS(SVG, 'svg');
  node.setAttribute('viewBox', '0 0 24 24');
  node.setAttribute('width', size);
  node.setAttribute('height', size);
  node.setAttribute('aria-hidden', 'true');
  node.classList.add('ag-bot');
  node.innerHTML = '<path class="ag-bot-line" d="M12 5.2V3.4"/><circle class="ag-bot-eye" cx="12" cy="2.6" r="1.2"/>'
    + '<rect class="ag-bot-head" x="3.6" y="5.6" width="16.8" height="13.6" rx="5"/>'
    + '<path class="ag-bot-line" d="M1.8 11.2v3.2M22.2 11.2v3.2"/>'
    + '<rect class="ag-bot-visor" x="6.6" y="9.2" width="10.8" height="6.2" rx="3.1"/>'
    + '<circle class="ag-bot-eye" cx="9.9" cy="12.3" r="1.25"/><circle class="ag-bot-eye" cx="14.1" cy="12.3" r="1.25"/>';
  return node;
}

const capital = (text) => (text ? `${text[0].toUpperCase()}${text.slice(1)}` : '');

export class EditorHud {
  constructor({ host, editor, onClose }) {
    this.host = host;
    this.editor = editor;
    this.onClose = onClose;
    this.shown = false;
    this.last = '';
    this.place = this.recall();
    this.build();
    new ResizeObserver(() => this.clampPlace()).observe(host);
  }

  // ---------- the DOM ----------

  build() {
    const { editor } = this;
    this.status = h('span', { class: 'ag-ed-status', 'data-tone': 'wait' }, h('i', {}), h('span', {}, 'Connecting…'));
    this.lineName = h('span', { class: 'ag-ed-line' });
    this.foldBtn = h('button', { type: 'button', class: 'ag-ed-iconbtn', title: 'Fold', 'aria-label': 'Fold the editor', onclick: () => this.fold() }, svg(Minus, 15));
    this.head = h('header', { class: 'ag-ed-head', title: 'Drag to move · double-click to dock' },
      h('span', { class: 'ag-ed-avatar' }, botMark(22)),
      h('div', { class: 'ag-ed-who' },
        h('div', { class: 'ag-ed-name' }, h('strong', {}, 'Editor Agent')),
        h('div', { class: 'ag-ed-sub' }, this.status, this.lineName)),
      h('span', { class: 'ag-ed-grip', 'aria-hidden': 'true' }, svg(GripHorizontal, 15)),
      this.foldBtn,
      h('button', { type: 'button', class: 'ag-ed-iconbtn', title: 'Close the editor (Esc)', 'aria-label': 'Close the editor', onclick: () => this.onClose?.() }, svg(X, 15)));

    // The bar: Paused / Run, Undo, Save line (Done is the header's close).
    this.tools = h('div', { class: 'ag-ed-tools' }, editor.bar);

    this.greeting = h('div', { class: 'ag-ed-msg is-bot' },
      h('span', { class: 'ag-ed-mini' }, botMark(16)),
      h('div', { class: 'ag-ed-bubble' },
        h('p', { class: 'ag-ed-hello' }, 'Hello, I\'m the Editor Agent 👋'),
        h('p', { class: 'ag-ed-greet-more' }, 'Select a part of the line in the 3D view and tell me what to edit. I\'ll make the change, run the line to check it, and show you a preview before anything is kept.')));
    this.tips = h('ul', { class: 'ag-ed-tips' },
      h('li', {}, svg(MousePointerClick, 14), h('span', {}, h('b', {}, 'Click'), ' a part to select it')),
      h('li', {}, svg(Plus, 14), h('span', {}, h('b', {}, 'Shift + click'), ' to add similar parts')),
      h('li', {}, svg(Keyboard, 14), h('span', {}, h('b', {}, 'Esc'), ' clears the choice, then closes')));

    // The part card: the panel's head, facts and similar-parts controls, under one label.
    const actions = editor.panel.querySelector('.pe-actions');
    this.card = h('div', { class: 'ag-ed-card' },
      h('span', { class: 'ag-ed-eyebrow' }, svg(Crosshair, 11), 'Selected'),
      ...[editor.panel.querySelector('.pe-head'), editor.facts, editor.chips, editor.allRow, editor.similarButton]);
    this.request = h('div', { class: 'ag-ed-msg is-user', hidden: true }, h('div', { class: 'ag-ed-bubble' }));
    editor.panel.prepend(this.card);
    editor.panel.insertBefore(this.request, editor.result);
    this.scroll = h('div', { class: 'ag-ed-scroll' }, this.greeting, this.tips, editor.panel);

    // The composer: the request box and the panel's buttons, below the conversation.
    editor.request.placeholder = 'Describe the change, e.g. "make it red" or "twice as tall"…';
    editor.request.rows = 2;
    this.composer = h('footer', { class: 'ag-ed-composer' },
      h('div', { class: 'ag-ed-wait' }, svg(MousePointer2, 15), h('span', {}, 'Select a part in the 3D view to start')),
      h('div', { class: 'ag-ed-input' }, editor.request, actions),
      editor.note);

    this.el = h('section', { class: 'ag-ed', role: 'dialog', 'aria-label': 'Editor Agent', hidden: true },
      this.head, this.tools, this.scroll, this.composer);
    this.hint = h('div', { class: 'ag-ed-hint', hidden: true },
      h('span', { class: 'ag-ed-hint-dot' }), 'Edit mode', h('em', {}, 'Click any part of the line to select it'));
    this.host.append(this.el, this.hint);
    this.drag();
    if (this.place) this.apply();
  }

  // ---------- open, close, fold ----------

  open() {
    this.shown = true;
    this.last = '';
    this.el.hidden = false;
    this.hint.hidden = false;
    this.el.classList.remove('is-in');
    void this.el.offsetWidth;
    this.el.classList.add('is-in');
    this.clampPlace();
    this.sync();
  }

  close() {
    this.shown = false;
    this.el.hidden = true;
    this.hint.hidden = true;
  }

  fold(on = !this.el.classList.contains('is-folded')) {
    this.el.classList.toggle('is-folded', on);
    this.foldBtn.replaceChildren(svg(on ? Plus : Minus, 15));
    this.foldBtn.setAttribute('aria-label', on ? 'Unfold the editor' : 'Fold the editor');
    this.foldBtn.title = on ? 'Unfold' : 'Fold';
    this.clampPlace();
  }

  /** Where the HUD is on the stage, in the stage's pixels; null while it is hidden. */
  rect() {
    if (!this.shown) return null;
    const box = this.host.getBoundingClientRect();
    const own = this.el.getBoundingClientRect();
    return { left: own.left - box.left, right: own.right - box.left, width: own.width, stageWidth: box.width };
  }

  // ---------- every frame ----------

  /** Mirrors the editor's state into the HUD; touches the DOM only when something changed. */
  sync() {
    if (!this.shown) return;
    const { editor } = this;
    const job = editor.job ?? null;
    const part = editor.active && !editor.panel.hidden;
    let tone = 'on';
    let text = 'Online';
    if (!editor.active) { tone = 'wait'; text = 'Opening the line…'; } else if (editor.state?.offline) { tone = 'off'; text = 'Offline · view only'; } else if (editor.working && !job) { tone = 'busy'; text = 'Thinking…'; } else if (job?.status === 'running') { tone = 'busy'; text = 'Working on it…'; } else if (job?.status === 'ready') { tone = 'ok'; text = 'Preview ready'; } else if (editor.state?.crew?.model) text = `Online · Claude ${capital(editor.state.crew.model)}`;
    const request = part && job?.request ? job.request : '';
    const line = editor.active ? editor.title.textContent : '';
    const key = [tone, text, part, request, line].join('|');
    if (key === this.last) return;
    this.last = key;
    this.status.dataset.tone = tone;
    this.status.lastChild.textContent = text;
    this.lineName.textContent = line;
    this.lineName.hidden = !line;
    this.el.classList.toggle('has-part', part);
    this.el.dataset.tone = tone;
    this.hint.hidden = part;
    this.request.hidden = !request;
    this.request.firstChild.textContent = request;
  }

  // ---------- dragging ----------

  drag() {
    let start = null;
    this.head.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.target.closest('button')) return;
      const box = this.host.getBoundingClientRect();
      const own = this.el.getBoundingClientRect();
      start = { x: event.clientX, y: event.clientY, left: own.left - box.left, top: own.top - box.top };
      this.head.setPointerCapture(event.pointerId);
      this.el.classList.add('is-dragging');
      event.preventDefault();
    });
    this.head.addEventListener('pointermove', (event) => {
      if (!start) return;
      this.place = { left: start.left + event.clientX - start.x, top: start.top + event.clientY - start.y };
      this.clampPlace({ save: false });
    });
    const end = () => {
      if (!start) return;
      start = null;
      this.el.classList.remove('is-dragging');
      this.save();
    };
    this.head.addEventListener('pointerup', end);
    this.head.addEventListener('pointercancel', end);
    this.head.addEventListener('dblclick', (event) => {
      if (event.target.closest('button')) return;
      this.place = null;
      this.apply();
      this.save();
    });
  }

  /** Keeps a dragged HUD inside the stage, also after the window changed size. */
  clampPlace({ save = true } = {}) {
    if (!this.place || this.el.hidden) return;
    const { clientWidth: width, clientHeight: height } = this.host;
    const { offsetWidth: w, offsetHeight: hh } = this.el;
    const left = Math.max(EDGE, Math.min(this.place.left, width - w - EDGE));
    const top = Math.max(EDGE, Math.min(this.place.top, height - Math.min(hh, 56) - EDGE));
    this.place = { left: Math.round(left), top: Math.round(top) };
    this.apply();
    if (save) this.save();
  }

  apply() {
    this.el.classList.toggle('is-placed', Boolean(this.place));
    this.el.style.left = this.place ? `${this.place.left}px` : '';
    this.el.style.top = this.place ? `${this.place.top}px` : '';
  }

  recall() {
    try {
      const place = JSON.parse(localStorage.getItem(STORE));
      return Number.isFinite(place?.left) && Number.isFinite(place?.top) ? place : null;
    } catch {
      return null;
    }
  }

  save() {
    try {
      if (this.place) localStorage.setItem(STORE, JSON.stringify(this.place));
      else localStorage.removeItem(STORE);
    } catch { /* private mode: the place is only kept for this page */ }
  }

  dispose() {
    this.el.remove();
    this.hint.remove();
  }
}
