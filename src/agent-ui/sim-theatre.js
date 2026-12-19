// The shift theatre (Simulation step, batch 8; SimPlan.md section 6b): one SimPy shift played on
// the line's real 3D stations, with a clock you speed up, pause and scrub, the KPIs so far in a
// glass overlay, each station's state in its lane, and compare mode: two settings on the same seed,
// one 3D view, an A | B switch. Every number is read (sim/twinsim/timeline.py, the shift's log,
// results.json); see theatre-model.js.
//
// Full screen (the button on the stage, or F): the theatre fills the window (and the screen, where
// the browser lets it), the 3D line in the middle, a card above each station with its KPIs so far,
// a Simulation card at the left (the run, the shift, the line now, the 30-shift verdict), the
// stations' KPI cards at the right, and the clock, the picks and the timeline docked round it.
// Esc or the button leaves it. It never opens by itself.
//
// The page repaints by replacing its DOM; the theatre is built once per build and line and moved
// into each new page, so the 3D view, its clock and its camera carry on through repaints.
import { api } from './api.js';
import { h, icon, toast } from './dom.js';
import { cash, num, pct, signed, stationRows, versus } from './sim-model.js';
import {
  WHICH, capacityBadges, clock, hudAt, markersOf, momentFor, nextMarker, pickSeed, seedStanding, shiftTable,
  stateCounts, stationsAt, unbuildable,
} from './theatre-model.js';
import { differing, firstSplit, stationStates, statesAt } from '../sim/shiftStates.js';
import { SPEEDS, STATE_SPEED, ShiftPlayer } from '../sim/ShiftPlayer.js';
import { PartEditor } from '../part-editor/PartEditor.js';
import { EditorHud, botMark } from './editor-hud.js';

const STATE_WORDS = { working: 'Working', starved: 'Starved', blocked: 'Blocked', down: 'Down', break: 'Break', idle: 'Idle' };
const STATE_ICONS = { working: 'zap', starved: 'hourglass', blocked: 'circle-stop', down: 'wrench', break: 'clock', idle: 'minus' };
const LANE_COLOURS = { busy: '#00c1b6', starved: '#56616e', blocked: '#f0b429', down: '#ff6b6b', break: '#2a2f37' };
const KIND_WORDS = { base: 'Base case', investment: 'Investment', whatif: 'What-if', analyst: 'Analyst', saved: 'Saved' };

let current = null;

/** The theatre for this build's line (built the first time, then the same one each repaint). */
export function theatreView(state, sim, results, actions) {
  const key = `${state.build.id}:${sim.line}:${sim.rev}`;
  if (!current || current.key !== key) {
    const keep = current?.key.split(':').slice(0, 2).join(':') === key.split(':').slice(0, 2).join(':') ? current.pick : null;
    current?.dispose();
    current = new Theatre(key, keep);
  }
  current.update(state, sim, results, actions);
  return current.el;
}

/** "Show me": from a card, a chart, a station, a what-if or the report. */
export function showInTheatre(request) {
  current?.show(request);
}

/** A clock for when there is no 3D view (no WebGL, or the line's scene is missing): the lanes and numbers still play. */
class PlainClock {
  constructor(end, start) { Object.assign(this, { time: start, end, start, speed: 1, playing: false, seeking: 0 }); }
  play() { if (this.time >= this.end) this.time = this.start; this.playing = true; }
  pause() { this.playing = false; }
  setSpeed(speed) { this.speed = speed; }
  frame(dt) {
    if (!this.playing) return;
    this.time = Math.min(this.end, this.time + Math.min(dt, 0.1) * this.speed);
    if (this.time >= this.end) { this.playing = false; this.onEnd?.(); }
  }
  seekNow(t) { this.time = Math.max(0, Math.min(this.end, t)); }
  async seek(t) { this.seekNow(t); return true; }
}

/**
 * The adapter that lets the shared PartEditor work inside ShiftStage. The editor deliberately
 * knows nothing about Simulation: it receives the same small BuiltInScenes-like surface as the
 * normal Scene tab, while this adapter keeps the theatre's line and renderer in sync.
 */
class SimulationEditorHost {
  constructor(theatre, stage) {
    this.theatre = theatre;
    this.stage = stage;
    this.active = { entry: { id: theatre.line, name: theatre.state?.build?.title || 'Production line' }, runtime: stage.runtime };
    this.context = {
      scene: stage.scene,
      renderer: stage.renderer,
      cameraManager: { camera: stage.camera },
      controls: stage.controls,
      container: stage.container,
      floor: stage.floor,
    };
    this.held = false;
    this.follow(stage.runtime);
    this.view = {
      // The editor HUD belongs to the theatre surface, not only the canvas host. This keeps its
      // chat/request panel above the full-screen KPI overlays and lets it use the whole stage for
      // positioning beside the selected part.
      container: theatre.refs.stage,
      cameraManager: this.context.cameraManager,
      picker: stage.picker,
      status: { error: (message) => toast(message, 'error') },
    };
  }

  follow(runtime) {
    runtime.listen((status, running) => { runtime.latest = { status, running }; });
  }

  async swap(runtime) {
    const previous = this.active.runtime;
    if (previous !== runtime) previous.hide();
    this.active.runtime = runtime;
    await runtime.show();
    if (this.active.runtime !== runtime) return;
    this.stage.runtime = runtime;
    this.stage.line = runtime.line;
    this.stage.line.slug = this.theatre.line;
    this.stage.picker.camera = this.stage.camera;
    this.stage.frame({ fly: false });
  }

  update(deltaTime) {
    if (!this.active?.runtime || this.held) return;
    this.active.runtime.update(deltaTime);
  }
}

class Theatre {
  constructor(key, keep) {
    this.key = key;
    [this.buildId, this.line] = key.split(':');
    this.pick = keep ?? { a: 'base', b: null, which: 'typical', seed: null, view: 'a' };
    this.cache = new Map();
    this.data = { a: null, b: null, motion: null };
    this.station = null;
    this.speed = 1;
    this.look = { twin: false, hall: false }; // the 3D's looks, kept across repaints
    this.loading = null;
    this.error = null;
    this.rewind = null;
    this.visible = true;
    this.frameAt = 0;
    this.lastTable = 0;
    this.loop = this.loop.bind(this);
    this.build();
  }

  // ---------- the DOM, built once ----------

  build() {
    const r = (this.refs = {});
    r.pickBar = h('div', { class: 'ag-th-picks' });
    r.stageHost = h('div', { class: 'ag-th-3d' });
    r.pills = h('div', { class: 'ag-th-pills', 'aria-hidden': 'true' });
    r.clock = h('strong', { class: 'ag-th-clock' }, '00:00:00');
    r.clockOf = h('span', { class: 'ag-th-clock-of' }, '/ 08:00:00');
    r.status = h('span', { class: 'ag-th-status' }, 'Ready');
    r.eyebrow = h('span', { class: 'ag-th-eyebrow' }, 'Shift');
    r.progress = h('i', {});
    r.hudLeft = h('div', { class: 'ag-th-glass ag-th-hud-left' },
      r.eyebrow,
      h('div', { class: 'ag-th-clock-row' }, r.clock, r.clockOf),
      h('div', { class: 'ag-th-progress' }, r.progress),
      r.status);
    r.tiles = {};
    const tile = (id, label) => {
      const value = h('strong', {}, '–');
      const sub = h('span', {}, '');
      r.tiles[id] = { value, sub, el: h('div', { class: `ag-th-tile ag-th-tile-${id}` }, h('em', {}, label), value, sub) };
      return r.tiles[id].el;
    };
    r.hudRight = h('div', { class: 'ag-th-glass ag-th-hud-right' },
      tile('good', 'Good cars'), tile('oee', 'OEE so far'), tile('down', 'Down'), tile('scrap', 'Scrap'),
      tile('throughput', 'Throughput'), tile('mtbf', 'MTBF'), tile('mttr', 'MTTR'));
    r.switch = h('div', { class: 'ag-th-switch', role: 'group', 'aria-label': 'Which scenario the 3D shows' });
    r.banner = h('p', { class: 'ag-th-glass ag-th-banner', hidden: true });
    r.overlay = h('div', { class: 'ag-th-overlay', hidden: true });
    r.panel = h('aside', { class: 'ag-th-glass ag-th-panel', hidden: true });
    r.speedHint = h('span', { class: 'ag-th-glass ag-th-speedhint', hidden: true }, icon('zap', 12), 'Fast: each step jumps to its end; the colours show every state');
    // Full screen: its button, and the HUD cards it shows at the sides.
    r.fsBtn = h('button', { type: 'button', class: 'ag-th-glass ag-th-fsbtn', title: 'Full screen: the twin fills the screen, with every station\'s KPIs (F)', onclick: () => this.toggleFull() });
    r.editBtn = h('button', { type: 'button', class: 'ag-th-editbtn', title: 'Open the Editor Agent: select a part and say what to change', onclick: () => this.toggleEditor() });
    r.fsInfo = h('aside', { class: 'ag-th-glass ag-th-fs-card ag-th-fs-info', 'aria-label': 'The simulation' });
    r.fsStations = h('aside', { class: 'ag-th-glass ag-th-fs-card ag-th-fs-stations', 'aria-label': 'Each station\'s KPIs so far' });
    r.stage = h('div', { class: 'ag-th-stage', tabindex: '0', 'aria-label': 'The line playing the shift. Space plays or pauses, Tab switches A and B, arrows jump 30 seconds, F full screen.' },
      r.stageHost, h('div', { class: 'ag-th-vignette' }), r.pills, r.hudLeft, r.hudRight, r.fsInfo, r.fsStations, r.switch, r.banner, r.speedHint, r.fsBtn, r.panel, r.overlay);
    this.renderFullButton();

    r.play = h('button', { type: 'button', class: 'ag-th-play', 'aria-label': 'Play', onclick: () => this.toggle() }, icon('play', 20));
    r.speeds = h('div', { class: 'ag-th-speeds', role: 'group', 'aria-label': 'Speed' },
      SPEEDS.map((s) => h('button', { type: 'button', 'data-speed': String(s), onclick: () => this.setSpeed(s) }, `${s}×`)));
    r.transport = h('div', { class: 'ag-th-transport' },
      h('button', { type: 'button', class: 'ag-icon-btn', title: 'Back to the start of the shift', 'aria-label': 'Back to the start', onclick: () => this.jump(this.start()) }, icon('rotate-ccw', 16)),
      r.play,
      r.speeds,
      h('button', { type: 'button', class: 'ag-btn is-small is-ghost ag-th-next', title: 'Jump to the next breakdown, break, scrapped car or target moment', onclick: () => this.next() }, icon('chevron-right', 15), 'Next event'),
      h('span', { class: 'ag-th-spacer' }),
      r.looks = h('div', { class: 'ag-th-looks', role: 'group', 'aria-label': 'How the 3D line looks' }));

    r.canvas = h('canvas', { class: 'ag-th-lanes-canvas' });
    r.laneLabels = h('div', { class: 'ag-th-lane-labels' });
    r.markers = h('div', { class: 'ag-th-markers' });
    r.playhead = h('div', { class: 'ag-th-playhead' }, h('i', {}));
    r.ghost = h('div', { class: 'ag-th-ghost', hidden: true });
    r.split = h('div', { class: 'ag-th-split', hidden: true });
    r.future = h('div', { class: 'ag-th-future' });
    r.tip = h('div', { class: 'ag-th-tip', hidden: true });
    r.track = h('div', { class: 'ag-th-track' }, r.markers, h('div', { class: 'ag-th-canvas-wrap' }, r.canvas, r.future, r.split), r.playhead, r.ghost, r.tip);
    r.legend = h('div', { class: 'ag-th-legend' });
    r.timeline = h('div', { class: 'ag-th-timeline' }, r.laneLabels, r.track);
    r.table = h('div', { class: 'ag-th-table' });
    r.verdict = h('div', { class: 'ag-th-verdict' });

    r.fsName = h('div', { class: 'ag-th-fs-name' });
    r.fsExit = h('button', { type: 'button', class: 'ag-btn is-small ag-th-fs-exit', title: 'Back to the page (Esc)', onclick: () => this.toggleFull(false) }, icon('minimize-2', 14), 'Exit full screen', h('kbd', {}, 'Esc'));
    this.el = h('section', { class: 'ag-th', 'aria-label': 'Watch a shift' },
      h('header', { class: 'ag-th-head' },
        r.fsName,
        h('div', { class: 'ag-th-title' },
          h('span', { class: 'ag-th-kicker' }, h('i', { class: 'ag-th-live' }), 'Live twin'),
          h('h2', {}, 'Watch a shift'),
          h('p', { class: 'ag-muted' }, 'SimPy runs the shift; the line\'s own 3D stations play it, second by second. Every number is SimPy\'s, worked out by code.')),
        r.pickBar,
        r.editBtn,
        r.fsExit),
      r.stage, r.transport, r.timeline, r.legend,
      h('div', { class: 'ag-th-below' },
        h('article', { class: 'ag-card ag-th-card' }, h('h3', {}, icon('timer', 15), 'This shift so far'), r.table),
        h('article', { class: 'ag-card ag-th-card' }, h('h3', {}, icon('chart-column', 15), 'Shift performance'), r.verdict)));

    // Scrubbing: press on the timeline, drag, let go to jump.
    let dragging = false;
    const timeAtX = (x) => {
      const box = r.canvas.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (x - box.left) / box.width));
      return this.start() + f * (this.end() - this.start());
    };
    r.track.addEventListener('pointerdown', (event) => {
      if (event.target.closest('.ag-th-marker')) return;
      dragging = true;
      r.track.setPointerCapture(event.pointerId);
      this.ghostAt(timeAtX(event.clientX));
    });
    r.track.addEventListener('pointermove', (event) => {
      const t = timeAtX(event.clientX);
      if (dragging) this.ghostAt(t);
      this.hoverAt(event.clientX, t);
    });
    r.track.addEventListener('pointerleave', () => { r.tip.hidden = true; });
    r.track.addEventListener('pointerup', (event) => {
      if (!dragging) return;
      dragging = false;
      r.ghost.hidden = true;
      this.jump(timeAtX(event.clientX));
    });
    r.stage.addEventListener('keydown', (event) => this.onKey(event));
    // Esc leaves full screen from anywhere in it; the browser's own Esc (a real full screen) too.
    this.onDocKey = (event) => {
      if (!this.full || event.key !== 'Escape' || event.defaultPrevented || this.editing) return;
      if (this.station != null) this.closePanel(); else this.toggleFull(false);
    };
    this.onFullscreen = () => {
      if (document.fullscreenElement) this.screen = true;
      else if (this.screen) { this.screen = false; if (this.full) this.toggleFull(false); }
    };
    document.addEventListener('keydown', this.onDocKey);
    document.addEventListener('fullscreenchange', this.onFullscreen);
    new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; }, { threshold: 0.05 }).observe(r.stage);
    new ResizeObserver(() => { this.drawLanes(); if (this.full) this.fitInsets(); }).observe(r.track);
  }

  // ---------- the page's data, each repaint ----------

  update(state, sim, results, actions) {
    Object.assign(this, { state, sim, results, actions });
    this.choices = sim.scenarios ?? [{ id: 'base', name: 'Base case', kind: 'base', playable: true }];
    if (!this.choices.some((c) => c.id === this.pick.a)) this.pick.a = 'base';
    if (this.pick.b && !this.choices.some((c) => c.id === this.pick.b)) this.pick.b = null;
    this.renderPicks();
    this.renderLooks();
    this.renderVerdict();
    if (!this.looping) {
      this.looping = true;
      this.frameAt = 0;
      requestAnimationFrame(this.loop);
    }
    if (!this.stageOpening) this.openStage();
    const seed = this.seed();
    if (!this.loading && !this.error && (!this.data.a || this.data.a.seed !== seed || this.data.a.scenario.id !== this.pick.a || (this.data.b?.scenario.id ?? null) !== this.pick.b)) this.load();
  }

  seed() {
    return this.pick.seed ?? pickSeed(this.results, this.pick.a, this.pick.which);
  }

  choice(id) {
    return this.choices.find((c) => c.id === id) ?? { id, name: id, kind: 'base', playable: true };
  }

  // ---------- the 3D stage ----------

  async openStage() {
    this.stageOpening = true;
    try {
      const { ShiftStage } = await import('../sim/ShiftStage.js');
      this.stage = await ShiftStage.open(this.refs.stageHost, this.line);
      this.stage.onPick = (index) => this.openPanel(index);
      this.player = new ShiftPlayer(this.stage.line);
      this.player.onEnd = () => this.ended();
      this.editorHost = new SimulationEditorHost(this, this.stage);
      this.editor = new PartEditor({ view: this.editorHost.view, builtIn: this.editorHost });
      this.editorHud = new EditorHud({ host: this.refs.stage, editor: this.editor, onClose: () => this.toggleEditor(false) });
      this.renderEditorButton();
      this.refs.stage.classList.add('is-ready');
      this.stage.setTwinView(this.look.twin);
      this.stage.setHall(this.look.hall);
      this.renderLooks();
      // The user may already have paused or scrubbed while the 3D stage loaded.
      if (this.data.motion) await this.useMotion({ keepTime: Boolean(this.plain) });
    } catch (error) {
      this.stageError = error.message;
      this.refs.stage.classList.add('is-flat');
      fill(this.refs.stageHost, h('div', { class: 'ag-th-flat' }, icon('box', 22), h('strong', {}, 'The 3D view can\'t open here'), h('p', {}, `${error.message} The lanes, the timeline and every number below still play.`)));
    }
  }

  /**
   * The Editor Agent on or off (full screen only). The shift pauses and its overlays step aside, so
   * the stage belongs to the line and the HUD; closing brings them back and plays on if it played.
   */
  async toggleEditor(on = !this.editing) {
    if (!this.editor) return toast('The 3D line is still opening', 'ok');
    if (on === Boolean(this.editing)) return;
    this.editing = on;
    this.refs.stage.classList.toggle('is-editing', on);
    this.el.classList.toggle('is-editing', on);
    if (!on) {
      this.editor.exit();
      this.editorHud.close();
      this.editorHost.held = false;
      if (this.editorWasPlaying) this.clock?.play();
      this.renderPlay();
      this.renderEditorButton();
      this.refit();
      return;
    }
    this.editorWasPlaying = Boolean(this.clock?.playing);
    this.clock?.pause();
    this.renderPlay();
    this.closePanel();
    this.editorHost.held = true;
    this.editorHud.open();
    this.renderEditorButton();
    this.refit();
    this.editorEntering = true;
    await this.editor.enter();
    this.editorEntering = false;
    // The line couldn't be opened for editing (the editor said why), or the editor was closed meanwhile.
    if (this.editing && !this.editor.active) this.toggleEditor(false);
  }

  /** The editor closed itself (its Done, or Esc with nothing chosen): the theatre follows. */
  watchEditor() {
    if (!this.editing) return;
    if (!this.editorEntering && !this.editor.active) this.toggleEditor(false);
    else this.editorHud.sync();
  }

  refit() {
    requestAnimationFrame(() => this.fitInsets());
  }

  renderEditorButton() {
    const r = this.refs;
    if (!r.editBtn) return;
    const on = Boolean(this.editing);
    r.editBtn.hidden = !this.full || !this.editor;
    r.editBtn.setAttribute('aria-pressed', String(on));
    r.editBtn.classList.toggle('is-active', on);
    fill(r.editBtn, h('span', { class: 'ag-th-editbtn-orb' }, on ? icon('x', 14) : botMark(18)), h('span', {}, on ? 'Close editor' : 'Editor Agent'));
  }

  /** The clock everything follows: the 3D line's, or a plain one without 3D. */
  get clock() {
    if (this.player?.log) return this.player;
    if (!this.plain && this.data.a) this.plain = new PlainClock(this.data.a.timeline.end, this.data.a.timeline.start);
    return this.plain ?? null;
  }

  start() { return this.data.a?.timeline.start ?? 0; }
  end() { return this.data.a?.timeline.end ?? 28800; }
  now() { return this.clock?.time ?? this.start(); }

  // ---------- loading shifts ----------

  async fetchShift(scenario, seed) {
    const key = `${scenario}:${seed}`;
    if (!this.cache.has(key)) {
      const promise = api(`/builds/${encodeURIComponent(this.buildId)}/sim/shift?scenario=${encodeURIComponent(scenario)}&seed=${seed}`).then((shift) => {
        const states = stationStates(shift.log);
        return { ...shift, key, states, markers: markersOf(shift.timeline, this.sim?.stations) };
      });
      promise.catch(() => this.cache.delete(key));
      this.cache.set(key, promise);
      while (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value);
    }
    return this.cache.get(key);
  }

  async load() {
    const seed = this.seed();
    const { a, b } = this.pick;
    const newSeed = this.data.a?.seed !== seed;
    const ticket = Symbol('load');
    this.loading = ticket;
    this.error = null;
    this.showOverlay('loading', { seed, name: this.choice(a).name, other: b ? this.choice(b).name : null });
    try {
      const [da, db] = await Promise.all([this.fetchShift(a, seed), b ? this.fetchShift(b, seed) : null]);
      if (this.loading !== ticket) return;
      this.data.a = da;
      this.data.b = db;
      this.split = db ? firstSplit(da.states, db.states, da.timeline.start) : null;
      this.plain = null;
      if (this.pick.view === 'b' && !db) this.pick.view = 'a';
      const motion = this.motionChoice();
      this.data.motion = motion.id === da.scenario.id ? da : motion.id === db?.scenario.id ? db : await this.fetchShift(motion.id, seed);
      if (this.loading !== ticket) return;
      this.loading = null;
      this.hideOverlay();
      if (this.player) await this.useMotion({ keepTime: !newSeed });
      else if (newSeed) this.plainStart();
      this.drawLanes();
      this.renderPicks();
      this.renderVerdict();
      this.renderLooks();
      this.renderFull();
      if (this.pendingMoment) { const m = this.pendingMoment; this.pendingMoment = null; this.goToMoment(m); }
    } catch (error) {
      if (this.loading !== ticket) return;
      this.loading = null;
      this.error = error.message;
      this.showOverlay('error', { message: error.message });
    }
  }

  plainStart() {
    const c = this.clock;
    if (!c) return;
    c.seekNow(this.start());
    c.setSpeed(this.speed);
    c.play();
  }

  /** The scenario the 3D line moves as: the one on screen if it can build it, else the other, else the base case. */
  motionChoice() {
    const on = this.choice(this.viewId());
    if (on.playable) return on;
    const other = this.pick.view === 'a' ? (this.pick.b ? this.choice(this.pick.b) : null) : this.choice(this.pick.a);
    if (other?.playable) return other;
    return this.choice('base');
  }

  viewId() {
    return this.pick.view === 'b' && this.pick.b ? this.pick.b : this.pick.a;
  }

  viewData() {
    return this.pick.view === 'b' && this.data.b ? this.data.b : this.data.a;
  }

  otherData() {
    if (!this.data.b) return null;
    return this.pick.view === 'b' ? this.data.a : this.data.b;
  }

  /** Puts the motion log on the 3D line; keeps the time (A | B switch) or starts the shift (a new shift). */
  async useMotion({ keepTime }) {
    const motion = this.data.motion;
    if (!this.player || !motion) return;
    if (this.player.log === motion.log) return;
    const t = keepTime ? this.now() : this.start();
    const wasPlaying = keepTime ? this.clock.playing : true;
    this.player.pause();
    this.player.load(motion.log);
    this.player.setSpeed(this.speed);
    if (t > 0) await this.seekWithRing(t);
    if (wasPlaying) this.player.play();
    if (!keepTime) this.stage?.frame({ fly: true });
  }

  // ---------- the controls ----------

  toggle() {
    const c = this.clock;
    if (!c) return;
    if (c.playing) c.pause(); else c.play();
    this.renderPlay();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.clock?.setSpeed(speed);
    if (this.clock && !this.clock.playing) this.clock.play();
    this.renderPlay();
  }

  async jump(t) {
    const c = this.clock;
    if (!c) return;
    const playing = c.playing;
    c.pause();
    await this.seekWithRing(t);
    if (playing) c.play();
  }

  async seekWithRing(t) {
    const c = this.clock;
    if (!c) return;
    const backwards = t < c.time;
    const far = Math.abs(t - c.time) > 300;
    if (!(c instanceof ShiftPlayer) || !far) return c.seekNow(t);
    this.showOverlay('rewind', { t, backwards });
    await c.seek(t, { onProgress: (p) => this.rewindProgress(p), budgetMs: 28 });
    this.hideOverlay();
  }

  next() {
    const view = this.viewData();
    if (!view) return;
    const m = nextMarker(view.markers, this.now());
    if (!m) return toast('No more events in this shift', 'ok');
    this.flashMarker(m);
    return this.jump(m.at);
  }

  ended() {
    this.renderPlay();
  }

  onKey(event) {
    if (event.target.closest('input, select, textarea')) return;
    if (this.editing && event.key !== 'f' && event.key !== 'F') return;
    if (event.key === ' ') { event.preventDefault(); this.toggle(); } else if (event.key === 'Tab' && this.data.b && !event.shiftKey) {
      event.preventDefault();
      this.view(this.pick.view === 'a' ? 'b' : 'a');
    } else if (event.key === 'ArrowRight') { event.preventDefault(); this.jump(this.now() + 30); } else if (event.key === 'ArrowLeft') { event.preventDefault(); this.jump(this.now() - 30); } else if (event.key === 'f' || event.key === 'F') {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      this.toggleFull();
    } else if (event.key === 'Escape' && this.station != null) { event.preventDefault(); this.closePanel(); }
  }

  // ---------- full screen ----------

  /** In or out of full screen: the theatre fills the window, and the screen where the browser lets it. */
  toggleFull(on = !this.full) {
    if (on === Boolean(this.full)) return;
    if (!on && this.editing) this.toggleEditor(false);
    this.full = on;
    this.el.classList.toggle('is-full', on);
    document.documentElement.classList.toggle('ag-th-locked', on);
    this.renderFullButton();
    this.renderEditorButton();
    if (on) {
      this.el.classList.remove('is-full-in');
      void this.el.offsetWidth;
      this.el.classList.add('is-full-in');
      // The whole page goes full screen, not the theatre: the page moves the theatre on each
      // repaint, and moving a full-screen element would drop it out of full screen.
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
      this.refs.stage.focus({ preventScroll: true });
      this.renderFull(true);
    } else {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      this.el.scrollIntoView({ block: 'start' });
    }
    // The canvas has a new size: refit the camera between the side cards and redraw the lanes.
    requestAnimationFrame(() => {
      this.fitInsets();
      this.stage?.frame({ fly: false });
      this.drawLanes();
    });
  }

  /** In full screen the camera frames the line in the space the side cards leave free. */
  fitInsets() {
    if (!this.stage) return;
    const r = this.refs;
    if (!this.full) return this.stage.setInsets(null);
    const hud = this.editing && this.editorHud.rect();
    if (hud) {
      const atRight = hud.left + hud.width / 2 > hud.stageWidth / 2;
      return this.stage.setInsets(atRight ? { left: 0, right: hud.stageWidth - hud.left + 12 } : { left: hud.right + 12, right: 0 });
    }
    const box = r.stage.getBoundingClientRect();
    const shown = (el) => (el.offsetParent ? el.getBoundingClientRect() : null);
    const left = shown(r.fsInfo);
    const right = shown(r.fsStations);
    return this.stage.setInsets({ left: left ? left.right - box.left + 12 : 0, right: right ? box.right - right.left + 12 : 0 });
  }

  renderFullButton() {
    fill(this.refs.fsBtn, icon(this.full ? 'minimize-2' : 'maximize-2', 15), h('span', {}, this.full ? 'Exit' : 'Full screen'));
    this.refs.fsBtn.setAttribute('aria-pressed', String(Boolean(this.full)));
  }

  /** The full-screen HUD: the title, the Simulation card, each station's card and its KPIs above it. */
  renderFull(force = false) {
    if (!this.full && !force) return;
    const view = this.viewData();
    const r = this.refs;
    const title = this.state?.build?.title || 'Production line';
    const names = this.names();
    fill(r.fsName,
      h('span', { class: 'ag-th-fs-mark', 'aria-hidden': 'true' }, h('i')),
      h('div', {}, h('small', {}, 'Digital twin · live'), h('strong', {}, title)));
    if (!view) return;
    const t = this.now();
    const tl = view.timeline;
    const states = statesAt(view.states, t);
    const list = stationsAt(tl, t);
    const over = this.results ? stationRows(this.results, this.sim.stations) : [];
    this.renderStationCards(list, states, over);
    this.renderPillKpis(list);

    // The Simulation card: the run, the shift, the line right now, the 30 shifts.
    const results = this.results;
    const seed = this.seed();
    const standing = seedStanding(results, this.pick.a, seed);
    const counts = stateCounts(states);
    const base = results?.scenarios.find((x) => x.kind === 'base');
    const bottleneck = over.find((row) => row.bottleneck);
    const breaks = (tl.events ?? []).filter((e) => e.kind === 'break');
    const downs = (tl.events ?? []).filter((e) => e.kind === 'down' && e.start <= t).length;
    const fact = (label, value, hint) => h('div', { class: 'ag-th-fs-fact', title: hint ?? null }, h('dt', {}, label), h('dd', {}, value));
    const chip = (state, n) => n > 0 && h('span', { class: 'ag-th-fs-chip', 'data-state': state }, h('i'), `${n} ${STATE_WORDS[state].toLowerCase()}`);
    fill(r.fsInfo,
      h('header', {}, h('span', { class: 'ag-th-fs-icon' }, icon('cpu', 14)), h('div', {}, h('em', {}, 'Simulation'), h('strong', {}, 'SimPy, one shift'))),
      h('dl', {},
        fact('Scenario', this.pick.b ? `${names.view === 'A' ? names.a : names.b} (${names.view})` : names.a),
        this.pick.b && fact('Against', `${names.view === 'A' ? names.b : names.a} (${names.other})`),
        fact('Shift', `#${seed}${standing ? ` · ${standing.which ? `${WHICH.find((w) => w.id === standing.which).label.toLowerCase()} of ${standing.of}` : `#${standing.rank} of ${standing.of}`}` : ''}`, 'The shift\'s seed: the luck it runs on, the same for A and B'),
        fact('Length', `${clock(tl.end, tl.start)} · ${num(tl.final.shift.plannedSeconds / 60)} planned min`),
        breaks.length > 0 && fact('Breaks', breaks.map((b) => `${b.name} ${clock(b.start, tl.start).slice(0, 5)}`).join(', ')),
        tl.target && fact('Target', `${num(tl.target)} good cars`),
        fact('Model', this.sim?.mode === 'local' ? 'Team-made, on this computer' : 'The crew\'s, in the sandbox')),
      h('div', { class: 'ag-th-fs-now' },
        h('em', {}, 'The line now'),
        h('div', { class: 'ag-th-fs-chips' }, ['working', 'starved', 'blocked', 'down', 'break'].map((k) => chip(k, counts[k]))),
        h('p', {}, `${num(downs)} breakdown${downs === 1 ? '' : 's'} so far`, bottleneck ? ` · bottleneck over 30 shifts: ${bottleneck.code}` : '')),
      base && h('div', { class: 'ag-th-fs-over' },
        h('em', {}, 'Over 30 shifts'),
        h('strong', {}, num(base.kpis.output.mean, 1), h('small', {}, ' good cars a shift')),
        h('span', {}, `95 % range ${num(base.kpis.output.low, 1)}–${num(base.kpis.output.high, 1)}`),
        base.kpis.oee && h('span', {}, `OEE ${pct(base.kpis.oee.mean)}`)));
  }

  /** The stations' cards at the right: state, OEE, how busy, cars, down; built once, then updated. */
  renderStationCards(list, states, over) {
    const r = this.refs;
    if (!this.stationCards || this.stationCards.length !== list.length) {
      this.stationCards = list.map((s, i) => {
        const c = {};
        c.state = h('span', { class: 'ag-th-fs-st-state' });
        c.oee = h('strong', { class: 'ag-th-fs-st-oee' });
        c.bar = h('i');
        c.busy = h('span');
        c.facts = h('span', { class: 'ag-th-fs-st-facts' });
        c.tag = h('span', { class: 'ag-th-fs-st-tag' });
        c.el = h('button', { type: 'button', class: 'ag-th-fs-st', onclick: () => { this.openPanel(i); this.stage?.focus(i); } },
          h('span', { class: 'ag-th-fs-st-code' }, s.code),
          h('span', { class: 'ag-th-fs-st-name' }, h('b', {}, s.name || s.code), c.state),
          h('span', { class: 'ag-th-fs-st-kpi' }, c.oee, h('small', {}, 'OEE')),
          h('span', { class: 'ag-th-fs-st-meter' }, h('span', { class: 'ag-th-fs-st-track' }, c.bar), c.busy),
          c.facts, c.tag);
        return c;
      });
      fill(r.fsStations, h('header', {}, h('span', { class: 'ag-th-fs-icon' }, icon('gauge', 14)), h('div', {}, h('em', {}, 'Stations'), h('strong', {}, 'KPIs so far'))),
        h('div', { class: 'ag-th-fs-st-list' }, this.stationCards.map((c) => c.el)));
    }
    list.forEach((s, i) => {
      const c = this.stationCards[i];
      const state = states[i] ?? 'idle';
      c.el.dataset.state = state;
      c.el.classList.toggle('is-picked', this.station === i);
      set(c.state, s.breakdown ? `Down · ${s.breakdown.name}, ${num(s.breakdown.left / 60, 1)} min left` : STATE_WORDS[state]);
      set(c.oee, s.oee === null ? '–' : pct(s.oee, 0));
      c.el.classList.toggle('is-unknown', !s.known);
      c.bar.style.width = `${Math.min(100, (s.utilisation ?? 0) * 100)}%`;
      set(c.busy, s.utilisation === null ? 'busy –' : `busy ${pct(s.utilisation, 0)}`);
      if (!s.known) set(c.facts, 'No station KPIs in this shift: it was run by an older agent server. Restart npm run agent, then load the shift again.');
      else {
        const scenario = this.results?.scenarios?.find((entry) => entry.id === this.viewId());
        const reliability = this.stationReliabilityFor(scenario, s.id);
        set(c.facts, `${num(s.units)} cars${s.scrap ? ` · ${num(s.scrap)} scrap` : ''} · ${num(s.downMinutes, 1)} min down · ${num(s.stops)} stop${s.stops === 1 ? '' : 's'}${s.starved ? ` · starved ${pct(s.starved, 0)}` : ''}${s.blocked ? ` · blocked ${pct(s.blocked, 0)}` : ''}${reliability.mtbf == null ? '' : ` · MTBF ${num(reliability.mtbf / 3600, 1)} h · MTTR ${num(reliability.mttr, 1)} s`}`);
      }
      const row = over.find((o) => o.id === s.id);
      set(c.tag, row?.bottleneck ? 'Bottleneck' : '');
    });
  }

  /** The card above each station in full screen: cars, OEE and down so far, and how busy it is. */
  renderPillKpis(list) {
    [...this.refs.pills.children].forEach((pill, i) => {
      const s = list[i];
      const box = pill.querySelector('.ag-th-pill-kpis');
      if (!s || !box) return;
      const [cars, oee, down, mtbf, mttr, bar] = box.children;
      const scenario = this.results?.scenarios?.find((entry) => entry.id === this.viewId());
      const reliability = this.stationReliabilityFor(scenario, s.id);
      set(cars.firstChild, s.units === null ? '–' : num(s.units));
      set(oee.firstChild, s.oee === null ? '–' : pct(s.oee, 0));
      set(down.firstChild, s.downMinutes === null ? '–' : num(s.downMinutes, 1));
      set(mtbf.firstChild, reliability.mtbf == null ? '–' : `${num(reliability.mtbf / 3600, 1)} h`);
      set(mttr.firstChild, reliability.mttr == null ? '–' : `${num(reliability.mttr, 1)} s`);
      pill.title = s.known ? '' : 'No station KPIs in this shift: restart npm run agent';
      bar.firstChild.style.width = `${Math.min(100, (s.utilisation ?? 0) * 100)}%`;
    });
  }

  async view(which) {
    if (which === this.pick.view || (which === 'b' && !this.data.b)) return;
    this.pick.view = which;
    this.renderSwitch();
    this.drawLanes();
    const motion = this.motionChoice();
    if (motion.id !== this.data.motion?.scenario.id) {
      this.data.motion = await this.fetchShift(motion.id, this.seed());
      await this.useMotion({ keepTime: true });
    }
  }

  /** "Show me": a scenario pair, a shift and a moment to jump to. */
  show({ a, b, which, seed, moment, station = null } = {}) {
    if (a) this.pick.a = a;
    if (b !== undefined) this.pick.b = b;
    if (which) { this.pick.which = which; this.pick.seed = null; }
    if (seed) this.pick.seed = seed;
    if (a || b !== undefined) this.pick.view = 'a';
    this.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const request = moment ? { kind: moment, station } : null;
    const ready = this.data.a && this.data.a.seed === this.seed() && this.data.a.scenario.id === this.pick.a && (this.data.b?.scenario.id ?? null) === this.pick.b;
    this.renderPicks();
    if (ready) { if (request) this.goToMoment(request); } else {
      this.pendingMoment = request;
      this.load();
    }
  }

  async goToMoment({ kind, station }) {
    const view = this.viewData();
    if (!view) return;
    const m = momentFor(kind, view.timeline, { station });
    if (!m) return toast('Nothing like that happens in this shift', 'ok');
    toast(m.why, 'ok');
    if (m.station) {
      const index = view.timeline.stations.findIndex((s) => s.id === m.station);
      if (index >= 0) { this.openPanel(index); this.stage?.focus(index); }
    }
    this.setSpeed(m.t > this.start() ? 10 : 1);
    await this.jump(m.t);
  }

  // ---------- the frame loop ----------

  loop(ts) {
    if (!this.el.isConnected) {
      if (this.full) this.toggleFull(false);
      this.looping = false;
      this.clock?.pause();
      return;
    }
    const dt = this.frameAt ? Math.min(0.1, (ts - this.frameAt) / 1000) : 1 / 60;
    this.frameAt = ts;
    this.clock?.frame(dt);
    this.tick(dt, ts);
    requestAnimationFrame(this.loop);
  }

  tick(dt, ts) {
    const view = this.viewData();
    const t = this.now();
    const states = view ? statesAt(view.states, t) : [];
    const other = this.otherData();
    const differs = other ? differing(view.states, other.states, t) : [];
    // While the line replays (a jump), the overlay covers the stage: the frame time goes to the replay.
    if (this.stage && this.visible && !this.clock?.seeking) {
      // The editor shares the player's line. Only advance its preview while editing.
      if (this.editing) this.editorHost?.update(dt);
      this.stage.paint({ states, differs, dt });
      this.stage.render(dt);
      this.editor?.update();
      this.watchEditor();
      this.placePills(states, differs, other ? statesAt(other.states, t) : null);
    }
    if (!view) return;
    const { timeline } = view;
    const r = this.refs;
    const f = (t - timeline.start) / (timeline.end - timeline.start);
    set(r.clock, clock(t, timeline.start));
    set(r.clockOf, `/ ${clock(timeline.end, timeline.start)}`);
    r.progress.style.width = `${Math.max(0, Math.min(100, f * 100))}%`;
    r.playhead.style.left = `${Math.max(0, Math.min(100, f * 100))}%`;
    r.future.style.left = `${Math.max(0, Math.min(100, f * 100))}%`;
    const hud = hudAt(timeline, view.states, t);
    const hudOther = other ? hudAt(other.timeline, other.states, t) : null;
    this.renderHud(hud, hudOther, timeline);
    const c = this.clock;
    set(r.status, t < timeline.start ? 'Warming up' : hud.inBreak ? 'Break' : t >= timeline.end - 0.5 ? 'Shift over' : c?.playing ? `Running · ${this.speed}×` : 'Paused');
    r.status.dataset.tone = hud.inBreak ? 'break' : c?.playing ? 'run' : 'pause';
    r.speedHint.hidden = !(c?.playing && this.speed > STATE_SPEED && this.player);
    this.renderPlay();
    if (ts - this.lastTable > 250) {
      this.lastTable = ts;
      this.renderTable(hud, hudOther);
      this.renderFull();
      if (this.station != null) this.renderPanel(states, other ? statesAt(other.states, t) : null);
    }
  }

  renderHud(hud, other, timeline) {
    const { tiles } = this.refs;
    const names = this.names();
    set(tiles.good.value, num(hud.good));
    tiles.good.el.dataset.tone = other || hud.ahead === null ? '' : hud.ahead >= 0 ? 'good' : 'bad';
    set(tiles.good.sub, other ? `${names.other} ${num(other.good)} · ${signed(hud.good - other.good, 0)}` : hud.ahead === null ? 'no target' : `${hud.ahead >= 0 ? '▲' : '▼'} ${num(Math.abs(hud.ahead))} ${hud.ahead >= 0 ? 'ahead of' : 'behind'} pace`);
    set(tiles.oee.value, hud.oee === null ? '–' : pct(hud.oee));
    set(tiles.oee.sub, other ? `${names.other} ${other.oee === null ? '–' : pct(other.oee)}` : hud.availability === null ? 'after the first minute' : `A ${pct(hud.availability, 0)} · P ${pct(hud.performance, 0)} · Q ${pct(hud.quality, 0)}`);
    set(tiles.down.value, `${num(hud.downMinutes, 1)} min`);
    set(tiles.down.sub, other ? `${names.other} ${num(other.downMinutes, 1)} min` : `${cash(hud.contribution, timeline.currency)} so far`);
    set(tiles.scrap.value, num(hud.scrap));
    set(tiles.scrap.sub, other ? `${names.other} ${num(other.scrap)}` : hud.good + hud.scrap ? `${pct(hud.scrap / (hud.good + hud.scrap))} of cars` : '');

    const scenario = this.choice(this.pick.view === 'b' ? this.pick.b : this.pick.a);
    const selected = this.results?.scenarios?.find((entry) => entry.id === scenario.id) ?? this.results?.scenarios?.find((entry) => entry.kind === 'base');
    const comparisonId = this.pick.view === 'b' ? this.pick.a : this.pick.b;
    const comparison = other ? (this.results?.scenarios?.find((entry) => entry.id === comparisonId) ?? null) : null;
    const throughput = selected?.kpis?.throughputPerHour?.mean;
    const otherThroughput = comparison?.kpis?.throughputPerHour?.mean;
    set(tiles.throughput.value, throughput == null ? '–' : `${num(throughput, 1)}/h`);
    set(tiles.throughput.sub, otherThroughput == null ? '30-shift mean' : `${names.other} ${num(otherThroughput, 1)}/h`);

    const reliability = this.reliabilityFor(selected);
    const otherReliability = comparison ? this.reliabilityFor(comparison) : null;
    set(tiles.mtbf.value, reliability.mtbf == null ? '–' : `${num(reliability.mtbf / 3600, 1)} h`);
    set(tiles.mtbf.sub, otherReliability?.mtbf == null ? `${reliability.station} · observed` : `${names.other} ${num(otherReliability.mtbf / 3600, 1)} h`);
    set(tiles.mttr.value, reliability.mttr == null ? '–' : `${num(reliability.mttr, 1)} s`);
    set(tiles.mttr.sub, otherReliability?.mttr == null ? `${reliability.station} · observed` : `${names.other} ${num(otherReliability.mttr, 1)} s`);
  }

  reliabilityFor(scenario) {
    const rows = Object.values(scenario?.stations ?? {}).map((row) => row.observed).filter((observed) => Number.isFinite(Number(observed?.mtbf)) && Number.isFinite(Number(observed?.mttr)) && Number(observed?.stops) > 0);
    const stops = rows.reduce((sum, observed) => sum + Number(observed.stops), 0);
    return {
      mtbf: stops ? rows.reduce((sum, observed) => sum + Number(observed.mtbf) * Number(observed.stops), 0) / stops : null,
      mttr: stops ? rows.reduce((sum, observed) => sum + Number(observed.mttr) * Number(observed.stops), 0) / stops : null,
      station: 'line',
    };
  }

  stationReliabilityFor(scenario, stationId) {
    const observed = scenario?.stations?.[stationId]?.observed;
    return {
      mtbf: Number.isFinite(Number(observed?.mtbf)) ? Number(observed.mtbf) : null,
      mttr: Number.isFinite(Number(observed?.mttr)) ? Number(observed.mttr) : null,
    };
  }

  names() {
    const a = this.choice(this.pick.a).name;
    const b = this.pick.b ? this.choice(this.pick.b).name : null;
    return { a, b, view: this.pick.view === 'b' ? 'B' : 'A', other: this.pick.view === 'b' ? 'A' : 'B' };
  }

  placePills(states, differs, otherStates) {
    const anchors = this.stage.anchors();
    const r = this.refs;
    const view = this.viewData();
    if (!view) return;
    const stations = view.timeline.stations;
    if (r.pills.childElementCount !== stations.length) {
      fill(r.pills, ...stations.map((s, i) => h('button', { type: 'button', class: 'ag-th-pill', tabindex: '-1', onclick: () => this.openPanel(i) },
        h('i', { class: 'ag-th-dot' }), h('b', {}, s.code ?? s.id), h('span', { class: 'ag-th-pill-state' }, ''), h('span', { class: 'ag-th-pill-x' }), h('span', { class: 'ag-th-pill-other' }),
        // Shown in full screen only: the station's KPIs so far.
        h('span', { class: 'ag-th-pill-kpis' },
          h('span', {}, h('strong', {}, '0'), h('small', {}, 'cars')),
          h('span', {}, h('strong', {}, '–'), h('small', {}, 'OEE')),
          h('span', {}, h('strong', {}, '0'), h('small', {}, 'min down')),
          h('span', {}, h('strong', {}, '–'), h('small', {}, 'MTBF')),
          h('span', {}, h('strong', {}, '–'), h('small', {}, 'MTTR')),
          h('span', { class: 'ag-th-pill-bar', title: 'How busy it has been' }, h('i'))))));
    }
    const badges = capacityBadges(this.choice(this.viewId()).set);
    const otherBadges = this.data.b ? capacityBadges(this.choice(this.pick.view === 'b' ? this.pick.a : this.pick.b).set) : {};
    [...r.pills.children].forEach((pill, i) => {
      const a = anchors[i];
      pill.style.transform = `translate(${a.x}px, ${a.y}px) translate(-50%, -100%)`;
      pill.hidden = !a.visible;
      pill.dataset.state = states[i];
      pill.classList.toggle('is-differs', differs.includes(i));
      pill.classList.toggle('is-picked', this.station === i);
      set(pill.children[2], STATE_WORDS[states[i]]);
      set(pill.children[3], badges[i] ?? '');
      set(pill.children[4], differs.includes(i) && otherStates ? `${this.names().other}: ${STATE_WORDS[otherStates[i]].toLowerCase()}${otherBadges[i] ? ` ${otherBadges[i]}` : ''}` : '');
    });
  }

  renderPlay() {
    const playing = Boolean(this.clock?.playing);
    const r = this.refs;
    if (r.play.dataset.on !== String(playing)) {
      r.play.dataset.on = String(playing);
      fill(r.play, icon(playing ? 'pause' : 'play', 20));
      r.play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    }
    [...r.speeds.children].forEach((b) => b.classList.toggle('is-on', Number(b.dataset.speed) === this.speed));
  }

  // ---------- the overlays ----------

  showOverlay(kind, info) {
    const o = this.refs.overlay;
    o.hidden = false;
    o.dataset.kind = kind;
    if (kind === 'loading') {
      fill(o, h('div', { class: 'ag-th-glass ag-th-loading' },
        h('div', { class: 'ag-th-bars' }, [0, 1, 2, 3, 4].map(() => h('i', {}))),
        h('strong', {}, `SimPy is running shift ${info.seed}`),
        h('span', {}, info.other ? `${info.name} and ${info.other}, on the same seed` : info.name),
        h('small', {}, 'A whole shift and its KPIs minute by minute: the first time takes a second.')));
    } else if (kind === 'rewind') {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 44 44');
      svg.innerHTML = '<circle cx="22" cy="22" r="19" class="ag-th-ring-bg"/><circle cx="22" cy="22" r="19" class="ag-th-ring" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/>';
      this.ring = svg.querySelector('.ag-th-ring');
      fill(o, h('div', { class: 'ag-th-glass ag-th-rewind' }, svg,
        h('div', {}, h('strong', {}, `${info.backwards ? 'Rewinding' : 'Fast-forwarding'} to ${clock(info.t, this.start())}`), h('span', {}, 'The line replays the shift without drawing: the stations keep their state in their own code'))));
    } else if (kind === 'error') {
      fill(o, h('div', { class: 'ag-th-glass ag-th-loading is-error' }, icon('circle-alert', 22), h('strong', {}, 'The shift didn\'t load'), h('span', {}, info.message),
        h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => { this.error = null; this.load(); } }, icon('refresh-ccw', 13), 'Try again')));
    }
  }

  rewindProgress(p) {
    this.ring?.setAttribute('stroke-dashoffset', String(100 - p * 100));
  }

  hideOverlay() {
    this.refs.overlay.hidden = true;
    this.ring = null;
  }

  // ---------- the scenario and shift pickers ----------

  renderPicks() {
    const r = this.refs;
    const options = (selected, { none = false, exclude = null } = {}) => [
      none && h('option', { value: '', selected: !selected }, 'Nothing: one scenario'),
      ...Object.entries(groupBy(this.choices.filter((c) => c.id !== exclude), (c) => c.kind)).map(([kind, list]) => h('optgroup', { label: KIND_WORDS[kind] ?? kind },
        list.map((c) => h('option', { value: c.id, selected: c.id === selected }, `${c.name}${c.playable ? '' : ' · numbers only in 3D'}`)))),
    ];
    const seed = this.seed();
    const standing = seedStanding(this.results, this.pick.a, seed);
    const canSave = this.pick.b && !this.choice(this.pick.b).kind.match(/^(base|saved)$/);
    fill(r.pickBar, 
      h('label', { class: 'ag-th-pick is-a' }, h('span', {}, 'A'), h('select', { 'aria-label': 'Scenario A', onchange: (e) => { this.pick.a = e.target.value; if (this.pick.b === this.pick.a) this.pick.b = null; this.pick.view = 'a'; this.load(); } }, options(this.pick.a))),
      h('span', { class: 'ag-th-vs' }, 'vs'),
      h('label', { class: 'ag-th-pick is-b' }, h('span', {}, 'B'), h('select', { 'aria-label': 'Scenario B (compare)', onchange: (e) => { this.pick.b = e.target.value || null; this.pick.view = 'a'; this.load(); } }, options(this.pick.b, { none: true, exclude: this.pick.a }))),
      canSave && h('button', { type: 'button', class: 'ag-icon-btn', title: `Save "${this.choice(this.pick.b).name}" as a named scenario`, 'aria-label': 'Save scenario B', onclick: () => this.saveB() }, icon('folder', 15)),
      h('span', { class: 'ag-th-sep' }),
      h('div', { class: 'ag-th-which', role: 'group', 'aria-label': 'Which shift' },
        WHICH.map((w) => h('button', { type: 'button', title: w.hint, class: !this.pick.seed && this.pick.which === w.id ? 'is-on' : '', onclick: () => { this.pick.which = w.id; this.pick.seed = null; this.load(); } }, w.label)),
        h('label', { class: `ag-th-seed${this.pick.seed ? ' is-on' : ''}`, title: 'A shift by its number (its seed: the luck it runs on)' }, '#',
          h('input', { type: 'number', min: '1', max: String(this.results?.runs ?? 30), value: String(seed), 'aria-label': 'Shift number', onchange: (e) => { const v = Math.round(Number(e.target.value)); if (v >= 1) { this.pick.seed = v; this.load(); } } }))),
      standing && h('span', { class: 'ag-th-standing', title: 'Among the 30 shifts of scenario A, by good output' }, standing.which ? `${WHICH.find((w) => w.id === standing.which).label} shift` : `#${standing.rank} of ${standing.of} by output`));
    this.renderSwitch();
  }

  renderSwitch() {
    const r = this.refs;
    const names = this.names();
    r.switch.hidden = !this.pick.b;
    if (!this.pick.b) return;
    fill(r.switch, 
      ['a', 'b'].map((v) => h('button', { type: 'button', class: this.pick.view === v ? 'is-on' : '', onclick: () => this.view(v) }, h('b', {}, v.toUpperCase()), h('span', {}, v === 'a' ? names.a : names.b))),
      h('kbd', { title: 'Click the 3D view, then press Tab' }, 'Tab'));
    // What the 3D can't build of the scenario on screen.
    const on = this.choice(this.viewId());
    const cannot = unbuildable(on.set, this.sim?.stations ?? []);
    const motion = this.motionChoice();
    r.banner.hidden = !cannot;
    if (cannot) fill(r.banner, icon('info', 14), h('span', {}, `The 3D line can't build ${cannot}: it moves as ${motion.name}. The colours, lanes and numbers are ${on.name}'s.`));
  }

  async saveB() {
    const b = this.choice(this.pick.b);
    const name = window.prompt('Name this scenario', b.name);
    if (!name) return;
    const done = await this.actions.simSave({ name, scenario: b.id });
    if (done) toast(`Saved "${name}": it is in the A and B lists, the what-ifs and the Analyst's reach`, 'ok');
  }

  // ---------- the timeline and lanes ----------

  drawLanes() {
    const r = this.refs;
    const a = this.data.a;
    if (!a) return;
    const b = this.data.b;
    const stations = a.timeline.stations;
    const rows = [...stations.map((s) => ({ set: a, s, tag: 'A' })), ...(b ? stations.map((s) => ({ set: b, s, tag: 'B' })) : [])];
    const SPARK = 46;
    const ROW = 12;
    const GAP = 3;
    const SPLIT = b ? 14 : 0;
    const height = SPARK + 10 + rows.length * (ROW + GAP) + SPLIT;
    const width = r.canvas.parentElement.clientWidth || 800;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    r.canvas.width = Math.round(width * dpr);
    r.canvas.height = Math.round(height * dpr);
    r.canvas.style.height = `${height}px`;
    const ctx = r.canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const n = a.timeline.series.t.length;
    const col = width / n;

    // Output so far against the target pace: one hue for A, a lighter line for B, the target dashed.
    const series = [a, b].filter(Boolean).map((x) => x.timeline.series);
    const top = Math.max(1, ...series.flatMap((s) => [s.good.at(-1), s.targetPace.at(-1) ?? 0]));
    const y = (v) => SPARK - 4 - (v / top) * (SPARK - 10);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    [0.5, 1].forEach((q) => { ctx.beginPath(); ctx.moveTo(0, Math.round(y(top * q)) + 0.5); ctx.lineTo(width, Math.round(y(top * q)) + 0.5); ctx.stroke(); });
    const viewSet = this.viewData();
    const line = (s, colour, widthPx, dash = []) => {
      ctx.beginPath();
      ctx.setLineDash(dash);
      ctx.strokeStyle = colour;
      ctx.lineWidth = widthPx;
      s.forEach((v, k) => { if (v === null) return; const px = (k + 1) * col; if (k === 0) ctx.moveTo(0, y(0)); ctx.lineTo(px, y(v)); });
      ctx.stroke();
      ctx.setLineDash([]);
    };
    if (a.timeline.target) line(a.timeline.series.targetPace, 'rgba(198,204,214,0.7)', 1.5, [5, 4]);
    const gradient = ctx.createLinearGradient(0, 0, 0, SPARK);
    gradient.addColorStop(0, 'rgba(0,193,182,0.28)');
    gradient.addColorStop(1, 'rgba(0,193,182,0)');
    ctx.beginPath();
    ctx.moveTo(0, y(0));
    viewSet.timeline.series.good.forEach((v, k) => ctx.lineTo((k + 1) * col, y(v)));
    ctx.lineTo(width, y(0));
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();
    if (b) line((viewSet === a ? b : a).timeline.series.good, 'rgba(231,233,238,0.55)', 1.5);
    line(viewSet.timeline.series.good, '#00c1b6', 2);

    // The lanes: each minute a column, split by the share of it in each state.
    const order = ['down', 'blocked', 'busy', 'starved', 'break'];
    let yy = SPARK + 10;
    const labels = [h('span', { class: 'ag-th-lab-spark', style: { height: `${SPARK + 10}px` } }, 'Output')];
    rows.forEach((row, index) => {
      if (b && index === stations.length) {
        yy += SPLIT;
        labels.push(h('span', { class: 'ag-th-lab-gap', style: { height: `${SPLIT}px` } }));
      }
      const lanes = row.set.timeline.lanes[row.s.id];
      const dim = b && row.set !== viewSet ? 0.5 : 1;
      for (let k = 0; k < n; k += 1) {
        let at = yy + ROW;
        order.forEach((state) => {
          const share = lanes[state][k] ?? 0;
          if (share <= 0) return;
          const hh = share * ROW;
          ctx.globalAlpha = dim * (state === 'busy' ? 0.9 : 1);
          ctx.fillStyle = LANE_COLOURS[state];
          ctx.fillRect(k * col, at - hh, Math.max(1, col - 0.3), hh);
          at -= hh;
        });
      }
      ctx.globalAlpha = 1;
      labels.push(h('span', { class: `ag-th-lab${b ? ` is-${row.tag.toLowerCase()}` : ''}`, style: { height: `${ROW + GAP}px` } }, b && h('em', {}, row.tag), row.s.code ?? row.s.id));
      yy += ROW + GAP;
    });
    fill(r.laneLabels, ...labels);

    // Where A and B first split.
    if (b && this.split != null) {
      const x = ((this.split - a.timeline.start) / (a.timeline.end - a.timeline.start)) * 100;
      r.split.hidden = false;
      r.split.style.left = `${x}%`;
      fill(r.split, h('span', {}, `A and B split at ${clock(this.split, a.timeline.start)}`));
    } else r.split.hidden = true;

    // The markers.
    fill(r.markers, ...viewSet.markers.map((m) => h('button', {
      type: 'button', class: `ag-th-marker is-${m.kind}`, style: { left: `${m.x * 100}%`, ...(m.w ? { width: `${Math.max(0.15, m.w * 100)}%` } : {}) },
      'aria-label': m.label, 'data-label': m.label,
      onclick: () => this.jump(Math.max(a.timeline.start, m.t - 4)),
    }, m.kind === 'target' ? icon('check', 11) : m.kind === 'pace-lost' ? icon('triangle-alert', 11) : null)));

    fill(r.legend, 
      h('span', {}, h('i', { class: 'is-line' }), b ? `Good cars: ${this.names().view} (bright), ${this.names().other}` : 'Good cars so far'),
      viewSet.timeline.target && h('span', {}, h('i', { class: 'is-dash' }), `Target pace (${num(viewSet.timeline.target)} a shift)`),
      [['busy', 'Working'], ['starved', 'Starved'], ['blocked', 'Blocked'], ['down', 'Down'], ['break', 'Break']].map(([k, label]) => h('span', {}, h('i', { style: { background: LANE_COLOURS[k] } }), icon(STATE_ICONS[k === 'busy' ? 'working' : k], 11), label)),
      h('span', { class: 'ag-muted' }, 'Lanes: each minute\'s share in each state. Click or drag to jump.'));
  }

  ghostAt(t) {
    const r = this.refs;
    const f = (t - this.start()) / (this.end() - this.start());
    r.ghost.hidden = false;
    r.ghost.style.left = `${f * 100}%`;
    r.ghost.textContent = clock(t, this.start());
  }

  hoverAt(x, t) {
    const r = this.refs;
    const view = this.viewData();
    if (!view) return;
    const box = r.track.getBoundingClientRect();
    const near = view.markers.filter((m) => Math.abs((m.x * box.width + box.left) - x) < 6 || (m.w && t >= m.t && t <= m.end));
    r.tip.hidden = false;
    r.tip.style.left = `${Math.min(box.width - 120, Math.max(0, x - box.left))}px`;
    fill(r.tip, h('strong', {}, clock(t, this.start())), ...near.slice(0, 3).map((m) => h('span', {}, m.label)));
  }

  flashMarker(m) {
    const el = [...this.refs.markers.children].find((b) => b.dataset.label === m.label);
    if (!el) return;
    el.classList.remove('is-flash');
    void el.offsetWidth;
    el.classList.add('is-flash');
  }

  // ---------- the cards under the stage ----------

  renderTable(hud, other) {
    const names = this.names();
    const rows = shiftTable(other && this.pick.view === 'b' ? other : hud, other ? (this.pick.view === 'b' ? hud : other) : null, this.viewData()?.timeline.currency);
    const b = this.pick.b;
    const r = this.refs;
    fill(r.table, h('table', { class: 'ag-sim-table ag-th-live-table' },
      h('thead', {}, h('tr', {}, h('th', {}, `At ${clock(hud.t, this.start())}`), h('th', { class: this.pick.view === 'a' ? 'is-on' : '' }, `A · ${names.a}`), b && h('th', { class: this.pick.view === 'b' ? 'is-on' : '' }, `B · ${names.b}`), b && h('th', {}, 'B − A'))),
      h('tbody', {}, rows.map((row) => h('tr', {}, h('td', {}, row.label), h('td', {}, row.a), b && h('td', {}, row.b), b && h('td', { class: `is-${row.tone}` }, row.delta ?? '–'))))));
  }

  renderVerdict() {
    const r = this.refs;
    const results = this.results;
    if (!results) return fill(r.verdict, h('p', { class: 'ag-muted' }, 'The 30 shifts are still running.'));
    const base = results.scenarios.find((s) => s.kind === 'base');
    const currency = results.economics.currency;
    const seed = this.seed();
    const standing = seedStanding(results, this.pick.a, seed);
    const out = [];
    const scenarioA = results.scenarios.find((s) => s.id === this.pick.a);
    if (standing && scenarioA) {
      const { mean, low, high } = base.kpis.output;
      const difference = standing.output - mean;
      const kind = WHICH.find((w) => w.id === standing.which);
      out.push(
        h('div', { class: 'ag-standing-head' },
          h('span', {}, `${this.choice(this.pick.a).name} · Shift ${seed}`),
          kind && h('strong', { title: kind.hint }, kind.label)),
        h('div', { class: 'ag-standing-output' },
          h('strong', {}, num(standing.output)), 'good units at shift end'),
        h('div', { class: 'ag-standing-ranks', 'aria-hidden': 'true' },
          Array.from({ length: standing.of }, (_, i) => h('i', { class: i + 1 === standing.rank ? 'is-current' : '' }))),
        h('div', { class: 'ag-standing-head' },
          h('b', {}, `Rank ${standing.rank} of ${standing.of}`),
          h('span', {}, Math.abs(difference) < 0.05 ? 'At base average' : `${num(Math.abs(difference), 1)} units ${difference > 0 ? 'above' : 'below'} base average`)),
        h('dl', { class: 'ag-standing-reference' },
          h('div', {}, h('dt', {}, `Base average · ${base.perRun?.length || results.runs} shifts`), h('dd', {}, num(mean, 1))),
          h('div', {}, h('dt', {}, '95% range for mean'), h('dd', {}, `${num(low, 1)}–${num(high, 1)}`))));
    }
    const verdictOf = (id) => {
      if (id === 'base') return null;
      const scenario = results.scenarios.find((s) => s.id === id)
        ?? this.sim.whatIfs.find((w) => (w.id === id || w.saved === id) && w.status === 'done')?.scenario;
      return scenario ? versus(scenario, base, currency) : null;
    };
    [this.pick.a, this.pick.b].filter((id) => id && id !== 'base').forEach((id) => {
      const v = verdictOf(id);
      const c = this.choice(id);
      if (v) {
        out.push(h('div', { class: `ag-th-verdict-row is-${v.verdict}` }, icon(v.verdict === 'better' ? 'circle-check' : v.verdict === 'worse' ? 'circle-alert' : 'scale', 15),
          h('div', {}, h('strong', {}, `${c.name} against the base case`), h('p', {}, v.text))));
      } else {
        out.push(h('div', { class: 'ag-th-verdict-row is-same' }, icon('info', 15), h('div', {}, h('strong', {}, c.name),
          h('p', {}, 'Not run over 30 shifts yet: one shift is one shift\'s luck.'),
          c.kind === 'saved' && h('button', { type: 'button', class: 'ag-btn is-small', disabled: this.state.busy, onclick: () => this.actions.simWhatIf({ saved: id }) }, icon('play', 13), 'Run it over 30 shifts'))));
      }
    });
    if (this.pick.b && this.pick.a !== 'base') out.push(h('p', { class: 'ag-muted' }, 'The 30-shift verdicts are each against the base case.'));
    fill(r.verdict, ...out);
  }

  /** The twin app's two looks, as switches under the stage: the Digital Twin View and the Factory Hall. */
  renderLooks() {
    const r = this.refs;
    // In the bright hall the glass cards need more body to stay readable.
    r.stage.classList.toggle('is-hall', Boolean(this.stage && this.look.hall));
    const ready = Boolean(this.stage);
    const look = (id, iconName, label, hint, on, set) => h('button', {
      type: 'button', role: 'switch', class: `ag-th-look${on ? ' is-on' : ''}`, 'data-look': id, 'aria-checked': String(on), disabled: !ready, title: hint,
      onclick: () => { set(!on); this.renderLooks(); },
    }, h('span', { class: 'ag-th-look-switch', 'aria-hidden': 'true' }, h('i')), icon(iconName, 14), h('span', {}, label));
    fill(r.looks,
      look('twin', 'scan-eye', 'Digital twin view', 'The blue see-through look of the twin, the same as the twin app\'s Digital Twin View', this.look.twin, (on) => { this.look.twin = on; this.stage?.setTwinView(on); }),
      look('hall', 'factory', 'Factory hall', 'The line inside the factory hall, the same as the twin app\'s Factory Hall', this.look.hall, (on) => { this.look.hall = on; this.stage?.setHall(on); }));
  }

  // ---------- the station panel ----------

  openPanel(index) {
    if (index == null) return this.closePanel();
    this.station = index;
    this.refs.panel.hidden = false;
    const view = this.viewData();
    const t = this.now();
    this.renderPanel(view ? statesAt(view.states, t) : [], this.otherData() ? statesAt(this.otherData().states, t) : null);
    return null;
  }

  closePanel() {
    this.station = null;
    this.refs.panel.hidden = true;
  }

  renderPanel(states, otherStates) {
    const i = this.station;
    const view = this.viewData();
    if (i == null || !view) return;
    const s = view.timeline.stations[i];
    const k = view.timeline.final.stations[s.id];
    const planned = view.timeline.final.shift.plannedSeconds;
    const over = this.results ? stationRows(this.results, this.sim.stations).find((row) => row.id === s.id) : null;
    const causes = Object.entries(k.downtime ?? {}).sort((x, y) => y[1].seconds - x[1].seconds);
    const names = this.names();
    const state = states[i] ?? 'idle';
    fill(this.refs.panel, 
      h('header', {}, h('div', {}, h('em', {}, `Station ${i + 1}`), h('strong', {}, `${s.code} ${s.name ?? ''}`)),
        h('button', { type: 'button', class: 'ag-icon-btn', 'aria-label': 'Close', onclick: () => this.closePanel() }, icon('x', 14))),
      h('p', { class: 'ag-th-panel-state', 'data-state': state }, icon(STATE_ICONS[state], 13), `${STATE_WORDS[state]} now`, otherStates && otherStates[i] !== state && h('span', {}, ` · ${names.other}: ${STATE_WORDS[otherStates[i]].toLowerCase()}`)),
      h('dl', { class: 'ag-th-panel-facts' },
        h('dt', {}, 'This shift'), h('dd', {}, `${num(k.units)} cars · OEE ${pct(k.oee)}`),
        h('dt', {}, 'Down'), h('dd', {}, `${num(k.down / 60, 1)} min, ${num(k.stops)} stops`),
        h('dt', {}, 'Starved · blocked'), h('dd', {}, `${pct(k.starved / planned, 0)} · ${pct(k.blocked / planned, 0)}`),
        over && [h('dt', {}, 'Over 30 shifts'), h('dd', {}, `works ${pct(over.utilisation, 0)}, down ${num(over.downMinutes, 1)} min${over.bottleneck ? ', the bottleneck' : ''}`)]),
      causes.length > 0 && h('ul', { class: 'ag-th-panel-causes' }, causes.map(([name, c]) => h('li', {}, icon('wrench', 12), h('span', {}, name), h('b', {}, `${num(c.seconds / 60, 1)} min · ${c.stops}×`)))),
      h('footer', {},
        h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => this.goToMoment({ kind: 'station', station: s.id }) }, icon('scan-eye', 13), 'Its longest breakdown'),
        h('button', { type: 'button', class: 'ag-btn is-small is-primary', onclick: () => this.actions.simTryStation(i) }, icon('flask-conical', 13), 'Try a what-if here')));
  }

  dispose() {
    if (this.full) this.toggleFull(false);
    document.removeEventListener('keydown', this.onDocKey);
    document.removeEventListener('fullscreenchange', this.onFullscreen);
    this.looping = false;
    this.editor?.exit();
    this.editorHud?.dispose();
    this.player?.dispose();
    this.stage?.dispose();
    this.el.remove();
  }
}

/** replaceChildren for h()-style children: arrays flattened, null and false left out. */
function fill(el, ...children) {
  el.replaceChildren(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
}

function set(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function groupBy(list, key) {
  return list.reduce((out, item) => { (out[key(item)] ??= []).push(item); return out; }, {});
}
