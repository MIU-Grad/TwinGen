import { StationEnvironment } from '../../kit/StationEnvironment.js';
import { buildPickDemo } from './PickDemoEquipment.js';
import { PickDemoCycle } from './PickDemoCycle.js';

const PANEL_REFRESH_SECONDS = 0.1;

/**
 * The station controller: the standard station interface the app drives through cycleStation()
 * (show / hide / startCycle / resetCycle / setCycleSpeed / update / setCycleUpdateHandler).
 * Built on first show, so opening the app doesn't build every station.
 */
export class PickDemoStation {
  constructor({ scene, renderer, cameraManager, controls }) {
    this.scene = scene;
    this.cameraManager = cameraManager;
    this.controls = controls;
    this.environment = new StationEnvironment({ scene, renderer });
    this.parts = null;
    this.cycle = null;
    this.panelTimer = 0;
    this.onCycleUpdate = null;
  }

  get root() {
    return this.parts?.root ?? null;
  }

  build() {
    this.parts = buildPickDemo();
    this.parts.root.visible = false;
    // See-through materials (guards, glass) cast no shadows.
    this.parts.root.traverse((object) => {
      if (object.isMesh && object.material?.transparent) object.castShadow = false;
    });
    this.scene.add(this.parts.root);
    this.cycle = new PickDemoCycle({ parts: this.parts, onUpdate: (status, running) => this.onCycleUpdate?.({ status, running }) });
  }

  show() {
    if (!this.parts) this.build();
    this.root.visible = true;
    this.environment.apply();
    this.cameraManager?.frameObject(this.root, this.controls);
    this.refreshPanel();
    this.cycle.emit();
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

  update(delta) {
    if (!this.root?.visible) return;
    this.cycle.update(delta);
    this.panelTimer += delta;
    if (this.panelTimer >= PANEL_REFRESH_SECONDS) this.refreshPanel();
  }

  refreshPanel() {
    this.panelTimer = 0;
    if (this.cycle) this.parts.controlPanel.update(this.cycle.status);
  }
}
