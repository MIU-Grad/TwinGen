import { group } from './Geometry.js';
import { createBeltMaterial, createKitMaterials } from './Materials.js';
import { trapezoidDuration } from './Motion.js';
import { createLineConveyor } from './LineConveyor.js';
import { layoutLine } from './LineLayout.js';
import { StationEnvironment } from './StationEnvironment.js';
import { words } from './StationManifest.js';
import { simLogFromAddress } from '../../sim/address.js';

export const LINE_STATES = Object.freeze({ IDLE: 'IDLE', RUNNING: 'RUNNING', FINISHED: 'FINISHED' });

const NO_CAMERA = { frameObject() {} };

/** What the layout needs of each station: its footprint and its two ports. */
const layoutOf = (stations) => stations.map(({ footprint, ports }) => ({ footprint, input: ports.input, output: ports.output }));

/**
 * A production line built from its stations (D40): the same station classes that run alone,
 * placed by a layout template, joined by belt conveyors, and connected through their ports
 * (Ports.js). Nothing here is specific to one line; a generated line's manifest only fills in the
 * numbers.
 *
 *   new ProductionLine({
 *     scene, renderer,
 *     name: 'Pizza line',
 *     stations: [{ id, name, Station, ports: { input: { at, edge }, output: { at, edge } }, footprint }],
 *     layout: { template: 'L', gap: 1.2, radius: 0.8, aisle: 1.5, turnAfter },   (LineLayout.js)
 *     product: { create({ stage, serial }) → product, stage },   the first station's stage
 *     runSize: 8,              products released at the first station per run
 *     belt: { width: 0.4, speed: 0.3, pitch: 0.5 },   pitch = belt length one product needs;
 *                              looks: { belt: '#rrggbb', frame: '#rrggbb' } colours them (optional)
 *   })
 *
 * Between two stations a product rides from one's output point to the next's input point. The
 * belt holds a queue: products move at `belt.speed` and stop `pitch` behind the one in front; the
 * first one waits at the end until the next station takes it. A station's output port is ready
 * while the start of the belt is clear, so a full belt holds the station upstream (back-pressure)
 * and the belt's capacity is the buffer between the two (D11). `buffers` gives each belt's
 * length, capacity and empty travel time, for the simulation model.
 *
 * The line has the runtime interface of a scene (show, hide, start, reset, setSpeed, update,
 * status, onUpdate); `lineRuntime()` turns it into a manifest's runtime.
 */
export class ProductionLine {
  constructor({ scene, renderer, name = 'Line', stations, layout = {}, product, runSize = 8, belt = {} }) {
    this.scene = scene;
    this.name = name;
    this.specs = stations;
    this.layoutOptions = layout;
    this.product = product;
    this.runSize = runSize;
    this.belt = { width: 0.4, speed: 0.3, pitch: 0.5, ramp: 0.3, ...belt };
    this.environment = new StationEnvironment({ scene, renderer });
    this.root = null;
    this.speed = 1;
    this.state = LINE_STATES.IDLE;
    this.released = 0;
    this.completed = 0;
    this.time = 0; // seconds of line time since this run started
    this.onUpdate = null;
    // What paces the line: 'Self-timed' (each station's own steps) or a SimPy log being played
    // (src/sim/SimLineDriver.js sets it).
    this.timeline = 'Self-timed';
  }

  get visible() {
    return Boolean(this.root?.visible);
  }

  /** What is wrong with the line's numbers before it is built (empty when it can be built). */
  get problems() {
    const layout = layoutLine(layoutOf(this.specs), this.layoutOptions);
    const heights = this.specs.flatMap((station) => [station.ports.input.at[1], station.ports.output.at[1]]);
    const problems = [...layout.problems];
    if (Math.max(...heights) - Math.min(...heights) > 0.005) problems.push(`the stations' belts are not at one height (${[...new Set(heights)].join(', ')} m)`);
    return problems;
  }

  build() {
    const problems = this.problems;
    if (problems.length) throw new Error(`${this.name} can't be built: ${problems.join('; ')}`);
    this.layout = layoutLine(layoutOf(this.specs), this.layoutOptions);
    this.beltHeight = this.specs[0].ports.output.at[1];
    const root = group(null, this.name.replace(/\s+/g, ''));
    root.visible = false;
    this.scene.add(root);
    this.root = root;
    this.materials = createKitMaterials();

    this.stations = this.specs.map(({ Station }, index) => {
      const station = new Station({ scene: root, renderer: null, cameraManager: NO_CAMERA, controls: null });
      station.build();
      const { position, heading } = this.layout.stations[index];
      station.root.position.set(position[0], 0, position[1]);
      station.root.rotation.y = heading;
      station.root.visible = true;
      return station;
    });

    const beltMaterials = this.beltMaterials();
    this.belts = this.layout.joins.map((join, index) => {
      const conveyor = createLineConveyor({ materials: beltMaterials, path: join.belt, beltHeight: this.beltHeight, width: this.belt.width, name: `Belt ${index + 1}→${index + 2}` });
      root.add(conveyor.root);
      const length = join.travel.length;
      return { index, conveyor, path: join.travel, length, items: [], capacity: Math.max(1, Math.floor(length / this.belt.pitch + 1e-9)) };
    });
    // The line's footprint, for the automatic checks: every station's and every belt's.
    root.userData.stationBounds = this.footprint();

    this.connectPorts();
    this.reset();
  }

  /** The kit's materials, with the colours this line's belts have of their own. */
  beltMaterials() {
    const { belt, frame } = this.belt.looks ?? {};
    const materials = { ...this.materials };
    if (belt) materials.belt = createBeltMaterial(belt);
    if (frame) {
      materials.aluminium = this.materials.aluminium.clone();
      materials.aluminium.color.set(frame);
      // Bare metal takes little colour; a coloured frame is painted.
      Object.assign(materials.aluminium, { metalness: 0.3, roughness: 0.45 });
    }
    return materials;
  }

  connectPorts() {
    const first = this.stations[0];
    first.cycle.ports = {
      input: {
        waiting: 'Run complete: every unit released',
        take: () => {
          if (this.released >= this.runSize) return null;
          this.released += 1;
          return this.product.create({ stage: this.product.stage, serial: this.released });
        },
      },
      output: first.cycle.ports.output,
    };
    this.belts.forEach((belt) => {
      const upstream = this.stations[belt.index];
      const downstream = this.stations[belt.index + 1];
      upstream.cycle.ports = {
        input: upstream.cycle.ports.input,
        output: {
          // Room for one more product: the belt isn't full and its start is clear.
          ready: () => belt.items.length < belt.capacity && belt.items.every((item) => item.s >= this.belt.pitch),
          put: (product) => this.onBelt(belt, product),
        },
      };
      downstream.cycle.ports = {
        input: {
          waiting: `Waiting for ${this.specs[belt.index].name}`,
          take: () => this.offBelt(belt),
        },
        output: downstream.cycle.ports.output,
      };
    });
    const last = this.stations.at(-1);
    last.cycle.ports = {
      input: last.cycle.ports.input,
      output: {
        ready: () => true,
        put: (product) => {
          this.completed += 1;
          product.dispose();
        },
      },
    };
  }

  /** The floor the line covers: the stations' footprints and the belts between them, in the line's frame. */
  footprint() {
    const bounds = { ...this.layout.bounds };
    const reach = this.belt.width / 2 + 0.05;
    this.layout.joins.forEach(({ belt }) => {
      for (let s = 0; s <= belt.length; s += 0.05) {
        const { x, z } = belt.pointAt(s);
        bounds.minX = Math.min(bounds.minX, x - reach);
        bounds.maxX = Math.max(bounds.maxX, x + reach);
        bounds.minZ = Math.min(bounds.minZ, z - reach);
        bounds.maxZ = Math.max(bounds.maxZ, z + reach);
      }
    });
    return bounds;
  }

  /** A product leaves a station: it now rides the belt, in the line's frame. */
  onBelt(belt, product) {
    this.root.attach(product.root);
    const item = { product, s: 0 };
    belt.items.push(item);
    this.placeOnBelt(belt, item);
  }

  /** The next station takes the product waiting at the end of the belt, if there is one. */
  offBelt(belt) {
    const first = belt.items[0];
    if (!first || first.s < belt.length - 1e-6) return null;
    belt.items.shift();
    return first.product;
  }

  placeOnBelt(belt, item) {
    const at = belt.path.pointAt(item.s);
    item.product.root.position.set(at.x, this.beltHeight, at.z);
    item.product.root.rotation.set(0, at.heading, 0);
  }

  advanceBelt(belt, time) {
    let moved = 0;
    let limit = belt.length;
    belt.items.forEach((item) => {
      const next = Math.min(item.s + this.belt.speed * time, limit);
      if (next > item.s) moved = Math.max(moved, next - item.s);
      item.s = Math.max(item.s, next);
      this.placeOnBelt(belt, item);
      limit = item.s - this.belt.pitch;
    });
    if (moved > 0) belt.conveyor.advance(moved);
  }

  async show() {
    if (!this.root) this.build();
    this.root.visible = true;
    this.environment.apply();
    this.reset();
  }

  hide() {
    if (!this.root) return;
    this.reset();
    this.root.visible = false;
    this.environment.restore();
  }

  start() {
    if (this.state === LINE_STATES.FINISHED) this.reset();
    this.state = LINE_STATES.RUNNING;
    this.stations.forEach((station) => station.startCycle());
    this.emit();
  }

  reset() {
    this.belts.forEach((belt) => {
      belt.items.forEach((item) => item.product.dispose());
      belt.items = [];
    });
    this.stations.forEach((station) => station.resetCycle());
    this.released = 0;
    this.completed = 0;
    this.time = 0;
    this.state = LINE_STATES.IDLE;
    this.step = 'Ready';
    this.lastSteps = this.stations.map((station) => station.cycle.status.step);
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.stations?.forEach((station) => station.setCycleSpeed(speed));
  }

  update(delta) {
    if (!this.visible) return;
    this.stations.forEach((station) => station.update(delta));
    // The line's step is the latest step any of its stations started.
    this.stations.forEach((station, index) => {
      const { step } = station.cycle.status;
      if (step !== this.lastSteps[index]) {
        this.lastSteps[index] = step;
        this.step = `${this.specs[index].name}: ${step}`;
      }
    });
    if (this.state === LINE_STATES.RUNNING) {
      this.time += delta * this.speed;
      this.belts.forEach((belt) => this.advanceBelt(belt, delta * this.speed));
      if (this.released >= this.runSize && this.completed + this.rejected >= this.runSize) {
        this.state = LINE_STATES.FINISHED;
        this.stations.forEach((station) => { station.cycle.running = false; });
      }
    }
    this.emit();
  }

  /**
   * Units a station kept back (a reject bin): each station's `rejects` counter, if it has one.
   * `rejected` is read too: builders name it either way, and a reject the line doesn't count
   * stays "in process" for ever, so the run never finishes (the first real line, D44).
   */
  get rejected() {
    return this.stations?.reduce((sum, station) => {
      const { rejects, rejected } = station.cycle.status;
      return sum + (Number(rejects ?? rejected) || 0);
    }, 0) ?? 0;
  }

  get running() {
    return this.state === LINE_STATES.RUNNING;
  }

  /** Each belt between two stations, as the simulation model needs it (D11): metres, units, seconds. */
  get buffers() {
    return (this.belts ?? []).map((belt) => ({
      from: this.specs[belt.index].id,
      to: this.specs[belt.index + 1].id,
      length: Number(belt.length.toFixed(3)),
      capacity: belt.capacity,
      travelSeconds: Number(trapezoidDuration(belt.length, this.belt.speed, this.belt.ramp).toFixed(2)),
    }));
  }

  get status() {
    const rejected = this.rejected;
    return {
      state: this.state,
      step: this.step ?? 'Ready',
      timeline: this.timeline,
      speed: this.speed,
      released: this.released,
      runSize: this.runSize,
      completed: this.completed,
      rejected,
      inProcess: this.released - this.completed - rejected,
      belts: (this.belts ?? []).map((belt) => `${belt.items.length}/${belt.capacity}`).join(' · ') || '—',
      // One read-out per station: station1, station2… (status values stay plain strings and numbers).
      ...Object.fromEntries((this.stations ?? []).map((station, index) => [`station${index + 1}`, `${words(station.cycle.status.state)} · ${station.cycle.status.step}`])),
    };
  }

  emit() {
    this.onUpdate?.({ status: this.status, running: this.running });
  }
}

/** The status read-out of a line, for its manifest's `fields`: the line's counts, then one row per station. */
export function lineFields(stationNames) {
  return [
    ['Line State', (s) => words(s.state)],
    ['Latest Step', (s) => s.step],
    ['Units Released', (s) => `${s.released} / ${s.runSize}`],
    ...stationNames.map((name, index) => [name, (s) => s[`station${index + 1}`]]),
    ['Belts (units / room)', (s) => s.belts],
    ['In Process', (s) => s.inProcess],
    ['Completed / Rejected', (s) => `${s.completed} / ${s.rejected}`],
    ['Timeline', (s) => s.timeline],
  ];
}

/** The runtime a manifest's create() returns for a ProductionLine (StationManifest.js). */
export function lineRuntime(line, { cameraManager = null, controls = null } = {}) {
  return {
    get root() { return line.root; },
    // The ProductionLine itself, for the simulation's log player and recorder (src/sim/).
    get line() { return line; },
    // The automatic checks allow a line the triangle budget of a station for each of its stations.
    stationCount: line.specs.length,
    // Each station's object in the scene, in line order (the part editor finds a part's station by it).
    get stationRoots() { return (line.stations ?? []).map((station) => station.root); },
    // Where its run is, so another version of the line can be shown at the same moment.
    get time() { return line.time; },
    async show() {
      await line.show();
      cameraManager?.frameObject(line.root, controls);
      // ?simlog=<url> in the page address: the line plays that SimPy run (sim/README.md).
      await simLogFromAddress(line);
    },
    hide: () => line.hide(),
    start: () => line.start(),
    reset: () => line.reset(),
    setSpeed: (speed) => line.setSpeed(speed),
    update: (delta) => line.update(delta),
    listen: (report) => { line.onUpdate = ({ status, running }) => report(status, running); },
  };
}
