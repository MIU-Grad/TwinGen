import { getAssetConfig } from '../assets/AssetRegistry.js';
import { getBuiltInScene } from './registry.js';
import { LoadingScreen } from './LoadingScreen.js';

// Built-in scenes: production lines built in code (this folder). Unlike scenes made in the
// editor they can't be changed, only run: Start, Reset, Speed and a live status read-out, all in
// one sidebar card that each scene fills from its `fields`. Which scenes exist comes from the
// stations' manifest files (registry.js); a scene's code loads the first time it is opened.
//
// One is shown at a time. Station 3 and the factory get their own copy of the ABB robot with its
// built-in rig, so Machine mode's model is never borrowed and joint edits there can't break them.

const ROBOT_ID = 'abb_irb6760';
// The status read-out changes every frame; people can't read faster than this anyway.
const STATUS_REFRESH_SECONDS = 0.1;

export class BuiltInScenes {
  // context: { scene, renderer, cameraManager, controls, container, floor } for building scenes.
  // ui: the built-in scene card. onShown(root) fits floor and lights to a scene once it shows.
  constructor({ context, templates, ui, onShown, onError }) {
    this.context = context;
    this.templates = templates;
    this.ui = ui;
    this.onShown = onShown;
    this.onError = onError;
    this.runtimes = new Map();
    this.active = null;
    this.robot = null;
    this.opening = 0;
    this.refreshTimer = 0;
    // The test address (src/verify/TestAddress.js) holds the clock: the open scene then moves
    // only when the harness advances it, not with the frame loop.
    this.held = false;
    this.loading = typeof document !== 'undefined' ? new LoadingScreen(context.container) : null;

    // Start and Reset show their effect at once rather than at the next status refresh.
    ui.start.addEventListener('click', () => {
      this.active?.runtime.start();
      this.renderStatus();
    });
    ui.reset.addEventListener('click', () => {
      this.active?.runtime.reset();
      this.renderStatus();
    });
    ui.speed.addEventListener('change', () => this.active?.runtime.setSpeed(Number(ui.speed.value)));
    ui.debug.addEventListener('change', () => this.active?.runtime.setDebug?.(ui.debug.checked));
  }

  get activeId() {
    return this.active?.entry.id || null;
  }

  // One runtime per scene, built the first time it opens (its code loads then). A failed build
  // is forgotten, so opening the scene again tries again.
  runtimeFor(entry) {
    if (!this.runtimes.has(entry.id)) {
      const building = (async () => {
        const runtime = await entry.create(this.context);
        // A line knows its scene id, so it can look up its own SimPy run (src/sim/address.js, batch 8).
        if (runtime.line) runtime.line.slug = entry.id;
        this.follow(runtime);
        return runtime;
      })();
      building.catch(() => this.runtimes.delete(entry.id));
      this.runtimes.set(entry.id, building);
    }
    return this.runtimes.get(entry.id);
  }

  // Kept per scene: the first report comes while the scene is still opening.
  follow(runtime) {
    runtime.listen((status, running) => { runtime.latest = { status, running }; });
  }

  /**
   * Shows another runtime of the open scene in its place (a version of a line being edited), with
   * the camera where it is. A runtime starts from its beginning when it is shown.
   */
  async swap(runtime) {
    const { cameraManager, controls } = this.context;
    const { camera } = cameraManager;
    const at = [camera.position.clone(), controls.target.clone()];
    this.active.runtime.hide();
    this.active.runtime = runtime;
    await runtime.show();
    // The scene was closed meanwhile.
    if (this.active?.runtime !== runtime) return;
    runtime.setSpeed(Number(this.ui.speed.value));
    this.onShown?.(runtime.root);
    camera.position.copy(at[0]);
    controls.target.copy(at[1]);
    controls.update();
    this.renderStatus();
  }

  // The ABB copy Station 3 and the factory share (only one of them is shown at a time).
  async loadRobot() {
    if (!this.robot) {
      const config = getAssetConfig(ROBOT_ID);
      this.robot = await this.templates.createInstance(config, { rig: config.rig });
    }
    return this.robot;
  }

  async open(id) {
    const entry = getBuiltInScene(id);
    if (!entry) return false;
    this.close();
    const ticket = ++this.opening;
    // Cover the view before anything is built, so a half-built scene never shows.
    await this.loading?.show({ title: entry.name, subtitle: entry.type });
    if (ticket !== this.opening) return false;
    this.renderCard(entry);
    let runtime;
    try {
      runtime = await this.runtimeFor(entry);
      if (ticket !== this.opening) return false;
      const robot = entry.robot ? await this.loadRobot() : null;
      if (ticket !== this.opening) return false;
      await runtime.show(robot);
    } catch (error) {
      console.error(`${entry.name} could not be opened.`, error);
      this.onError?.(`Couldn't open ${entry.name}: ${error.message || 'unknown error'}`);
      this.ui.card.hidden = true;
      if (ticket === this.opening) this.loading?.hideNow();
      return false;
    }
    // Leaving (or opening another scene) while this one was still loading.
    if (ticket !== this.opening) {
      runtime.hide();
      return false;
    }
    this.active = { entry, runtime };
    runtime.setSpeed(Number(this.ui.speed.value));
    this.onShown?.(runtime.root);
    this.renderStatus();
    this.loading?.hide();
    return true;
  }

  close() {
    this.opening += 1;
    this.loading?.hideNow();
    if (!this.active) {
      this.ui.card.hidden = true;
      return;
    }
    this.active.runtime.hide();
    this.active = null;
    this.ui.card.hidden = true;
    this.ui.debug.checked = false;
  }

  // ---- Sidebar card -----------------------------------------------------------------------

  renderCard(entry) {
    const { ui } = this;
    ui.title.textContent = entry.name;
    ui.description.textContent = entry.description;
    ui.debugRow.hidden = !entry.debug;
    ui.debug.checked = false;
    ui.start.disabled = false;
    this.valueCells = entry.fields.map(([label]) => {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      term.textContent = label;
      const value = document.createElement('dd');
      value.textContent = '—';
      row.append(term, value);
      return { row, value };
    });
    ui.status.replaceChildren(...this.valueCells.map(({ row }) => row));
    ui.card.hidden = false;
    ui.card.open = true;
  }

  renderStatus() {
    const latest = this.active?.runtime.latest;
    if (!latest) return;
    const { status, running } = latest;
    this.active.entry.fields.forEach(([, read], index) => {
      let text;
      try {
        text = String(read(status) ?? '—');
      } catch {
        text = '—';
      }
      const cell = this.valueCells[index].value;
      if (cell.textContent !== text) cell.textContent = text;
    });
    this.ui.start.disabled = running;
  }

  update(deltaTime) {
    if (!this.active) return;
    if (!this.held) this.active.runtime.update(deltaTime);
    this.refreshTimer += deltaTime;
    if (this.refreshTimer >= STATUS_REFRESH_SECONDS) {
      this.refreshTimer = 0;
      this.renderStatus();
    }
  }
}
