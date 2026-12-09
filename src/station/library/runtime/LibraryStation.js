import * as THREE from 'three';
import { cycleStation } from '../../kit/StationManifest.js';
import { StationEnvironment } from '../../kit/StationEnvironment.js';
import { registry as catalog } from '../components/index.js';
import '../products/index.js';
import '../ops/index.js';
import { StationCycle } from '../station/StationCycle.js';
import { IndexingCycle } from '../station/IndexingCycle.js';
import { createMaterials, disposeMaterials } from '../core/materials.js';
import { preloadComponentAssets } from '../core/assets.js';

/*
 * TwinGen's standard station interface for compiled library stations and lines (design notes D28),
 * so they run in the app like the hand-written stations: through cycleStation(), the test address
 * and npm run verify. A generated manifest calls one of:
 *
 *   await libraryStation(module, context)   module = generated/<line>/<station>/station.js
 *   await libraryLine(module, context)      module = generated/<line>/line.js
 *
 * Both load the model files the equipment needs (the ABB robot) first, then build on first show.
 * A station is played stand-alone: units are fed at its input and taken at its output. Its status
 * is the StationCycle one (state, step, unit, completed, …); a line reports its own plus `step`
 * (the busiest station's step), `completed` (units that left the line) and `byStation`.
 */

const PANEL_SECONDS = 0.1;

/** The component types a compiled build() creates (its buildComponent calls). */
export function typesOf(build) {
  return [...String(build).matchAll(/buildComponent\(\s*'([A-Za-z0-9]+)'/g)].map((m) => m[1]);
}

class LibraryRuntime {
  constructor({ scene, renderer, cameraManager, controls }) {
    this.scene = scene;
    this.cameraManager = cameraManager;
    this.controls = controls;
    this.environment = new StationEnvironment({ scene, renderer });
    this.group = null;
    this.materials = null;
    this.onCycleUpdate = null;
    this.timer = 0;
  }

  get root() {
    if (!this.group) this.build();
    return this.group;
  }

  show() {
    const group = this.root;
    group.visible = true;
    this.environment.apply();
    this.cameraManager?.frameObject(group, this.controls);
    this.emit();
  }

  hide() {
    if (!this.group) return;
    this.resetCycle();
    this.group.visible = false;
    this.environment.restore();
  }

  setCycleUpdateHandler(handler) {
    this.onCycleUpdate = handler;
  }

  /** Adds the built group to the scene (hidden until show). */
  place(group) {
    // See-through materials (guards, glass) cast no shadows, as in the hand-written stations.
    group.traverse((object) => {
      if (object.isMesh && object.material?.transparent) object.castShadow = false;
    });
    group.visible = false;
    this.group = group;
    this.scene?.add(group);
  }

  emit() {
    this.timer = 0;
    this.onCycleUpdate?.({ status: this.status(), running: this.running() });
  }

  update(delta) {
    if (!this.group?.visible) return;
    this.advance(delta);
    this.timer += delta;
    if (this.timer >= PANEL_SECONDS) this.emit();
  }

  startCycle() {
    this.root;
    this.play().start();
    this.emit();
  }

  resetCycle() {
    this.play()?.reset();
    this.emit();
  }

  setCycleSpeed(speed) {
    this.play()?.setSpeed(speed);
  }

  advance(delta) {
    this.play().update(delta);
  }

  dispose() {
    this.play()?.dispose?.();
    this.group?.removeFromParent();
    if (this.materials) disposeMaterials(this.materials);
  }
}

/** One compiled library station, played stand-alone. */
export class LibraryStation extends LibraryRuntime {
  constructor({ module, ...context }) {
    super(context);
    this.module = module;
    this.cycle = null;
  }

  play() {
    return this.cycle;
  }

  build() {
    const { station, build, product = null, conventions } = this.module;
    this.materials = createMaterials();
    const ctx = { materials: this.materials, beltHeight: conventions?.beltHeight };
    const { root, equipment } = build({ registry: catalog, ctx });
    const group = new THREE.Group();
    group.name = `Library station ${station.id}`;
    group.add(root);
    this.place(group);
    const Cycle = station.indexing ? IndexingCycle : StationCycle; // batches at positions, or one unit
    this.cycle = new Cycle({ registry: catalog, station, equipment, root, product, ctx, conventions });
  }

  status() {
    return this.cycle ? { ...this.cycle.status } : { state: 'IDLE', step: 'Ready' };
  }

  running() {
    return Boolean(this.cycle?.running);
  }
}

/** A compiled library line: every station laid out and chained, units released at the first. */
export class LibraryLine extends LibraryRuntime {
  constructor({ module, ...context }) {
    super(context);
    this.module = module;
    this.line = null;
  }

  play() {
    return this.line;
  }

  build() {
    this.materials = createMaterials();
    this.line = this.module.createLine({ materials: this.materials });
    const group = new THREE.Group();
    group.name = `Library line ${this.module.id}`;
    group.userData.stationCount = this.module.stations.length; // one station budget each (src/verify/StationChecks.js)
    group.add(this.line.root);
    this.place(group);
  }

  status() {
    if (!this.line) return { state: 'IDLE', step: 'Ready', completed: 0, released: 0, runSize: this.module.runSize };
    const { stations, ...s } = this.line.status;
    const busy = Object.entries(stations).find(([, text]) => !/^(IDLE|WAITING)/i.test(String(text)));
    return { ...s, runSize: this.module.runSize, byStation: stations, step: busy ? `${busy[0]}: ${busy[1]}` : 'Waiting', completed: s.exited };
  }

  running() {
    return this.line?.state === 'RUNNING';
  }
}

/** Runtime for a generated station manifest. */
export async function libraryStation(module, context) {
  await preloadComponentAssets(catalog, typesOf(module.build), module.product ? [module.product] : []);
  return cycleStation(new LibraryStation({ module, ...context }));
}

/** Runtime for a generated line manifest. */
export async function libraryLine(module, context) {
  const types = module.stations.flatMap((s) => typesOf(s.build));
  await preloadComponentAssets(catalog, types, module.product ? [module.product] : []);
  return cycleStation(new LibraryLine({ module, ...context }));
}
