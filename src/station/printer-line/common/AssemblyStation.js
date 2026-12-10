import * as THREE from 'three';
import { StationEnvironment } from '../../kit/StationEnvironment.js';
import { group } from '../../kit/Geometry.js';
import { createStationBase } from '../../kit/StationBase.js';
import { createControlPanel } from '../../kit/ControlPanel.js';
import { createLiftUnit, createPalletConveyor, createStackLight, createStationSign } from '../../kit/Equipment.js';
import { createPrinterLineMaterials } from './PrinterMaterials.js';
import { createProductFactory } from './PrinterModel.js';
import { PALLET_CONVEYOR, PRINTER_LINE } from './PrinterLineDefinition.js';

const PANEL_REFRESH_SECONDS = 0.1;

/**
 * Common shell of a printer-line station: floor slab with markings and rear guard fence,
 * station sign, twin-strand pallet conveyor with stop / lift-and-locate at the work position
 * and return-line lifts at both ends, HMI pedestal and stack light.
 *
 * Returns the station `parts` object that each station adds its own equipment to.
 */
export function createStationShell({ code, title, color, minZ, maxZ = 1.6, describe, stateColors = {}, panelX = -1.55 }) {
  const materials = createPrinterLineMaterials();
  const root = group(null, `${code} ${title}`);
  const { conveyor: conveyorDef, ports, slabHalfLength } = PRINTER_LINE;

  const base = createStationBase({ materials, bounds: { minX: -slabHalfLength, maxX: slabHalfLength, minZ, maxZ }, walkwayZ: 1.05 });
  root.add(base.root);

  const conveyor = createPalletConveyor({ materials, ...PALLET_CONVEYOR, name: 'MainConveyor', start: conveyorDef.start, end: conveyorDef.end, stopX: ports.work });
  root.add(conveyor.root);

  // Return-line lifts. A line only shows the first station's input and the last station's output.
  const lifts = { input: createLiftUnit(materials, PALLET_CONVEYOR), output: createLiftUnit(materials, PALLET_CONVEYOR) };
  lifts.input.name = 'InputLift';
  lifts.output.name = 'OutputLift';
  lifts.input.position.x = ports.input;
  lifts.output.position.x = ports.output;
  root.add(lifts.input, lifts.output);

  const sign = createStationSign(materials, { code, title, color });
  sign.root.position.set(0, 0, minZ + 0.45);
  root.add(sign.root);

  const controlPanel = createControlPanel({ materials, title: `${code} · ${title.toUpperCase()}`, describe, stateColors });
  controlPanel.root.position.set(panelX, 0, 0.95);
  controlPanel.root.rotation.y = 0.3;
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.position.set(1.95, 0, -0.55);
  root.add(stackLight.root);

  return {
    root,
    materials,
    conveyor,
    lifts,
    controlPanel,
    stackLight,
    createProduct: createProductFactory(materials),
  };
}

/**
 * Scene controller shared by the six stations, with the same interface as the lubricant
 * stations (show / hide / startCycle / resetCycle / setCycleSpeed / update), so the app's
 * built-in scene card and the line drive them alike.
 */
export class AssemblyStation {
  constructor({ scene, renderer, cameraManager, controls, buildParts, createCycle }) {
    this.scene = scene;
    this.cameraManager = cameraManager;
    this.controls = controls;
    this.buildParts = buildParts;
    this.createCycle = createCycle;
    this.parts = null;
    this.cycle = null;
    this.environment = new StationEnvironment({ scene, renderer });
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
    this.parts.root.traverse((object) => {
      if (object.isMesh && object.material?.transparent) object.castShadow = false;
    });
    this.scene.add(this.parts.root);
    this.cycle = this.createCycle(this.parts, (cycle) => this.onCycleUpdate?.(cycle));
    this.cycle.reset();
    this.refreshPanel();
  }

  show() {
    if (!this.parts) this.build();
    this.root.visible = true;
    this.environment.apply();
    this.cameraManager?.frameObject(this.root, this.controls);
    this.refreshPanel();
    this.onCycleUpdate?.(this.cycle);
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

  setCycleSpeed(multiplier) {
    this.cycle?.setSpeed(multiplier);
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
}
