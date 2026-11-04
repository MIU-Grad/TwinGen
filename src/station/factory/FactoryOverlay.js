import * as THREE from 'three';
import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, Eye, EyeOff, Package, createElement } from 'lucide';
import './factoryOverlay.css';

/*
 * KPI values below are mock / sample data for the demo. They are kept mutually
 * consistent (e.g. 4,128 cans = 1,032 cases = 38 pallets of 27) and every KPI group
 * is labelled "Sample data" in the UI. Live process state comes from the factory.
 */
const FACTORY_KPIS = [
  { label: 'Production output', value: '4,128', unit: 'cans', meta: 'This shift, target 4,300' },
  { label: 'Efficiency', value: '96.0', unit: '%', meta: 'Output against shift plan' },
  { label: 'OEE', value: '81.7', unit: '%', meta: 'Avail. 93.1  Perf. 90.6  Qual. 96.9' },
  { label: 'Completed boxes', value: '1,032', unit: 'cases', meta: '<strong>38</strong> pallets wrapped' },
];

const STATIONS = [
  {
    name: 'Filling & Capping',
    summary: '4-head volumetric filler with servo capper',
    liveKey: 'station1',
    kpis: [
      { label: 'Throughput', value: '8.6', unit: 'cans/min', meta: 'Rated 11.4, paced by packing' },
      { label: 'Fill accuracy', value: '99.6', unit: '%', meta: 'Spec 99.5 % or better' },
      { label: 'Cap torque', value: '2.6', unit: 'Nm', meta: 'Window 2.4 to 2.8 Nm' },
      { label: 'Availability', value: '94.2', unit: '%', meta: '<strong>+1.3 pts</strong> vs last shift' },
    ],
  },
  {
    name: 'Case Packing',
    summary: 'Gantry robot packs 4 cans per case',
    liveKey: 'station2',
    kpis: [
      { label: 'Cases per hour', value: '129', unit: 'cases/h', meta: 'Line bottleneck, target 132' },
      { label: 'Pick success', value: '99.8', unit: '%', meta: '2 misses in 1,032 picks' },
      { label: 'Cycle time', value: '27.6', unit: 's', meta: 'Per case of 4 cans' },
      { label: 'Carton waste', value: '0.4', unit: '%', meta: '<strong>-0.2 pts</strong> vs last shift' },
    ],
  },
  {
    name: 'Palletizing & Wrapping',
    summary: 'ABB robot stacks 3 × 3 × 3, then stretch wrap',
    liveKey: 'station3',
    kpis: [
      { label: 'Cases palletized', value: '129', unit: 'cases/h', meta: 'Robot capacity 252/h' },
      { label: 'Pallet cycle', value: '12.6', unit: 'min', meta: 'Stack, transfer and wrap' },
      { label: 'Robot utilization', value: '51.2', unit: '%', meta: 'Paced by case packing' },
      { label: 'Film per pallet', value: '0.42', unit: 'kg', meta: '<strong>-6 %</strong> vs last week' },
    ],
  },
];

/** The lubricant line's overlay content; other lines pass their own `config`. */
export const LUBRICANT_OVERLAY = {
  title: 'Lubricant Line 01',
  subtitle: 'Raw materials to finished pallet',
  overviewLabel: 'Factory overview',
  kpis: FACTORY_KPIS,
  stations: STATIONS,
  productToggle: true,
};

const VIEWPORT_PADDING = 12;
const LABEL_LIFT = 0.6;
const FLY_SECONDS = 1.15;
const INSPECT_MIN_DISTANCE = 0.25;
const CLICK_TOLERANCE_PX = 5;
const ACCENT = 0x00bde3;

const LEADER = 46; // px between a station's marker and the bottom of its tag
const TAG_GAP = 8; // px kept between tags (and between a tag and the telemetry strip)
const FOLLOW_RATE = 16; // how quickly tags glide to their new place (1/s)
const BRACKET_PAD = 10; // px around a station's outline for the lock-on brackets
const IDLE_STATES = new Set(['IDLE', 'EMPTY', 'STOPPED', 'READY', 'WAITING', '—']);

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, className, html) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html !== undefined) node.innerHTML = html;
  return node;
}

function svgEl(tag, className) {
  const node = document.createElementNS(SVG_NS, tag);
  if (className) node.setAttribute('class', className);
  return node;
}

function icon(node, size = 16) {
  return createElement(node, { width: size, height: size, 'stroke-width': 1.75, 'aria-hidden': 'true' });
}

function kpiCell({ label, value, unit, meta }, className) {
  const cell = el('div', className);
  cell.append(
    el('span', 'fx-kpi-label', label),
    el('span', 'fx-kpi-value', `${value}<span class="fx-kpi-unit">${unit}</span>`),
    el('span', 'fx-kpi-meta', meta),
  );
  return cell;
}

/** "FILLING · Dispensing oil" → { state: 'FILLING', step: 'Dispensing oil' }. */
function splitStatus(text = '—') {
  const [state, ...rest] = String(text).split(' · ');
  return { state: state.trim().toUpperCase(), step: rest.join(' · ') };
}

const overlaps = (a, b) => a.left < b.right + TAG_GAP && a.right + TAG_GAP > b.left && a.top < b.bottom + TAG_GAP && a.bottom + TAG_GAP > b.top;

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Interactive information layer for the Factory scene. It never touches station geometry or
 * production state; its only 3D content is the floor brackets.
 *
 *   Telemetry strip: the line's name, live state and shift KPIs, docked at the top of the view
 *     (screen space, so it never collides with anything in the scene).
 *   Station markers: a live dot on each station with a leader line up to a compact tag. Tags push
 *     each other apart so they never overlap, glide when the camera moves, and fade out when their
 *     station leaves the view instead of piling up at the edges.
 *   Lock-on: hovering a station (in the view or its tag) frames it with corner brackets.
 *   Inspect: clicking flies the camera to the station, keeps it locked, and docks its details on
 *     the right with a link line from the station to the panel. Previous / next step along the line.
 */
export class FactoryOverlay {
  constructor({ container, camera, controls, domElement, factory, config = LUBRICANT_OVERLAY }) {
    this.config = config;
    this.container = container;
    this.camera = camera;
    this.controls = controls;
    this.domElement = domElement;
    this.factory = factory;
    this.active = false;
    this.uiVisible = true;
    this.focused = null;
    this.meshHover = null;
    this.labelHover = null;
    this.boxes = [];
    this.tween = null;
    this.overview = null;
    this.highlights = null;
    this.raycaster = new THREE.Raycaster();
    this.projected = new THREE.Vector3();
    this.corner = new THREE.Vector3();
    this.size = { width: 0, height: 0 };
    this.buildDom();
    this.bindEvents();
  }

  // ---- DOM -----------------------------------------------------------------------------

  buildDom() {
    const root = el('div', 'fx-overlay');
    root.hidden = true;
    this.root = root;

    // Lines, markers and brackets, drawn in view pixels.
    this.svg = svgEl('svg', 'fx-lines');
    this.svg.setAttribute('aria-hidden', 'true');
    this.link = svgEl('polyline', 'fx-link');
    this.linkEnd = svgEl('circle', 'fx-link-end');
    this.linkEnd.setAttribute('r', '3');
    root.append(this.svg);

    // Telemetry strip.
    this.strip = el('section', 'fx-strip fx-info');
    this.strip.setAttribute('aria-label', 'Line overview');
    const title = el('button', 'fx-strip-title');
    title.type = 'button';
    title.title = 'Show the whole line';
    title.append(el('span', 'fx-strip-name', this.config.title), el('span', 'fx-strip-sub', this.config.subtitle));
    title.addEventListener('click', () => this.showOverview());
    this.lineState = el('span', 'fx-line-state');
    this.lineStateText = el('span', '', 'Idle');
    this.lineState.append(el('span', 'fx-pulse'), this.lineStateText);
    const kpis = el('div', 'fx-strip-kpis');
    this.config.kpis.forEach((kpi) => kpis.append(kpiCell(kpi, 'fx-strip-kpi')));
    this.strip.append(title, this.lineState, kpis, el('span', 'fx-chip', 'Sample data'));
    root.append(this.strip);

    // One marker, tag and bracket set per station.
    this.stations = this.config.stations.map((station, index) => {
      const n = index + 1;
      const group = svgEl('g', 'fx-mark');
      const brackets = svgEl('path', 'fx-brackets');
      const leader = svgEl('line', 'fx-leader');
      const ring = svgEl('circle', 'fx-ring');
      ring.setAttribute('r', '9');
      const dot = svgEl('circle', 'fx-dot');
      dot.setAttribute('r', '3.5');
      group.append(brackets, leader, ring, dot);
      this.svg.append(group);

      const tag = el('button', 'fx-tag fx-info is-off');
      tag.type = 'button';
      tag.setAttribute('aria-label', `Inspect station ${n}, ${station.name}`);
      const stateText = el('span', 'fx-tag-state-text', '—');
      const state = el('span', 'fx-tag-state');
      state.append(el('span', 'fx-pulse'), stateText);
      const reveal = el('span', 'fx-tag-reveal');
      const revealInner = el('span');
      const cta = el('span', 'fx-tag-cta', 'Inspect');
      cta.append(icon(ArrowUpRight, 13));
      revealInner.append(el('span', 'fx-tag-summary', station.summary), cta);
      reveal.append(revealInner);
      const body = el('span', 'fx-tag-body');
      body.append(el('span', 'fx-tag-name', station.name), state, reveal);
      tag.append(el('span', 'fx-tag-index', String(n).padStart(2, '0')), body);
      tag.addEventListener('click', () => this.focusStation(index));
      tag.addEventListener('pointerenter', () => { this.labelHover = index; });
      tag.addEventListener('pointerleave', () => { if (this.labelHover === index) this.labelHover = null; });
      tag.addEventListener('focus', () => { this.labelHover = index; });
      tag.addEventListener('blur', () => { if (this.labelHover === index) this.labelHover = null; });

      const caption = el('span', 'fx-caption fx-info is-off', `Station ${String(n).padStart(2, '0')}`);
      root.append(tag, caption);
      return { ...station, n, group, brackets, leader, ring, dot, tag, stateText, caption, x: null, y: null, locked: false, stateValue: '' };
    });
    this.svg.append(this.link, this.linkEnd);

    // Docked details of the inspected station.
    this.inspector = el('section', 'fx-inspector fx-info is-off');
    this.inspector.setAttribute('aria-label', 'Station details');
    this.inspector.setAttribute('aria-live', 'polite');
    const head = el('header', 'fx-insp-head');
    this.inspIndex = el('span', 'fx-insp-index');
    const titles = el('div', 'fx-insp-titles');
    this.inspName = el('h3');
    this.inspSummary = el('p');
    titles.append(this.inspName, this.inspSummary);
    head.append(this.inspIndex, titles, el('span', 'fx-chip', 'Sample data'));
    const live = el('div', 'fx-insp-live');
    this.inspState = el('span', 'fx-insp-state');
    this.inspStep = el('span', 'fx-insp-step');
    live.append(el('span', 'fx-pulse'), this.inspState, this.inspStep);
    this.inspGrid = el('div', 'fx-insp-grid');
    const nav = el('footer', 'fx-insp-nav');
    this.prevButton = el('button', 'fx-insp-step-btn');
    this.prevButton.type = 'button';
    this.prevButton.append(icon(ChevronLeft), el('span', '', 'Previous'));
    this.prevButton.addEventListener('click', () => this.stepFocus(-1));
    this.nextButton = el('button', 'fx-insp-step-btn');
    this.nextButton.type = 'button';
    this.nextButton.append(el('span', '', 'Next'), icon(ChevronRight));
    this.nextButton.addEventListener('click', () => this.stepFocus(1));
    this.inspCount = el('span', 'fx-insp-count');
    nav.append(this.prevButton, this.inspCount, this.nextButton);
    this.inspector.append(head, live, this.inspGrid, nav);
    root.append(this.inspector);

    // Viewport controls.
    this.backButton = el('button', 'fx-btn fx-back is-off');
    this.backButton.type = 'button';
    this.backButton.append(icon(ArrowLeft), el('span', '', this.config.overviewLabel), el('kbd', '', 'Esc'));
    this.backButton.addEventListener('click', () => this.showOverview());

    this.toggleButton = el('button', 'fx-btn fx-toggle');
    this.toggleButton.type = 'button';
    this.toggleButton.addEventListener('click', () => this.setUiVisible(!this.uiVisible));
    this.renderToggle();

    // Switches the jerry cans between the station's own can and the yellow retail can.
    this.canButton = el('button', 'fx-btn fx-can');
    this.canButton.type = 'button';
    this.canButton.title = 'Switch the jerry can design';
    this.canButton.addEventListener('click', () => this.toggleCanLook());
    this.renderCanButton();

    root.append(this.backButton);
    if (this.config.productToggle) root.append(this.canButton);
    root.append(this.toggleButton);
    this.container.append(root);
  }

  renderToggle() {
    this.toggleButton.replaceChildren(
      icon(this.uiVisible ? EyeOff : Eye),
      el('span', '', this.uiVisible ? 'Hide UI' : 'Show UI'),
      el('kbd', '', 'H'),
    );
    this.toggleButton.setAttribute('aria-pressed', String(!this.uiVisible));
  }

  toggleCanLook() {
    this.factory.setCanLook(this.factory.canLook === 'branded' ? 'classic' : 'branded');
    this.renderCanButton();
  }

  renderCanButton() {
    const branded = this.factory.canLook === 'branded';
    this.canButton.replaceChildren(
      icon(Package),
      el('span', '', branded ? 'Can: Shell' : 'Can: Classic'),
      el('kbd', '', 'C'),
    );
    this.canButton.setAttribute('aria-pressed', String(branded));
  }

  renderInspector(index) {
    const station = this.stations[index];
    this.inspIndex.textContent = String(station.n).padStart(2, '0');
    this.inspName.textContent = station.name;
    this.inspSummary.textContent = station.summary;
    this.inspGrid.replaceChildren(...station.kpis.map((kpi) => kpiCell(kpi, 'fx-insp-kpi')));
    this.inspCount.textContent = `${station.n} / ${this.stations.length}`;
    this.prevButton.disabled = index === 0;
    this.nextButton.disabled = index === this.stations.length - 1;
    this.inspLive = '';
  }

  // ---- Events ----------------------------------------------------------------------------

  bindEvents() {
    let down = null;
    let pendingMove = null;
    this.domElement.addEventListener('pointermove', (event) => {
      if (!this.active || event.buttons) return;
      const queued = pendingMove;
      pendingMove = event;
      if (queued) return;
      requestAnimationFrame(() => {
        const latest = pendingMove;
        pendingMove = null;
        if (latest && this.active) this.meshHover = this.pick(latest);
      });
    });
    this.domElement.addEventListener('pointerleave', () => { this.meshHover = null; });
    this.domElement.addEventListener('pointerdown', (event) => {
      if (this.active && event.button === 0) down = { x: event.clientX, y: event.clientY };
    });
    this.domElement.addEventListener('pointerup', (event) => {
      const start = down;
      down = null;
      if (!this.active || !start || this.tween) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_TOLERANCE_PX) return;
      const index = this.pick(event);
      if (index !== null) this.focusStation(index);
    });
    window.addEventListener('keydown', (event) => {
      if (!this.active || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === 'Escape' && this.focused !== null) this.showOverview();
      if (event.key === 'h' || event.key === 'H') this.setUiVisible(!this.uiVisible);
      if ((event.key === 'c' || event.key === 'C') && this.config.productToggle) this.toggleCanLook();
      if (this.focused !== null && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        event.preventDefault();
        this.stepFocus(event.key === 'ArrowRight' ? 1 : -1);
      }
    });
  }

  /** Index of the nearest station whose bounds the pointer ray hits, or null. */
  pick(event) {
    const rect = this.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    let best = null;
    let bestDistance = Infinity;
    const hit = new THREE.Vector3();
    this.boxes.forEach((box, index) => {
      if (!this.raycaster.ray.intersectBox(box, hit)) return;
      const distance = hit.distanceTo(this.raycaster.ray.origin);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });
    return best;
  }

  // ---- Lifecycle -------------------------------------------------------------------------

  /** Call after the factory is shown and the camera framed on it. */
  activate() {
    this.active = true;
    this.root.hidden = false;
    this.focused = null;
    this.meshHover = null;
    this.labelHover = null;
    this.stations.forEach((station) => { station.x = null; station.y = null; });
    this.factory.root.updateMatrixWorld(true);
    this.boxes = this.factory.stationRoots.map((root) => new THREE.Box3().setFromObject(root));
    this.lineBounds = this.boxes.reduce((all, box) => all.union(box), new THREE.Box3());
    this.overview = { position: this.camera.position.clone(), target: this.controls.target.clone() };
    // The whole-line framing sets a ~3.6 m zoom floor; allow close inspection of station details.
    this.savedMinDistance = this.controls.minDistance;
    this.controls.minDistance = INSPECT_MIN_DISTANCE;
    this.buildHighlights();
  }

  deactivate() {
    this.active = false;
    this.root.hidden = true;
    this.tween = null;
    this.controls.enabled = true;
    if (this.savedMinDistance !== undefined) this.controls.minDistance = this.savedMinDistance;
    this.domElement.style.cursor = '';
    this.highlights?.group.removeFromParent();
    this.highlights = null;
  }

  setUiVisible(visible) {
    this.uiVisible = visible;
    this.renderToggle();
  }

  // ---- Camera ----------------------------------------------------------------------------

  focusStation(index) {
    this.focused = index;
    this.labelHover = null;
    this.renderInspector(index);
    this.flyTo(this.stationPose(this.boxes[index]));
  }

  stepFocus(direction) {
    if (this.focused === null || this.tween) return;
    const next = this.focused + direction;
    if (next >= 0 && next < this.stations.length) this.focusStation(next);
  }

  showOverview() {
    this.focused = null;
    if (this.overview) this.flyTo(this.overview);
  }

  stationPose(box) {
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const radius = size.length() / 2;
    const halfVertical = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const halfHorizontal = Math.atan(Math.tan(halfVertical) * this.camera.aspect);
    const distance = (radius / Math.sin(Math.min(halfVertical, halfHorizontal))) * 0.78;
    const target = new THREE.Vector3(center.x, box.min.y + size.y * 0.35, center.z);
    const direction = new THREE.Vector3(0.38, 0.58, 1).normalize();
    return { position: target.clone().addScaledVector(direction, distance), target };
  }

  flyTo({ position, target }) {
    if (reducedMotion()) {
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.tween = null;
      this.controls.enabled = true;
      return;
    }
    this.tween = {
      fromPosition: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      toPosition: position.clone(),
      toTarget: target.clone(),
      progress: 0,
    };
    this.controls.enabled = false;
  }

  // ---- Floor brackets (hover / selection feedback) -----------------------------------------

  buildHighlights() {
    this.highlights?.group.removeFromParent();
    const group = new THREE.Group();
    group.name = 'FactoryOverlayHighlights';
    const items = this.boxes.map((box, index) => {
      const material = new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
      const fillMaterial = material.clone();
      const station = new THREE.Group();
      station.name = `Station ${index + 1} brackets`;
      const margin = 0.35;
      const minX = box.min.x - margin;
      const maxX = box.max.x + margin;
      const minZ = box.min.z - margin;
      const maxZ = box.max.z + margin;
      const arm = Math.min(1.4, (maxX - minX) * 0.16, (maxZ - minZ) * 0.3);
      const width = 0.08;
      const strip = (w, d, x, z) => {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, 0.03, z);
        mesh.renderOrder = 5;
        station.add(mesh);
      };
      [[minX, 1], [maxX, -1]].forEach(([x, sx]) => {
        [[minZ, 1], [maxZ, -1]].forEach(([z, sz]) => {
          strip(arm, width, x + sx * arm / 2, z + sz * width / 2);
          strip(width, arm, x + sx * width / 2, z + sz * arm / 2);
        });
      });
      const fill = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX, maxZ - minZ), fillMaterial);
      fill.rotation.x = -Math.PI / 2;
      fill.position.set((minX + maxX) / 2, 0.025, (minZ + maxZ) / 2);
      fill.renderOrder = 4;
      station.add(fill);
      group.add(station);
      return { material, fillMaterial, level: 0 };
    });
    // Hover/focus outlines are UI: they keep their own look in Digital Twin View.
    group.userData.helper = true;
    this.factory.root.add(group);
    this.highlights = { group, items };
  }

  // ---- Frame update ------------------------------------------------------------------------

  update(delta) {
    if (!this.active) return;
    this.updateTween(delta);
    const hot = this.uiVisible && this.focused === null ? (this.labelHover ?? this.meshHover) : null;
    this.domElement.style.cursor = this.meshHover !== null && !this.tween ? 'pointer' : '';
    this.updateHighlights(delta, hot);
    this.updateDom(hot, delta);
  }

  updateTween(delta) {
    const tween = this.tween;
    if (!tween) return;
    tween.progress = Math.min(tween.progress + delta / FLY_SECONDS, 1);
    const eased = easeInOutCubic(tween.progress);
    this.camera.position.lerpVectors(tween.fromPosition, tween.toPosition, eased);
    this.controls.target.lerpVectors(tween.fromTarget, tween.toTarget, eased);
    if (tween.progress >= 1) {
      this.tween = null;
      this.controls.enabled = true;
    }
  }

  updateHighlights(delta, hot) {
    if (!this.highlights) return;
    this.highlights.group.visible = this.uiVisible;
    const rate = reducedMotion() ? 1 : Math.min(delta * 8, 1);
    this.highlights.items.forEach((item, index) => {
      const target = hot === index ? 1 : this.focused === index ? 0.55 : 0;
      item.level += (target - item.level) * rate;
      item.material.opacity = 0.9 * item.level;
      item.fillMaterial.opacity = 0.07 * item.level;
    });
  }

  /** Projects a world point to view pixels; null when behind the camera. */
  toScreen(point, width, height) {
    this.projected.copy(point).project(this.camera);
    if (this.projected.z > 1) return null;
    return { x: (this.projected.x + 1) / 2 * width, y: (1 - this.projected.y) / 2 * height };
  }

  /** A station's outline on screen (its box's eight corners), or null if any is behind the camera. */
  screenBounds(box, width, height) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < 8; i += 1) {
      this.corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
      const screen = this.toScreen(this.corner, width, height);
      if (!screen) return null;
      minX = Math.min(minX, screen.x);
      minY = Math.min(minY, screen.y);
      maxX = Math.max(maxX, screen.x);
      maxY = Math.max(maxY, screen.y);
    }
    return { left: minX - BRACKET_PAD, top: minY - BRACKET_PAD, right: maxX + BRACKET_PAD, bottom: maxY + BRACKET_PAD };
  }

  /** Element rectangle in view pixels. */
  rectOf(element) {
    const box = element.getBoundingClientRect();
    const origin = this.containerRect;
    return { left: box.left - origin.left, top: box.top - origin.top, right: box.right - origin.left, bottom: box.bottom - origin.top };
  }

  updateDom(hot, delta) {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width !== this.size.width || height !== this.size.height) {
      this.size = { width, height };
      this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    }
    this.containerRect = this.container.getBoundingClientRect();
    // The app's floating panels cover the view's edges; the page says how far (--hud-safe-*).
    const style = getComputedStyle(this.container);
    const inset = (side) => VIEWPORT_PADDING + (parseFloat(style.getPropertyValue(`--hud-safe-${side}`)) || 0);
    const safe = { top: inset('top'), left: inset('left'), right: inset('right') };
    const overview = this.focused === null;
    const visible = this.uiVisible;
    const status = this.factory.status;
    const follow = reducedMotion() ? 1 : 1 - Math.exp(-FOLLOW_RATE * delta);

    // Telemetry strip: the line's live state.
    const stripOn = visible && overview;
    this.strip.classList.toggle('is-off', !stripOn);
    const lineRunning = String(status.state).toUpperCase() === 'RUNNING';
    if (this.lineStateText.textContent !== (lineRunning ? 'Running' : 'Idle')) this.lineStateText.textContent = lineRunning ? 'Running' : 'Idle';
    this.lineState.classList.toggle('is-live', lineRunning);

    // Where each station is on screen and what it is doing.
    const items = this.stations.map((station, index) => {
      const box = this.boxes[index];
      const top = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y + LABEL_LIFT, (box.min.z + box.max.z) / 2);
      const point = this.toScreen(top, width, height);
      const inView = Boolean(point) && point.x > 0 && point.x < width && point.y > 0 && point.y < height;
      const { state, step } = splitStatus(status[station.liveKey]);
      const live = !IDLE_STATES.has(state) && lineRunning;
      if (station.stateValue !== state) {
        station.stateValue = state;
        station.stateText.textContent = state === '—' ? 'Waiting' : state.toLowerCase();
      }
      station.tag.classList.toggle('is-live', live);
      station.group.classList.toggle('is-live', live);
      return { station, index, point, inView, state, step, live };
    });

    // Tags: nearest stations first; any tag that would overlap one already placed (or the strip)
    // moves up above it, and its leader line stretches to keep pointing at its station.
    const placed = stripOn ? [this.rectOf(this.strip)] : [];
    const tagged = items.filter((item) => visible && overview && item.inView).sort((a, b) => b.point.y - a.point.y);
    const shown = new Set(tagged.map((item) => item.index));
    tagged.forEach(({ station, point, index }) => {
      const { tag } = station;
      tag.classList.remove('is-off');
      tag.classList.toggle('is-hot', hot === index);
      const w = tag.offsetWidth;
      const h = tag.offsetHeight;
      const rect = { left: 0, top: 0, right: 0, bottom: 0 };
      rect.left = THREE.MathUtils.clamp(point.x - w / 2, safe.left, Math.max(safe.left, width - safe.right - w));
      rect.right = rect.left + w;
      // Move off whatever it overlaps: up first; if that leaves the view, down below it instead.
      const settle = (startTop, direction) => {
        rect.top = startTop;
        rect.bottom = rect.top + h;
        for (let pass = 0; pass <= placed.length; pass += 1) {
          const hit = placed.find((other) => overlaps(rect, other));
          if (!hit) return true;
          rect.top = direction < 0 ? hit.top - h - TAG_GAP : hit.bottom + TAG_GAP;
          rect.bottom = rect.top + h;
        }
        return !placed.some((other) => overlaps(rect, other));
      };
      const desired = Math.max(point.y - LEADER - h, safe.top);
      if (!settle(desired, -1) || rect.top < safe.top) settle(desired, 1);
      placed.push(rect);
      // Glide toward the new place; snap the first time it shows.
      if (station.x === null) {
        station.x = rect.left;
        station.y = rect.top;
      } else {
        station.x += (rect.left - station.x) * follow;
        station.y += (rect.top - station.y) * follow;
      }
      tag.style.transform = `translate3d(${Math.round(station.x)}px, ${Math.round(station.y)}px, 0)`;
      // The leader meets whichever edge of the tag faces its station.
      const endX = THREE.MathUtils.clamp(point.x, station.x + 14, station.x + w - 14);
      const endY = point.y >= station.y + h ? station.y + h : point.y <= station.y ? station.y : point.y;
      station.leader.setAttribute('x1', point.x.toFixed(1));
      station.leader.setAttribute('y1', point.y.toFixed(1));
      station.leader.setAttribute('x2', endX.toFixed(1));
      station.leader.setAttribute('y2', endY.toFixed(1));
    });

    // Markers, lock-on brackets and the inspected station's link to its panel.
    const inspectorOn = visible && !overview && (!this.tween || this.tween.progress > 0.55);
    this.inspector.classList.toggle('is-off', !inspectorOn);
    const panel = inspectorOn ? this.rectOf(this.inspector) : null;
    // Brackets stay inside the free part of the view (clear of the panels and the back button),
    // so a station bigger than the screen is still framed.
    const frame = {
      left: safe.left,
      top: safe.top + (overview ? 0 : 52),
      right: panel ? panel.left - 56 : width - safe.right,
      bottom: height - VIEWPORT_PADDING - 56,
    };
    let link = null;
    items.forEach(({ station, index, point, inView, state, step }) => {
      if (!shown.has(index)) {
        station.tag.classList.add('is-off');
        station.x = null;
      }
      const isFocus = this.focused === index;
      const markerOn = visible && inView && (overview || isFocus);
      station.group.classList.toggle('is-off', !markerOn);
      station.leader.classList.toggle('is-off', !shown.has(index));
      if (markerOn) {
        station.dot.setAttribute('cx', point.x.toFixed(1));
        station.dot.setAttribute('cy', point.y.toFixed(1));
        station.ring.setAttribute('cx', point.x.toFixed(1));
        station.ring.setAttribute('cy', point.y.toFixed(1));
      }

      const lockOn = visible && (isFocus || (overview && hot === index));
      let bounds = lockOn ? this.screenBounds(this.boxes[index], width, height) : null;
      if (bounds) {
        bounds = {
          left: Math.max(bounds.left, frame.left),
          top: Math.max(bounds.top, frame.top),
          right: Math.min(bounds.right, frame.right),
          bottom: Math.min(bounds.bottom, frame.bottom),
        };
        if (bounds.right - bounds.left < 48 || bounds.bottom - bounds.top < 48) bounds = null;
      }
      const locked = Boolean(bounds);
      if (locked !== station.locked) {
        station.locked = locked;
        station.brackets.classList.toggle('is-locked', locked);
      }
      station.caption.classList.toggle('is-off', !(locked && isFocus && inspectorOn));
      if (bounds) {
        const { left, top, right, bottom } = bounds;
        const arm = THREE.MathUtils.clamp(Math.min(right - left, bottom - top) * 0.18, 10, 30);
        station.brackets.setAttribute('d', [
          `M${left},${top + arm}V${top}H${left + arm}`,
          `M${right - arm},${top}H${right}V${top + arm}`,
          `M${right},${bottom - arm}V${bottom}H${right - arm}`,
          `M${left + arm},${bottom}H${left}V${bottom - arm}`,
        ].join(''));
        station.caption.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top - 24)}px, 0)`;
        if (isFocus) link = bounds;
      }

      if (isFocus && inspectorOn) {
        const text = step || (index === 2 ? `${status.palletBoxes} / ${status.palletTotal} cases on pallet` : '');
        if (this.inspLive !== state + text) {
          this.inspLive = state + text;
          this.inspState.textContent = state === '—' ? 'Waiting' : state.toLowerCase();
          this.inspStep.textContent = text;
        }
        this.inspector.classList.toggle('is-live', items[index].live);
      }
    });

    // Link: from the locked station's right edge to the panel, with one elbow.
    if (link && panel && link.right < panel.left - 24) {
      const fromY = THREE.MathUtils.clamp((link.top + link.bottom) / 2, link.top, link.bottom);
      const toY = panel.top + 38;
      const elbow = link.right + Math.min(48, (panel.left - link.right) / 2);
      this.link.setAttribute('points', `${link.right},${fromY} ${elbow},${fromY} ${elbow},${toY} ${panel.left},${toY}`);
      this.linkEnd.setAttribute('cx', String(link.right));
      this.linkEnd.setAttribute('cy', String(fromY));
      this.link.classList.remove('is-off');
      this.linkEnd.classList.remove('is-off');
    } else {
      this.link.classList.add('is-off');
      this.linkEnd.classList.add('is-off');
    }

    this.backButton.classList.toggle('is-off', overview);
  }
}
