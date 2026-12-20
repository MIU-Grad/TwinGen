import * as THREE from 'three';
import { Pause, Play, Save, Undo2, X, createElement } from 'lucide';
import { SelectionHighlight } from '../studio/SelectionHighlight.js';
import { rememberLastScene } from '../studio/SceneStore.js';
import { LinePreview } from './LinePreview.js';
import { act, lineState, listed, openLine } from './editorApi.js';
import { loadLineSpecs } from './lineSpecs.js';
import { objectAt, partPath, stepsTo } from './partPath.js';
import { findSimilar, groupAlike, partOf, similarKeys } from './similar.js';
import './partEditor.css';

/*
 * The part editor in the 3D view (D46, docs/STATION_BUILDER_AGENT.md section 27): while a
 * generated line is open, Edit line pauses it and makes its parts selectable. Hovering tints and
 * names a part; clicking selects it and opens a panel beside it with its path (each level can be
 * chosen instead), its spec entry and a box for the change in words.
 *
 * The change is made by the agent server (editorApi.js, agent/editor/): it answers with a version
 * of the line that passed its checks, which is shown in place of the line (LinePreview.js) until
 * the user keeps it, asks again or discards it. Kept edits can be undone, and Save line writes
 * them as a line of its own. Without the server a part can still be looked at.
 *
 * Holding Shift adds similar parts to the choice (similar.js, D48): the ones that can be added are
 * tinted, anything else turns red under the pointer. One request then changes them all.
 *
 * A part can also become another kind of thing (D47): the agent then designs and tests it, which
 * takes minutes, so the panel says what it is doing. What it has to say about the change (worse
 * times, a drawback, why it can't work and what would) is shown before the user decides.
 *
 *   const editor = new PartEditor({ view, builtIn });   the shared view, and BuiltInScenes
 *   editor.enter() / exit()     the open scene must be a generated line
 *   editor.update()             every frame: the panel follows its part
 */
const OWNER = 'part-editor';
const PANEL_GAP = 18; // px between the part and its panel
const EDGE = 12; // px kept free at the edges of the view

const POLL_MS = 600;
const TOUCH_MS = 1500; // full frame rate for this long after the view was touched (the camera glides)
const MAX_MESHES = 24; // described to the model
const MOST_PARTS = 40; // chosen at once (agent/editor/context.mjs)
// Shift held this long without another key is for choosing, not for a capital letter.
const SHIFT_MS = 150;

const STAGES = {
  asking: 'Working out the change',
  checking: 'Building the line with it and running it to the end, to check that nothing else changed',
  repairing: 'The check found a problem. Correcting it',
  replacing: 'Designing the new part',
};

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

const list = (items) => el('ul', '', ...items.map((item) => el('li', '', item)));
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

const inMinutes = (seconds) => (seconds < 100 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`);

/** What a replacement does to the pace, measured by the check: null when nothing changed. */
function paceText({ station, unit, line }) {
  const parts = [];
  if (unit.before != null && unit.after != null && unit.before !== unit.after) parts.push(`${station} alone: ${unit.before} s → ${unit.after} s per unit`);
  if (line.before !== line.after) parts.push(`the whole run: ${line.before} s → ${line.after} s`);
  return parts.length ? `Measured: ${parts.join('; ')}.` : 'Measured: the pace stays the same.';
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
    this.similarTint = new SelectionHighlight({ opacity: 0.28 });
    this.wrongTint = new SelectionHighlight({ color: 0xff4d4d, opacity: 0.5 });
    this.more = []; // parts chosen with the first one: [{ path, level, all }]
    this.similar = new Map();
    this.box = new THREE.Box3();
    this.corner = new THREE.Vector3();
    this.onKey = (event) => this.key(event);
    this.onKeyUp = (event) => { if (event.key === 'Shift') this.setAdding(false); };
    this.onBlur = () => this.setAdding(false);
    this.buildDom();
    // Moving the pointer or the camera brings the full frame rate back at once (see calm).
    this.touchedAt = 0;
    ['pointermove', 'pointerdown', 'wheel'].forEach((type) => view.container.addEventListener(type, () => { this.touchedAt = performance.now(); }, { capture: true, passive: true }));
  }

  // ---- In and out ----------------------------------------------------------------------------

  async enter() {
    const { active } = this.builtIn;
    if (this.active || !active) return;
    const ticket = ++this.ticket;
    let state;
    try {
      state = await openLine(active.entry.id);
      if (state.offline) state = { ...state, ...(await loadLineSpecs(active.entry.id)) };
    } catch (error) {
      this.view.status.error(`This line can't be edited: ${error.message}`);
      return;
    }
    // Another scene was opened, or editing ended, while the line loaded.
    if (ticket !== this.ticket || this.builtIn.active !== active) return;
    this.active = true;
    this.line = active.entry.id;
    this.preview = new LinePreview({ builtIn: this.builtIn });
    this.runtime = active.runtime;
    this.take(state);
    if (!['running', 'ready'].includes(this.job?.status)) this.job = null;
    this.setRunning(false);
    this.title.textContent = active.entry.name;
    this.bar.hidden = false;
    document.body.dataset.partEditing = '';
    document.addEventListener('keydown', this.onKey);
    document.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.view.picker.setHandler((hit, event) => (event.shiftKey && this.path ? this.toggleSimilar(hit?.object ?? null) : this.select(hit?.object ?? null)), () => this.runtime.root, {
      owner: OWNER,
      cursor: 'pointer',
      filter: (hit) => isShown(hit.object),
      hover: (hit, event) => this.hover(hit?.object ?? null, event),
      onRelease: () => this.exit(),
    });
    // Edits kept earlier and not saved yet, and an edit still being made.
    await this.task(async () => {
      if (this.job) this.choose(this.job.choice);
      await this.showVersion(this.shownFolder);
      if (this.job?.status === 'running') await this.followJob();
    });
  }

  exit() {
    this.ticket += 1;
    if (!this.active) return;
    this.active = false;
    this.select(null);
    this.hover(null);
    this.bar.hidden = true;
    this.job = null;
    this.preview.close();
    this.builtIn.held = false;
    delete document.body.dataset.partEditing;
    document.removeEventListener('keydown', this.onKey);
    document.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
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
    this.stateText.textContent = running ? 'Running' : 'Paused';
  }

  /**
   * The agent is at work, the line stands still and nobody touches the view. The agent runs and
   * draws the line on this same computer: drawing the page 60 times a second would slow it down
   * several times over on a small one.
   */
  get calm() {
    return this.active && !this.running && this.job?.status === 'running' && performance.now() - this.touchedAt > TOUCH_MS;
  }

  key(event) {
    clearTimeout(this.shiftTimer);
    if (event.key === 'Shift') {
      if (!event.repeat && this.pointer) this.shiftTimer = setTimeout(() => this.setAdding(true), SHIFT_MS);
      return;
    }
    this.setAdding(false);
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (this.locked) return;
    if (this.path) this.select(null);
    else this.exit();
  }

  // ---- The line's versions -------------------------------------------------------------------

  /** An edit is being made, or waits for an answer: the choice of part stays as it is. */
  get locked() {
    return this.working || this.job?.status === 'running' || this.job?.status === 'ready';
  }

  /** The folder to show: the candidate, else the edits kept so far, else (null) the line as built. */
  get shownFolder() {
    return (this.job?.status === 'ready' && this.job.folder) || this.state.folder || null;
  }

  /** Chooses the parts an edit was asked for before the page was left. */
  choose([first, ...more]) {
    ({ path: this.path, level: this.level, all: this.all } = this.recall(first));
    this.more = more.map((part) => this.recall(part));
  }

  recall({ station, path, all }) {
    const top = station ? this.stations.find((item) => item.folder === station)?.root : this.runtime.root;
    const object = this.find(top, path) ?? top;
    const found = this.describe(object) ?? { object, place: 'station', product: !station, levels: [{ object, id: object.name, name: path.at(-1)?.name ?? object.name, kind: 'station', alike: [object] }] };
    return { path: found, level: Math.max(0, found.levels.findIndex((level) => level.object === object)), all };
  }

  /**
   * The same part in the version shown now; the nearest part above it when an edit removed it. A
   * product may have moved on to another station, so then any one of its name will do.
   */
  find(top, path) {
    for (let length = path.length; length > 0; length -= 1) {
      const object = objectAt(top, path.slice(0, length));
      if (object) return object;
    }
    let found = null;
    this.runtime.root.traverse((object) => { if (path.length && object.name === path.at(-1).name) found ??= object; });
    return found;
  }

  /** The line as the server has it now. */
  take(state) {
    this.state = state;
    this.job = state.job ?? null;
    this.bindStations();
    this.renderBar();
  }

  /** The stations of the version shown, with its own spec: a replaced part has another name there. */
  bindStations() {
    const { job, state } = this;
    const shown = job?.stations && job.folder === this.preview.folder ? job.stations : state.stations;
    this.stations = shown.map((station, index) => ({ ...station, root: this.runtime.stationRoots[index] }));
  }

  /** Shows a version, with the same part chosen in it. */
  async showVersion(folder) {
    const { ticket } = this;
    const chosen = this.items.map(({ path, level, all }) => {
      const steps = this.stepsOf(path.levels[level].object);
      return { ...steps, all, at: this.stations.indexOf(steps.station) };
    });
    this.hover(null);
    this.selectTint.clear();
    const runtime = await this.preview.show(folder ?? null);
    if (!runtime || ticket !== this.ticket) return;
    this.runtime = runtime;
    this.bindStations();
    const [first, ...more] = chosen.map(({ station, path: steps, all, at }) => {
      const top = station ? this.stations[at].root : runtime.root;
      const object = steps.length ? this.find(top, steps) : top;
      const path = object && this.describe(object);
      return path && { path, level: Math.max(0, path.levels.findIndex((item) => item.object === object)), all };
    });
    // Not there at this moment (a finished car): the panel keeps what was chosen.
    if (first) ({ path: this.path, level: this.level, all: this.all } = first);
    this.more = more.filter(Boolean);
    this.findSimilar();
    this.setRunning(this.running);
    this.renderPanel();
    this.tint();
  }

  /** Runs one action with the buttons off; what goes wrong is said in the panel. */
  async task(work) {
    if (this.working) return;
    const { ticket } = this;
    this.working = true;
    this.renderPanel();
    this.renderBar();
    try {
      await work();
    } catch (error) {
      if (ticket === this.ticket) this.say(error.message, 'bad');
    } finally {
      this.working = false;
      if (ticket === this.ticket && this.active) {
        this.renderPanel();
        this.renderBar();
      }
    }
  }

  /** A line of text for the user, in the panel when a part is chosen and in the bar otherwise. */
  say(text, tone = '') {
    this.message = text && { text, tone };
    this.renderPanel();
    this.renderBar();
  }

  send() {
    const request = this.request.value.trim();
    if (!request || this.job?.status === 'running') return undefined;
    const parts = this.items.map((item) => this.describeChoice(item));
    const body = { ...(parts.length > 1 ? { parts } : parts[0]), request };
    return this.task(async () => {
      this.message = null;
      this.take(await act(this.line, 'edit', body));
      await this.followJob();
    });
  }

  async followJob() {
    const { ticket, line } = this;
    while (this.job?.status === 'running') {
      this.renderPanel();
      await new Promise((resolve) => { setTimeout(resolve, POLL_MS); });
      const state = await lineState(line);
      if (ticket !== this.ticket) return;
      this.take(state);
    }
    const { job } = this;
    const last = this.preview.folder;
    await this.showVersion(this.shownFolder);
    if (last !== this.preview.folder && last !== this.state.folder) this.preview.forget(last);
    if (ticket !== this.ticket) return;
    if (job?.status === 'ready') this.request.value = '';
  }

  /** Keep, discard or undo: the server answers with the line as it then is. */
  answer(action, body) {
    return this.task(async () => {
      const { ticket } = this;
      const candidate = this.job?.folder;
      const state = await act(this.line, action, body);
      if (ticket !== this.ticket) return;
      this.message = null;
      this.take(state);
      await this.showVersion(this.shownFolder);
      if (action === 'discard') this.preview.forget(candidate);
    });
  }

  stop() {
    // The job ends as 'stopped'; followJob sees it.
    act(this.line, 'stop').catch((error) => this.say(error.message, 'bad'));
  }

  save() {
    return this.task(async () => {
      const { saved } = await act(this.line, 'save');
      // New files make the dev server reload the page by itself, so this comes first.
      rememberLastScene(`builtin:${saved}`);
      this.say(`Saved as ${saved}. Opening it…`);
      if (await listed(saved)) window.location.assign(`${window.location.pathname}?scene=${saved}`);
      else this.say(`Saved as ${saved}. Reload the page to open it.`);
    });
  }

  /** Where an object is in the line shown now, to find it again in another version. */
  stepsOf(object) {
    return stepsTo(object, { root: this.runtime.root, stations: this.stations });
  }

  /** A chosen part as the server and the model need it. */
  describeChoice({ path: chosen, level: index, all }) {
    const level = chosen.levels[index];
    const { station, path } = this.stepsOf(level.object);
    const meshes = [];
    const size = (object) => this.box.setFromObject(object).getSize(this.corner).toArray();
    level.object.traverse((object) => {
      if (!object.isMesh || object.userData.helper || meshes.length >= MAX_MESHES) return;
      const material = [object.material].flat()[0];
      meshes.push({ name: object.name, size: size(object), color: material.color && `#${material.color.getHexString()}`, metalness: material.metalness, roughness: material.roughness });
    });
    return {
      station: chosen.product ? null : station?.folder ?? null,
      product: chosen.product,
      path,
      name: level.name,
      all,
      count: level.alike.length,
      size: size(level.object),
      meshes,
    };
  }

  // ---- Pointing and choosing -----------------------------------------------------------------

  describe(object) {
    return object ? partPath(object, { root: this.runtime.root, stations: this.stations }) : null;
  }

  hover(object, event) {
    this.pointer = event ? { object, event } : null;
    this.setAdding(Boolean(event?.shiftKey), { again: false });
    if (this.adding) {
      this.hoverSimilar(object, event);
      return;
    }
    const path = this.locked ? null : this.describe(object);
    const tinted = path ? object : null;
    if (this.hovered !== tinted) {
      this.hovered = tinted;
      this.hoverTint.set(path ? [object] : []);
    }
    this.label.hidden = !path;
    if (!path) return;
    const part = path.levels.at(-1);
    const machine = path.levels.findLast((level) => level.kind !== 'part' && level !== part);
    this.label.replaceChildren(el('strong', '', part.name), machine ? ` ${machine.name}` : '');
    this.placeLabel(event);
  }

  placeLabel(event) {
    const frame = this.view.container.getBoundingClientRect();
    this.label.style.transform = `translate(${event.clientX - frame.left + 14}px, ${event.clientY - frame.top + 16}px)`;
  }

  // ---- Choosing similar parts with Shift -------------------------------------------------------

  /** Everything chosen: the first part, then the ones added to it. */
  get items() {
    return this.path ? [{ path: this.path, level: this.level, all: this.all }, ...this.more] : [];
  }

  /** The objects one choice is about. The belts between stations are one setting, so all of them. */
  objectsOf({ path, level: index, all }) {
    if (path.place === 'line') return this.runtime.root.children.filter((child) => this.describe(child)?.place === 'line');
    const level = path.levels[index];
    return all ? level.alike : [level.object];
  }

  findSimilar() {
    const key = this.path && similarKeys(this.path, this.level)[0];
    this.similar = findSimilar(key, { root: this.runtime.root, stations: this.stations, shown: isShown });
  }

  /** Shift is down over the view: what can be added is tinted, until it is let go. */
  setAdding(on, { again = true } = {}) {
    clearTimeout(this.shiftTimer);
    const adding = Boolean(on && this.active && this.path && !this.locked);
    if (adding === Boolean(this.adding)) return;
    this.adding = adding;
    this.hovered = null;
    this.hoverTint.clear();
    this.wrongTint.clear();
    this.label.classList.remove('is-wrong');
    if (adding) this.findSimilar();
    this.tintSimilar();
    if (again && this.pointer) this.hover(this.pointer.object, { clientX: this.pointer.event.clientX, clientY: this.pointer.event.clientY, shiftKey: adding });
  }

  tintSimilar() {
    const chosen = new Set(this.targets);
    this.similarTint.set(this.adding ? [...this.similar.keys()].filter((object) => !chosen.has(object)) : []);
  }

  hoverSimilar(object, event) {
    const pointed = object && this.describe(object);
    const part = object && partOf(object, this.similar);
    const chosen = part && this.targets.includes(part);
    this.label.hidden = !pointed;
    this.label.classList.toggle('is-wrong', Boolean(pointed && !part));
    if (this.hovered !== (part ?? object)) {
      this.hovered = part ?? object;
      this.hoverTint.set(part && !chosen ? [part] : []);
      this.wrongTint.set(pointed && !part ? [object] : []);
    }
    if (!pointed) return;
    const name = (part ? this.similar.get(part) : pointed).levels.at(-1).name;
    this.label.replaceChildren(el('strong', '', name), ` ${part ? `Click to ${chosen ? 'remove' : 'add'}` : this.whyNot(pointed)}`);
    this.placeLabel(event);
  }

  whyNot(pointed) {
    if (this.path.product) return 'The product is changed on its own';
    if (pointed.product) return 'The product can’t be added to machine parts';
    if (!this.similar.size) return 'Choose a machine or a part first, not the whole station';
    return `Not similar to ${this.path.levels[this.level].name}`;
  }

  /** Shift+click: adds a similar part, or takes a chosen one out. */
  toggleSimilar(object) {
    if (!this.active || this.locked) return;
    this.setAdding(true, { again: false });
    const part = object && partOf(object, this.similar);
    if (!part) return;
    const { items } = this;
    const at = items.findIndex((item) => this.objectsOf(item).includes(part));
    if (at >= 0) {
      if (items.length > 1) this.setItems(items.filter((_, index) => index !== at));
    } else if (items.length >= MOST_PARTS) this.say(`At most ${MOST_PARTS} parts can be changed at once.`, 'warn');
    else {
      const path = this.similar.get(part);
      this.setItems([...items, { path, level: path.levels.length - 1, all: false }]);
    }
    // The label under the pointer says what another click would do.
    if (this.pointer) this.hoverSimilar(this.pointer.object, this.pointer.event);
  }

  selectAllSimilar() {
    const groups = groupAlike(this.similar);
    const items = groups.filter(({ path }, index) => path.place !== 'line' || groups.findIndex((other) => other.path.place === 'line') === index)
      .map(({ path, all }) => ({ path, level: path.levels.length - 1, all }));
    if (items.length > MOST_PARTS) {
      this.say(`There are too many of them to change at once (at most ${MOST_PARTS}).`, 'warn');
      return;
    }
    // The part chosen first stays first, with the panel beside it.
    const { object } = this.path.levels[this.level];
    const own = items.findIndex((item) => this.objectsOf(item).includes(object));
    const first = { path: this.path, level: this.level, all: items[own]?.all ?? this.all };
    this.setItems([first, ...items.filter((_, index) => index !== own)]);
  }

  setItems([first, ...more]) {
    if (this.job) this.job = null;
    this.message = null;
    ({ path: this.path, level: this.level, all: this.all } = first);
    this.more = more;
    this.hovered = null;
    this.renderPanel();
    this.tint();
    this.tintSimilar();
    this.request.focus({ preventScroll: true });
  }

  select(object) {
    if (this.active && this.locked) return;
    if (this.job) this.job = null; // a refusal or an error of the part chosen before
    this.message = null;
    this.more = [];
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
    this.more = [];
    this.findSimilar();
    this.renderPanel();
    this.tint();
    this.request.focus({ preventScroll: true });
  }

  /** The objects the change is about. */
  get targets() {
    return this.items.flatMap((item) => this.objectsOf(item));
  }

  /** The tint marks what is chosen, but would hide the very colour a preview is about. */
  tint() {
    this.selectTint.set(this.job?.status === 'ready' ? [] : this.targets);
  }

  // ---- The panel -----------------------------------------------------------------------------

  buildDom() {
    this.title = el('strong', '');
    this.stateText = el('span', 'pe-state');
    this.runButton = button('pe-button', '', () => this.setRunning(!this.running));
    this.undoButton = button('pe-button', 'Undo', () => this.answer('undo'), Undo2);
    this.saveButton = button('pe-button is-primary', 'Save line', () => this.save(), Save);
    this.barNote = el('span', 'pe-bar-label');
    this.barNote.setAttribute('role', 'status');
    this.bar = el('div', 'pe-bar', el('span', 'pe-bar-label', 'Editing'), this.title, this.barNote, this.stateText, this.runButton, this.undoButton, this.saveButton, button('pe-button', 'Done', () => this.exit()));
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
    this.similarButton = button('pe-button', '', () => this.selectAllSimilar());
    this.chips = el('div', 'pe-chips');
    this.chips.setAttribute('aria-label', 'Chosen parts');
    this.note = el('p', 'pe-note');
    this.request = el('textarea', 'pe-request');
    this.request.rows = 3;
    this.request.maxLength = 1000;
    this.request.setAttribute('aria-label', 'What should change');
    this.request.addEventListener('input', () => this.renderActions());
    this.request.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      this.send();
    });
    this.sendButton = button('pe-button is-primary', 'Preview change', () => this.send());
    this.stopButton = button('pe-button', 'Stop', () => this.stop());
    this.discardButton = button('pe-button', 'Discard', () => this.answer('discard', { n: this.job.n }));
    this.keepButton = button('pe-button is-primary', 'Keep', () => this.answer('keep', { n: this.job.n }));
    // What an edit did, or why there is none.
    this.result = el('div', 'pe-result');
    this.result.setAttribute('role', 'status');
    this.beforeButton = button('pe-toggle', 'Before', () => this.compare(this.state.folder));
    this.afterButton = button('pe-toggle', 'After', () => this.compare(this.job.folder));
    this.toggle = el('div', 'pe-compare', this.beforeButton, this.afterButton);
    this.toggle.setAttribute('role', 'group');
    this.toggle.setAttribute('aria-label', 'Compare');
    this.closeButton = button('pe-close', '', () => this.select(null), X);
    this.closeButton.setAttribute('aria-label', 'Close');
    this.panel = el('section', 'pe-panel', el('div', 'pe-head', this.crumbs, this.closeButton), this.facts, this.chips, this.allRow, this.similarButton, this.result, this.toggle, this.request, this.note, el('div', 'pe-actions', this.stopButton, this.discardButton, this.sendButton, this.keepButton));
    this.panel.setAttribute('aria-label', 'Change this part');
    this.panel.hidden = true;
    this.stage = el('div', 'pe-stage');
    this.view.container.append(this.stage, this.bar, this.label, this.panel);
  }

  /** The same line before and after the edit. */
  compare(folder) {
    return this.task(() => this.showVersion(folder));
  }

  renderBar() {
    if (!this.active) return;
    const { edits = [] } = this.state;
    const busy = Boolean(this.locked);
    this.barNote.textContent = this.message && !this.path ? this.message.text : edits.length ? plural(edits.length, 'edit') : '';
    this.barNote.title = edits.map((edit) => edit.request).reverse().join('\n');
    this.undoButton.hidden = !edits.length;
    this.saveButton.hidden = !edits.length;
    this.undoButton.disabled = busy;
    this.saveButton.disabled = busy;
  }

  renderActions() {
    const { status } = this.job ?? {};
    const ready = status === 'ready';
    const running = status === 'running';
    const cannot = Boolean(this.state.offline) || this.working;
    this.request.disabled = cannot || running;
    this.sendButton.hidden = running;
    this.sendButton.disabled = cannot || !this.request.value.trim();
    this.sendButton.lastChild.textContent = ready ? 'Try again' : 'Preview change';
    this.sendButton.classList.toggle('is-primary', !ready);
    this.stopButton.hidden = !running;
    this.discardButton.hidden = !ready;
    this.keepButton.hidden = !ready;
    this.discardButton.disabled = this.working;
    this.keepButton.disabled = this.working;
    this.closeButton.hidden = Boolean(this.locked);
    this.toggle.hidden = !ready;
    this.beforeButton.disabled = this.working;
    this.afterButton.disabled = this.working;
  }

  /** What the last edit did, is doing, or why it didn't happen. */
  renderResult() {
    const { job, message } = this;
    const parts = [];
    let tone = '';
    if (message) {
      parts.push(el('p', '', message.text));
      tone = message.tone;
    } else if (job?.status === 'running') {
      const seconds = Math.max(0, Math.round((Date.now() - new Date(job.startedAt)) / 1000));
      parts.push(el('p', '', `“${job.request}”`), el('p', 'pe-progress', `${job.doing ?? STAGES[job.stage] ?? 'Starting'}… ${inMinutes(seconds)}`));
      if (job.stage === 'replacing') parts.push(el('p', 'pe-also', 'A new kind of part is designed, built and tested on the line. That takes several minutes.'));
    } else if (job?.status === 'ready') {
      tone = 'good';
      parts.push(el('p', '', job.message), ...this.adviceParts(job));
      if (job.times) parts.push(el('p', 'pe-also', paceText(job.times)));
      if (job.also.length) parts.push(el('p', 'pe-also', `Changed with it: ${job.also.slice(0, 5).join(', ')}${job.also.length > 5 ? ` and ${job.also.length - 5} more` : ''}.`));
      if (job.untouched?.length) parts.push(el('p', 'pe-also', `Stayed as before: ${job.untouched.join(', ')}.`));
      if (job.lines.length) parts.push(el('details', '', el('summary', '', `${plural(job.lines.length, 'line')} of the spec`), list(job.lines)));
    } else if (job?.status === 'refused') {
      tone = 'warn';
      parts.push(el('p', '', job.message), ...this.adviceParts(job));
    } else if (job?.status === 'failed') {
      tone = 'bad';
      parts.push(el('p', '', job.error));
    } else if (job?.status === 'stopped') parts.push(el('p', '', 'Stopped. Nothing was changed.'));
    this.result.hidden = !parts.length;
    this.result.className = `pe-result${tone && ` is-${tone}`}`;
    // The details stay open while the panel is drawn again.
    const open = this.result.querySelector('details')?.open;
    this.result.replaceChildren(...parts);
    if (open && this.result.querySelector('details')) this.result.querySelector('details').open = true;
  }

  /** What the agent wants the user to know before deciding, and what it would do instead. */
  adviceParts({ advice, suggestions = [] }) {
    const parts = [];
    if (advice) parts.push(el('p', 'pe-advice', el('strong', '', 'Worth knowing: '), advice));
    if (suggestions.length) {
      parts.push(el('p', 'pe-also', 'You could ask for this instead:'), el('div', 'pe-suggestions', ...suggestions.map((text) => button('pe-suggestion', text, () => {
        this.request.value = text;
        this.renderActions();
        this.request.focus({ preventScroll: true });
      }))));
    }
    return parts;
  }

  noteText() {
    if (this.state.offline) return this.state.offline;
    if (this.job?.status === 'ready') return 'Keep it, or say what is not right yet.';
    const { runsOn, model } = this.state.crew;
    const by = runsOn === 'mock' ? 'On Mock, no Claude: a colour, darker or lighter, shiny or matte, a size ("20 % bigger") or hide it.' : `Claude ${model[0].toUpperCase()}${model.slice(1)}, on your plan. ${this.more.length ? 'One change for all of them: colour, size or shape.' : 'Change how it looks, or replace it with another kind of part.'}`;
    const belts = this.items.some(({ path }) => path.place === 'line') ? 'The belts between stations change together, in width and colour only. ' : '';
    if (belts) return `${belts}${by}`;
    return this.path.product ? `This is the product: every station will show the change. ${by}` : by;
  }

  renderChips(several) {
    this.chips.hidden = !several;
    this.chips.replaceChildren(...(several ? this.items : []).map((item, index) => {
      const level = item.path.levels[item.level];
      const count = this.objectsOf(item).length;
      const name = `${item.path.station ? `${item.path.station.code} ` : ''}${level.name}${count > 1 ? ` × ${count}` : ''}`;
      const remove = button('pe-chip-remove', '×', () => this.setItems(this.items.filter((_, at) => at !== index)));
      remove.setAttribute('aria-label', `Remove ${name}`);
      remove.disabled = Boolean(this.locked);
      return el('span', 'pe-chip', name, remove);
    }));
  }

  renderPanel() {
    this.panel.hidden = !this.path;
    if (!this.path) return;
    const { levels } = this.path;
    const level = levels[this.level];
    this.crumbs.replaceChildren(...levels.map((item, index) => {
      const crumb = button('pe-crumb', item.name, () => this.chooseLevel(index));
      crumb.disabled = Boolean(this.locked);
      crumb.title = `${KINDS[item.kind]}: ${item.id}`;
      if (index === this.level) crumb.setAttribute('aria-current', 'true');
      return crumb;
    }));
    const size = this.box.setFromObject(level.object).getSize(this.corner).toArray();
    const several = this.more.length > 0;
    const count = this.targets.length;
    this.facts.textContent = several ? `${count} similar parts chosen` : `${KINDS[level.kind]} · ${metres(size)}`;
    this.renderChips(several);
    const rest = [...this.similar.keys()].filter((object) => !this.targets.includes(object)).length;
    this.similarButton.hidden = Boolean(this.locked) || !rest;
    this.similarButton.textContent = `Select all ${count + rest} similar parts`;
    this.similarButton.title = 'Or hold Shift and click the ones you want';
    this.allInput.checked = this.all;
    this.allInput.disabled = Boolean(this.locked);
    this.allRow.hidden = several || level.alike.length < 2;
    this.allText.textContent = `All ${level.alike.length} “${level.name}” here`;
    this.renderResult();
    this.note.textContent = this.noteText();
    const shown = this.preview.folder;
    this.beforeButton.setAttribute('aria-pressed', String(shown === (this.state.folder ?? null)));
    this.afterButton.setAttribute('aria-pressed', String(shown === this.job?.folder));
    this.renderActions();
  }

  // ---- Every frame ---------------------------------------------------------------------------

  update() {
    if (!this.active || !this.path) return;
    const { object } = this.path.levels[this.level];
    // A car that was finished, or a part a station took away, is no longer in the scene. The panel
    // of an edit stays where it is until it is answered.
    if (!this.describe(object)) {
      if (!this.locked) this.select(null);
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
