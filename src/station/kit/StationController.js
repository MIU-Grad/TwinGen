import * as THREE from 'three';
import { StationEnvironment } from './StationEnvironment.js';

const PANEL_REFRESH_SECONDS = 0.1;

/**
 * The standard station controller: the station interface the app drives through cycleStation()
 * (show / hide / startCycle / resetCycle / setCycleSpeed / update / setCycleUpdateHandler).
 * A station gives it two functions and writes nothing else of its own here:
 *
 *   buildParts()              → parts: { root, controlPanel, ...equipment, update?(delta, cycle) }
 *   createCycle(parts, onUpdate) → cycle: { status, running, start(), reset(), update(delta), setSpeed(speed) }
 *
 * The cycle calls onUpdate() whenever its status changes (its arguments are ignored; the
 * controller reads cycle.status and cycle.running). The parts are built on the first show(),
 * so opening the app doesn't build every station.
 */
export class StationController {
  constructor({ scene, renderer, cameraManager, controls, buildParts, createCycle }) {
    this.scene = scene;
    this.cameraManager = cameraManager;
    this.controls = controls;
    this.buildParts = buildParts;
    this.createCycle = createCycle;
    this.environment = new StationEnvironment({ scene, renderer });
    this.parts = null;
    this.cycle = null;
    this.panelTimer = 0;
    this.onCycleUpdate = null;
  }

  get root() {
    return this.parts?.root ?? null;
  }

  get visible() {
    return Boolean(this.root?.visible);
  }

  build() {
    this.parts = this.buildParts();
    this.parts.root.visible = false;
    // See-through materials (guards, glass) cast no shadows.
    this.parts.root.traverse((object) => {
      if (object.isMesh && object.material?.transparent) object.castShadow = false;
    });
    this.scene.add(this.parts.root);
    this.cycle = this.createCycle(this.parts, () => this.report());
    this.cycle.reset();
    this.refreshPanel();
  }

  show() {
    if (!this.parts) this.build();
    this.root.visible = true;
    this.environment.apply();
    this.cameraManager?.frameObject(this.root, this.controls);
    this.refreshPanel();
    this.report();
  }

  hide() {
    if (!this.parts) return;
    this.cycle.reset();
    this.root.visible = false;
    this.environment.restore();
  }

  setCycleUpdateHandler(handler) {
    this.onCycleUpdate = handler;
  }

  startCycle() {
    this.cycle?.start();
  }

  resetCycle() {
    this.cycle?.reset();
    this.refreshPanel();
  }

  setCycleSpeed(speed) {
    this.cycle?.setSpeed(speed);
  }

  getBounds() {
    return this.root ? new THREE.Box3().setFromObject(this.root) : null;
  }

  update(delta) {
    if (!this.visible) return;
    this.cycle.update(delta);
    this.parts.update?.(delta, this.cycle);
    this.panelTimer += delta;
    if (this.panelTimer >= PANEL_REFRESH_SECONDS) this.refreshPanel();
  }

  refreshPanel() {
    this.panelTimer = 0;
    if (this.cycle?.status) this.parts?.controlPanel.update(this.cycle.status);
  }

  /** Tells the app the cycle's latest status (the cycle may call this before it is stored). */
  report() {
    if (this.cycle) this.onCycleUpdate?.({ status: this.cycle.status, running: this.cycle.running });
  }
}
