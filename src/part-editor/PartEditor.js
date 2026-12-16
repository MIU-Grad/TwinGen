import * as THREE from 'three';
import { Pause, Play, X, createElement } from 'lucide';
import { SelectionHighlight } from '../studio/SelectionHighlight.js';
import { loadLineSpecs } from './lineSpecs.js';
import { partPath } from './partPath.js';
import './partEditor.css';

/*
 * The part editor in the 3D view (D45, docs/STATION_BUILDER_AGENT.md section 27): while a
 * generated line is open, Edit line pauses it and makes its parts selectable. Hovering tints and
 * names a part; clicking selects it and opens a panel beside it with its path (each level can be
 * chosen instead), its spec entry and a box for the change in words.
 *
 *   const editor = new PartEditor({ view, builtIn });   the shared view, and BuiltInScenes
 *   editor.enter() / exit()     the open scene must be a generated line
 *   editor.update()             every frame: the panel follows its part
 */
const OWNER = 'part-editor';
const PANEL_GAP = 18; // px between the part and its panel
const EDGE = 12; // px kept free at the edges of the view

const KINDS = { station: 'Station', equipment: 'Machine', tool: 'Tool', product: 'Product', part: 'Part' };

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function button(className, label, onClick, icon) {
  const node = el('button', className);
  node.type = 'button';
  if (icon) node.append(createElement(icon, { width: 15, height: 15, 'stroke-width': 1.75, 'aria-hidden': 'true' }));
  node.append(label);
  node.addEventListener('click', onClick);
  return node;
}

/** Shown, with everything it hangs from (a hidden car part must not catch the click). */
function isShown(object) {
  for (let node = object; node; node = node.parent) if (!node.visible || node.userData.helper) return false;
  return true;
}

const metres = (size) => `${size.map((value) => Number(value.toFixed(3))).join(' × ')} m`;

export class PartEditor {
  constructor({ view, builtIn }) {
    this.view = view;
    this.builtIn = builtIn;
    this.active = false;
    this.ticket = 0;
    this.hoverTint = new SelectionHighlight({ opacity: 0.22 });
    this.selectTint = new SelectionHighlight({ color: 0xffb13d, opacity: 0.6 });
    this.box = new THREE.Box3();
    this.corner = new THREE.Vector3();
    this.onKey = (event) => this.key(event);
    this.buildDom();
  }

  // ---- In and out ----------------------------------------------------------------------------

  async enter() {
    const { active } = this.builtIn;
    if (this.active || !active) return;
    const ticket = ++this.ticket;
    const specs = await loadLineSpecs(active.entry.id);
    // Another scene was opened, or editing ended, while the specs loaded.
    if (ticket !== this.ticket || this.builtIn.active !== active) return;
    this.active = true;
    this.runtime = active.runtime;
    this.stations = specs.stations.map((station, index) => ({ ...station, root: this.runtime.stationRoots[index] }));
    this.setRunning(false);
    this.title.textContent = active.entry.name;
    this.bar.hidden = false;
    document.body.dataset.partEditing = '';
    document.addEventListener('keydown', this.onKey);
    this.view.picker.setHandler((hit) => this.select(hit?.object ?? null), () => this.runtime.root, {
      owner: OWNER,
      cursor: 'pointer',
      filter: (hit) => isShown(hit.object),
      hover: (hit, event) => this.hover(hit?.object ?? null, event),
      onRelease: () => this.exit(),
    });
  }

  exit() {
    this.ticket += 1;
    if (!this.active) return;
    this.active = false;
    this.select(null);
    this.hover(null);
    this.bar.hidden = true;
    this.builtIn.held = false;
    delete document.body.dataset.partEditing;
    document.removeEventListener('keydown', this.onKey);
    if (this.view.picker.owner === OWNER) this.view.picker.setHandler(null);
    this.runtime = null;
    this.stations = [];
  }

  /** The line stands still while a part is chosen; Run lets it move, to reach another moment. */
  setRunning(running) {
    this.running = running;
    this.builtIn.held = !running;
    if (running && !this.runtime.latest?.running) this.runtime.start();
    this.runButton.replaceChildren(createElement(running ? Pause : Play, { width: 15, height: 15, 'stroke-width': 1.75, 'aria-hidden': 'true' }), running ? 'Pause' : 'Run');
    this.state.textContent = running ? 'Running' : 'Paused';
  }

  key(event) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (this.path) this.select(null);
    else this.exit();
  }

  // ---- Pointing and choosing -----------------------------------------------------------------

  describe(object) {
    return object ? partPath(object, { root: this.runtime.root, stations: this.stations }) : null;
  }

  hover(object, event) {
    const path = this.describe(object);
    if (this.hovered !== object) {
      this.hovered = object;
      this.hoverTint.set(path ? [object] : []);
    }
    this.label.hidden = !path;
    if (!path) return;
    const part = path.levels.at(-1);
    const machine = path.levels.findLast((level) => level.kind !== 'part' && level !== part);
    this.label.replaceChildren(el('strong', '', part.name), machine ? ` ${machine.name}` : '');
    const frame = this.view.container.getBoundingClientRect();
    this.label.style.transform = `translate(${event.clientX - frame.left + 14}px, ${event.clientY - frame.top + 16}px)`;
  }

  select(object) {
    this.path = this.describe(object);
    this.panel.hidden = !this.path;
    if (!this.path) {
      this.selectTint.clear();
      this.request.value = '';
      return;
    }
    this.hover(null);
    this.chooseLevel(this.path.levels.length - 1);
    this.update();
  }

  chooseLevel(index) {
    this.level = index;
    this.all = false;
    this.renderPanel();
    this.tint();
    this.request.focus({ preventScroll: true });
  }

  /** The objects the change is about: the chosen level, or all of its kind beside it. */
  get targets() {
    const level = this.path?.levels[this.level];
    if (!level) return [];
    return this.all ? level.alike : [level.object];
  }

  tint() {
    this.selectTint.set(this.targets);
  }

  // ---- The panel -----------------------------------------------------------------------------

  buildDom() {
    this.title = el('strong', '');
    this.state = el('span', 'pe-state');
    this.runButton = button('pe-button', '', () => this.setRunning(!this.running));
    this.bar = el('div', 'pe-bar', el('span', 'pe-bar-label', 'Editing'), this.title, this.state, this.runButton, button('pe-button', 'Done', () => this.exit()));
    this.bar.hidden = true;

    this.label = el('div', 'scene-hover-label pe-label');
    this.label.setAttribute('aria-hidden', 'true');
    this.label.hidden = true;

    this.crumbs = el('nav', 'pe-crumbs');
    this.crumbs.setAttribute('aria-label', 'What to change');
    this.facts = el('p', 'pe-facts');
    this.allInput = el('input');
    this.allInput.type = 'checkbox';
    this.allInput.addEventListener('change', () => {
      this.all = this.allInput.checked;
      this.tint();
    });
    this.allText = el('span');
    this.allRow = el('label', 'pe-all', this.allInput, this.allText);
    this.note = el('p', 'pe-note');
    this.request = el('textarea', 'pe-request');
    this.request.rows = 3;
    this.request.maxLength = 1000;
    this.request.setAttribute('aria-label', 'What should change');
    this.request.placeholder = 'How should it look? e.g. make it dark red and 10 cm taller';
    this.send = button('pe-button is-primary', 'Preview change', () => {});
    this.send.disabled = true;
    const close = button('pe-close', '', () => this.select(null), X);
    close.setAttribute('aria-label', 'Close');
    this.panel = el('section', 'pe-panel', el('div', 'pe-head', this.crumbs, close), this.facts, this.allRow, this.request, this.note, el('div', 'pe-actions', this.send));
    this.panel.setAttribute('aria-label', 'Change this part');
    this.panel.hidden = true;
    this.stage = el('div', 'pe-stage');
    this.view.container.append(this.stage, this.bar, this.label, this.panel);
  }

  renderPanel() {
    const { levels, place, product } = this.path;
    const level = levels[this.level];
    this.crumbs.replaceChildren(...levels.map((item, index) => {
      const crumb = button('pe-crumb', item.name, () => this.chooseLevel(index));
      crumb.title = `${KINDS[item.kind]}: ${item.id}`;
      if (index === this.level) crumb.setAttribute('aria-current', 'true');
      return crumb;
    }));
    const size = this.box.setFromObject(level.object).getSize(this.corner).toArray();
    this.facts.textContent = `${KINDS[level.kind]} · ${metres(size)}`;
    this.allInput.checked = false;
    this.allRow.hidden = level.alike.length < 2;
    this.allText.textContent = `All ${level.alike.length} “${level.name}” here`;
    const note = place === 'line'
      ? 'This belt joins two stations. The program builds it from the line spec, so it can’t be edited here yet.'
      : product ? 'This is the product: every station of the line will show the change.' : 'The editor agent isn’t connected yet. This step is for trying the selection.';
    this.note.textContent = note;
    this.request.disabled = place === 'line';
  }

  // ---- Every frame ---------------------------------------------------------------------------

  update() {
    if (!this.active || !this.path) return;
    const { object } = this.path.levels[this.level];
    // A car that was finished, or a part a station took away, is no longer in the scene.
    if (!this.describe(object)) {
      this.select(null);
      return;
    }
    const { clientWidth: width, clientHeight: height } = this.view.container;
    const { camera } = this.view.cameraManager;
    this.box.setFromObject(object);
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    for (let i = 0; i < 8; i += 1) {
      this.corner.set(i & 1 ? this.box.max.x : this.box.min.x, i & 2 ? this.box.max.y : this.box.min.y, i & 4 ? this.box.max.z : this.box.min.z).project(camera);
      const x = ((this.corner.x + 1) / 2) * width;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, ((1 - this.corner.y) / 2) * height);
    }
    const { offsetWidth, offsetHeight } = this.panel;
    // The side panel covers the left of the view, the header and the bar its top.
    const minX = this.stage.offsetLeft + EDGE;
    const minY = this.bar.offsetTop + this.bar.offsetHeight + EDGE;
    const maxX = width - offsetWidth - EDGE;
    let x = right + PANEL_GAP;
    if (x > maxX && left - PANEL_GAP - offsetWidth >= minX) x = left - PANEL_GAP - offsetWidth;
    const clamp = (value, low, high) => Math.max(low, Math.min(value, Math.max(low, high)));
    this.panel.style.transform = `translate(${Math.round(clamp(x, minX, maxX))}px, ${Math.round(clamp(top, minY, height - offsetHeight - EDGE))}px)`;
  }
}
