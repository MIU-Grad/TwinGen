import * as THREE from 'three';
import { getAssetConfig } from '../assets/AssetRegistry.js';
import { OilFillingStation } from './station-1/OilFillingStation.js';
import { CasePackingStation } from './station-2/CasePackingStation.js';
import { StationScene } from './station-3/StationScene.js';
import { LubricantFactory } from './factory/LubricantFactory.js';
import { FactoryOverlay } from './factory/FactoryOverlay.js';
import { PrinterAssemblyLine } from './printer-line/line/PrinterAssemblyLine.js';
import { PRINTER_LINE_OVERLAY } from './printer-line/line/PrinterLineOverlay.js';
import { KittingStation } from './printer-line/st1-kitting/KittingStation.js';
import { FrameAssemblyStation } from './printer-line/st2-frame/FrameAssemblyStation.js';
import { WiringStation } from './printer-line/st3-wiring/WiringStation.js';
import { CalibrationStation } from './printer-line/st4-calibration/CalibrationStation.js';
import { InspectionStation } from './printer-line/st5-inspection/InspectionStation.js';
import { PackagingStation } from './printer-line/st6-packaging/PackagingStation.js';
import { LoadingScreen } from './LoadingScreen.js';

// Built-in scenes: production lines built in code (this folder). Unlike scenes made in the
// editor they can't be changed, only run: Start, Reset, Speed and a live status read-out, all in
// one sidebar card that each scene fills from its `fields`.
//
// One is shown at a time. Station 3 and the factory get their own copy of the ABB robot with its
// built-in rig, so Machine mode's model is never borrowed and joint edits there can't break them.

const ROBOT_ID = 'abb_irb6760';
// The status read-out changes every frame; people can't read faster than this anyway.
const STATUS_REFRESH_SECONDS = 0.1;

const xyz = (vector) => vector.toArray().slice(0, 3).map((value) => value.toFixed(2)).join(', ');
const metres = (value) => (Number.isFinite(value) ? `${value.toFixed(3)} m` : '—');
const words = (value) => String(value).replace(/_/g, ' ');

// Factory overview: from the front corner of the line, looking down at a shallow angle. The
// generic framing fits a sphere round the 40 m line, which puts the camera up in the hall's roof
// trusses; fitting the line's own box from a low angle keeps it below the trusses and lamps.
const FACTORY_VIEW = { azimuth: 50, elevation: 13, margin: 0.94 };

function frameFactoryOverview(root, camera, controls) {
  const box = new THREE.Box3().setFromObject(root);
  const target = box.getCenter(new THREE.Vector3());
  const azimuth = THREE.MathUtils.degToRad(FACTORY_VIEW.azimuth);
  const elevation = THREE.MathUtils.degToRad(FACTORY_VIEW.elevation);
  const back = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
  const right = new THREE.Vector3().crossVectors(back.clone().negate(), new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, back.clone().negate());
  const tanVertical = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * FACTORY_VIEW.margin;
  const tanHorizontal = tanVertical * camera.aspect;
  // The nearest distance at which every corner of the line's box is inside the view.
  let distance = 0;
  const corner = new THREE.Vector3();
  for (let i = 0; i < 8; i += 1) {
    corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(target);
    const depth = corner.dot(back);
    distance = Math.max(distance, depth + Math.abs(corner.dot(right)) / tanHorizontal, depth + Math.abs(corner.dot(up)) / tanVertical);
  }
  camera.position.copy(target).addScaledVector(back, distance);
  controls.target.copy(target);
  controls.update();
}

// Station 1 and Station 2 share one interface: show/hide/startCycle/resetCycle/setCycleSpeed.
function cycleStation(station) {
  return {
    get root() { return station.root; },
    show: () => station.show(),
    hide: () => station.hide(),
    start: () => station.startCycle(),
    reset: () => station.resetCycle(),
    setSpeed: (speed) => station.setCycleSpeed(speed),
    update: (delta) => station.update(delta),
    // Station 1/2 report { status, running }.
    listen: (report) => station.setCycleUpdateHandler(({ status, running }) => report(status, running)),
  };
}

// Fields every printer-line station shows first and last; each adds its own in between.
const printerStationFields = (own) => [
  ['Process State', (s) => words(s.state)],
  ['Current Step', (s) => s.step],
  ['Unit', (s) => s.unit],
  ['Conveyor', (s) => s.conveyor],
  ...own,
  ['Units Completed', (s) => s.completed],
  ['Machine Cycles', (s) => s.cycles],
];

const printerStation = ({ id, name, type, description, Station, fields }) => ({
  id,
  name,
  type,
  description,
  create: ({ scene, renderer, cameraManager, controls }) => cycleStation(new Station({ scene, renderer, cameraManager, controls })),
  fields: printerStationFields(fields),
});

const PRINTER_SCENES = [
  {
    id: 'printer-line',
    name: '3D Printer Line · Full line',
    type: 'ST1 → ST6: kitting to dispatch as one production line',
    description: 'Component kitting → frame assembly → electronics wiring → calibration & testing → quality inspection → packaging & dispatch. A run of 8 printers; click a station to inspect it.',
    create: ({ scene, renderer, cameraManager, controls, container }) => {
      const line = new PrinterAssemblyLine({ scene, renderer });
      const overlay = new FactoryOverlay({ container, camera: cameraManager.camera, controls, domElement: renderer.domElement, factory: line, config: PRINTER_LINE_OVERLAY });
      return {
        get root() { return line.root; },
        async show() {
          await line.show();
          cameraManager.frameObject(line.root, controls);
          frameFactoryOverview(line.root, cameraManager.camera, controls);
          overlay.activate();
        },
        hide() {
          overlay.deactivate();
          line.hide();
        },
        start: () => line.start(),
        reset: () => line.reset(),
        setSpeed: (speed) => line.setSpeed(speed),
        update(delta) {
          line.update(delta);
          overlay.update(delta);
        },
        listen: (report) => { line.onUpdate = (current) => report(current.status, current.running); },
      };
    },
    fields: [
      ['Line State', (s) => words(s.state)],
      ['Units Released', (s) => `${s.released} / ${s.runSize}`],
      ['ST1 Kitting', (s) => s.station1],
      ['ST2 Frame', (s) => s.station2],
      ['ST3 Wiring', (s) => s.station3],
      ['ST4 Testing', (s) => s.station4],
      ['ST5 Inspection', (s) => s.station5],
      ['ST6 Packaging', (s) => s.station6],
      ['In Process', (s) => s.inProcess],
      ['Dispatched / Rejected', (s) => `${s.dispatched} / ${s.rejected}`],
      ['Dispatch Pallet', (s) => s.pallet],
    ],
  },
  printerStation({
    id: 'printer-st1',
    name: 'ST1 · Component Kitting',
    type: 'Supermarket kitting with pick-to-light and a SCARA robot',
    description: 'Parts are presented in labelled totes, a long-part cradle and nests. For each part number the pick light comes on and the SCARA places one part into its foam cut-out in the kit tray; the base frame goes onto the carrier locators.',
    Station: KittingStation,
    fields: [
      ['SCARA Robot', (s) => s.robot],
      ['Gripper', (s) => s.gripper],
      ['Pick Light', (s) => s.pickLight],
      ['Kit Progress', (s) => `${s.picked} / ${s.total}`],
    ],
  }),
  printerStation({
    id: 'printer-st2',
    name: 'ST2 · Frame Assembly',
    type: 'Gantry builds the frame in real order and screws every joint',
    description: 'Real build order: Z and Y motors, bed on its V-wheels, uprights, X-axis slid down the uprights, lead screw threaded into the nut, top bar. A gantry gripper places each part and its automatic screwdriver drives every screw.',
    Station: FrameAssemblyStation,
    fields: [
      ['Gantry', (s) => s.robot],
      ['Gripper', (s) => s.gripper],
      ['Parts Installed', (s) => `${s.installed} / ${s.total}`],
      ['Screws Driven', (s) => `${s.screws} / ${s.screwTotal}`],
      ['Adjustment', (s) => s.fastening],
    ],
  }),
  printerStation({
    id: 'printer-st3',
    name: 'ST3 · Electronics Wiring',
    type: 'Modules fastened, harness plugged and clipped, continuity tested',
    description: 'Mainboard enclosure, PSU, hotend and LCD are placed and screwed down. Each cable: end A out of the harness bag into its device, then laid through the frame clips and plugged into the mainboard. Continuity test through the dock port.',
    Station: WiringStation,
    fields: [
      ['Gantry', (s) => s.robot],
      ['Modules Installed', (s) => `${s.installed} / ${s.modules}`],
      ['Cables Routed', (s) => `${s.cables} / ${s.cableTotal}`],
      ['Continuity', (s) => s.circuit],
    ],
  }),
  printerStation({
    id: 'printer-st4',
    name: 'ST4 · Calibration & Testing',
    type: 'End-of-line functional test in an enclosure',
    description: 'Docked to power and data: self test and fan check, homing X/Y/Z, belt-tension and resonance tests, 3 × 3 bed mesh with the probe, heat-up, purge line and a 40 mm calibration cube. Results go to the unit record.',
    Station: CalibrationStation,
    fields: [
      ['Test', (s) => s.test],
      ['Hotend / Bed', (s) => `${Math.round(s.hotend)} / ${Math.round(s.bed)} °C`],
      ['Bed Mesh Points', (s) => `${s.probed} / 9`],
      ['Belts', (s) => s.belts],
      ['Resonance', (s) => s.resonance],
      ['Bed Flatness', (s) => s.flatness],
      ['Test Print', (s) => `${Math.round(s.print * 100)} %`],
      ['Result', (s) => s.result],
    ],
  }),
  printerStation({
    id: 'printer-st5',
    name: 'ST5 · Quality Inspection',
    type: 'Vision scan, QC label and reject diversion',
    description: 'Vision bridge (4 cameras, light bars, laser line) scans in two passes; QC PASS label or REJECT tag; failed units go to the reject lane.',
    Station: InspectionStation,
    fields: [
      ['Vision', (s) => s.scan],
      ['Features', (s) => `${s.checked} / ${s.total}`],
      ['Bed Flatness', (s) => s.flatness],
      ['Verdict', (s) => s.verdict ?? '—'],
      ['Passed / Rejected', (s) => `${s.passed} / ${s.rejected}`],
    ],
  }),
  printerStation({
    id: 'printer-st6',
    name: 'ST6 · Packaging & Dispatch',
    type: 'Boxed, taped, labelled and palletised',
    description: 'Gantry lifts the printer by its top bar into a carton on bottom foam, the dust bag and top foam with the accessory box go in, flaps are folded, taped and labelled, then the carton is stacked 2 × 2 × 2 on the dispatch pallet.',
    Station: PackagingStation,
    fields: [
      ['Gantry', (s) => s.robot],
      ['Carton', (s) => s.carton],
      ['Pallet', (s) => `${s.pallet} / ${s.capacity}`],
      ['Dispatched', (s) => s.dispatched],
      ['Pallets Shipped', (s) => s.pallets],
    ],
  }),
];

export const BUILT_IN_SCENES = [
  {
    id: 'factory',
    name: 'Lubricant Line · Full line',
    type: 'Station 1 → 2 → 3 as one continuous production line',
    description: 'Raw materials → filling → capping → case packing → palletizing → wrapping → finished pallet. Click a station to inspect it.',
    robot: true,
    create: ({ scene, renderer, cameraManager, controls, container }) => {
      const factory = new LubricantFactory({ scene, renderer });
      const overlay = new FactoryOverlay({ container, camera: cameraManager.camera, controls, domElement: renderer.domElement, factory });
      return {
        get root() { return factory.root; },
        async show(robot) {
          await factory.show(robot);
          // frameObject still sets the zoom limits and clip planes; the overview pose is the factory's own.
          cameraManager.frameObject(factory.root, controls);
          frameFactoryOverview(factory.root, cameraManager.camera, controls);
          overlay.activate();
        },
        hide() {
          overlay.deactivate();
          factory.hide();
        },
        start: () => factory.start(),
        reset: () => factory.reset(),
        setSpeed: (speed) => factory.setSpeed(speed),
        update(delta) {
          factory.update(delta);
          overlay.update(delta);
        },
        listen: (report) => { factory.onUpdate = (line) => report(line.status, line.running); },
      };
    },
    fields: [
      ['Line State', (s) => words(s.state)],
      ['Jerry Can Supply', (s) => `${s.canStock} cans`],
      ['Carton Supply', (s) => `${s.caseStock} cartons`],
      ['Station 1', (s) => s.station1],
      ['Transfer 1 → 2', (s) => s.canTransfer],
      ['Station 2', (s) => s.station2],
      ['Transfer 2 → 3', (s) => s.caseTransfer],
      ['Station 3', (s) => s.station3],
      ['Cans Filled / Capped', (s) => `${s.cansFilled} / ${s.cansCapped}`],
      ['Cases Packed', (s) => s.casesPacked],
      ['Cases on Pallet', (s) => `${s.palletBoxes} / ${s.palletTotal}`],
    ],
  },
  {
    id: 'oil-station',
    name: 'S1 · Oil Filling & Capping',
    type: 'Procedural lubricant filling and capping line',
    description: 'Procedural lubricant line: conveyor, 4-head filler, oil tank and servo capper.',
    create: ({ scene, renderer, cameraManager, controls }) => cycleStation(new OilFillingStation({ scene, renderer, cameraManager, controls })),
    fields: [
      ['Process State', (s) => s.state],
      ['Current Step', (s) => s.step],
      ['Conveyor', (s) => s.mainConveyor],
      ['Outfeed', (s) => s.outfeedConveyor],
      ['Filling Head', (s) => s.fillingHead],
      ['Valves', (s) => s.valves],
      ['Capping Head', (s) => s.cappingHead],
      ['Fill Level', (s) => `${Math.round(s.fillLevel * 100)} %`],
      ['Filled / Capped', (s) => `${s.filledCount} / ${s.cappedCount}`],
      ['Output', (s) => s.outputCount],
      ['Machine Cycles', (s) => s.cycles],
    ],
  },
  {
    id: 'packing-station',
    name: 'S2 · Jerry Can Case Packing',
    type: 'Gantry robot packs 4 jerry cans per case',
    description: 'Two-lane can infeed, gantry pick-and-place with 2×2 handle grippers, carton line and case taper.',
    create: ({ scene, renderer, cameraManager, controls }) => cycleStation(new CasePackingStation({ scene, renderer, cameraManager, controls })),
    fields: [
      ['Process State', (s) => words(s.state)],
      ['Current Step', (s) => s.step],
      ['Input Conveyor', (s) => s.inputConveyor],
      ['Case Conveyor', (s) => s.boxConveyor],
      ['Robot', (s) => s.robot],
      ['Gripper', (s) => s.gripper],
      ['Cans in Case', (s) => `${s.cansInBox} / 4`],
      ['Cases Completed', (s) => s.boxesCompleted],
      ['Machine Cycles', (s) => s.cycles],
    ],
  },
  {
    id: 'station-3',
    name: 'S3 · Palletizing & Wrapping',
    type: 'Robot cell: conveyor, ABB robot and wrapping machine',
    description: 'ABB robot, procedural conveyor, pallet and stretch wrapper in a metre-based layout.',
    robot: true,
    debug: true,
    create: ({ scene, cameraManager, controls, floor }) => {
      const station = new StationScene({ scene, cameraManager, controls, floor });
      return {
        get root() { return station.root; },
        show: (robot) => station.show(robot),
        hide: () => {
          station.setDebug(false);
          station.hide();
        },
        start: () => station.startCycle(),
        reset: () => station.resetCycle(),
        setSpeed: (speed) => station.setCycleSpeed(speed),
        update: (delta) => station.update(delta),
        setDebug: (enabled) => station.setDebug(enabled),
        // Station 3 reports its cycle; it is busy unless idle or finished.
        listen: (report) => station.setCycleUpdateHandler((cycle) => report(cycle, cycle.state !== 'IDLE' && cycle.state !== 'COMPLETE')),
      };
    },
    fields: [
      ['Current Station State', (c) => c.state],
      ['Conveyor', (c) => c.conveyorState],
      ['Robot State', (c) => c.robotState],
      ['Gripper State', (c) => c.gripperState],
      ['Box State', (c) => c.boxState],
      ['Current Box', (c) => {
        const { columns, rows, layers } = c.layout.stack;
        const total = columns * rows * layers;
        return `${Math.min(c.boxNumber + 1, total)}/${total}`;
      }],
      ['TCP Position', (c) => xyz(c.getSuctionWorld())],
      ['Box Position', (c) => (c.box ? xyz(c.getBoxCenter()) : '—')],
      ['TCP → Box Distance', (c) => metres(c.distance)],
      ['Stack Target', (c) => (c.stackTarget ? xyz(c.stackTarget) : '—')],
      ['Position Error', (c) => metres(c.positionError)],
      ['Bottom Height', (c) => (c.bottomHeight ? metres(c.bottomHeight) : '—')],
      ['Box Rotation', (c) => xyz(c.rotation)],
    ],
  },
  ...PRINTER_SCENES,
];

export const getBuiltInScene = (id) => BUILT_IN_SCENES.find((entry) => entry.id === id) || null;

/**
 * Production lines and their stations, for the scene menu: each line is listed as one section,
 * its full-line scene first, then its stations. `tag` is the short code shown in the menu,
 * `short` the station's name inside its line's section.
 */
export const PRODUCTION_LINES = [
  {
    id: 'lubricant',
    name: 'Lubricant Line',
    full: 'factory',
    stations: [
      { id: 'oil-station', tag: 'S1', short: 'Oil Filling & Capping' },
      { id: 'packing-station', tag: 'S2', short: 'Jerry Can Case Packing' },
      { id: 'station-3', tag: 'S3', short: 'Palletizing & Wrapping' },
    ],
  },
  {
    id: 'printer',
    name: '3D Printer Assembly Line',
    full: 'printer-line',
    stations: [
      { id: 'printer-st1', tag: 'ST1', short: 'Component Kitting' },
      { id: 'printer-st2', tag: 'ST2', short: 'Frame Assembly' },
      { id: 'printer-st3', tag: 'ST3', short: 'Electronics Wiring' },
      { id: 'printer-st4', tag: 'ST4', short: 'Calibration & Testing' },
      { id: 'printer-st5', tag: 'ST5', short: 'Quality Inspection' },
      { id: 'printer-st6', tag: 'ST6', short: 'Packaging & Dispatch' },
    ],
  },
];

/** Where a built-in scene sits: { line, kind: 'line' | 'station', station? }. */
export function builtInPlace(id) {
  for (const line of PRODUCTION_LINES) {
    if (line.full === id) return { line, kind: 'line' };
    const station = line.stations.find((candidate) => candidate.id === id);
    if (station) return { line, kind: 'station', station };
  }
  return null;
}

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

  runtimeFor(entry) {
    if (!this.runtimes.has(entry.id)) {
      const runtime = entry.create(this.context);
      // Kept per scene: the first report comes while the scene is still opening.
      runtime.listen((status, running) => { runtime.latest = { status, running }; });
      this.runtimes.set(entry.id, runtime);
    }
    return this.runtimes.get(entry.id);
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
    const runtime = this.runtimeFor(entry);
    this.renderCard(entry);
    try {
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
    this.active.runtime.update(deltaTime);
    this.refreshTimer += deltaTime;
    if (this.refreshTimer >= STATUS_REFRESH_SECONDS) {
      this.refreshTimer = 0;
      this.renderStatus();
    }
  }
}
