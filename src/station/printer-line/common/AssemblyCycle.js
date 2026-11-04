import { StepSequencer } from '../../common/StepSequencer.js';
import { smoother } from '../../station-1/OilGeometry.js';
import { CYCLE_STATES, PRINTER_LINE, serialLabel } from './PrinterLineDefinition.js';
import { lerpTool } from './Robots.js';

const HOLD_SECONDS = 0.25;

/** Accelerate, cruise, decelerate over an exact distance (same profile as the lubricant line). */
export function trapezoidDuration(distance, speed = PRINTER_LINE.conveyor.speed, ramp = PRINTER_LINE.conveyor.ramp) {
  return Math.abs(distance) / speed + ramp;
}

export function trapezoidTravel(t, distance, speed = PRINTER_LINE.conveyor.speed, ramp = PRINTER_LINE.conveyor.ramp) {
  const sign = Math.sign(distance);
  const d = Math.abs(distance);
  const total = d / speed + ramp;
  const a = speed / ramp;
  let s;
  if (t <= ramp) s = 0.5 * a * t * t;
  else if (t >= total - ramp) s = d - 0.5 * a * Math.max(total - t, 0) ** 2;
  else s = 0.5 * speed * ramp + speed * (t - ramp);
  return sign * Math.min(s, d);
}

/**
 * Process controller shared by the six printer-line stations: a timed step queue
 * (`StepSequencer`, as in the lubricant stations) plus the station's two **ports**.
 *
 *   ports.input.take()     → a product to work on, or null (then the station waits)
 *   ports.output.ready()   → may the finished product leave now? (false = back-pressure)
 *   ports.output.put(p)    ← the product as it reaches the output port
 *
 * Stand-alone, a station feeds itself (a new unit at the stage the station expects rises from
 * the return-line lift) and retires its output down the lift. A line replaces the ports to chain
 * stations; nothing else in the station changes.
 *
 * Each machine cycle: intake (input port → work position, locate) → `planWork()` (the station's
 * own process, written by each station) → output (work position → output port → put).
 */
export class AssemblyCycle {
  constructor({ parts, code, workState, inputStage, onUpdate }) {
    this.parts = parts;
    this.code = code;
    this.workState = workState;
    this.inputStage = inputStage;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.owned = new Set();
    this.sequencer = new StepSequencer({
      plan: () => this.plan(),
      onStepStart: (step) => {
        this.status.state = step.state;
        this.status.step = step.label;
        Object.assign(this.status, step.status);
      },
    });
    this.ports = {
      input: { take: () => this.createIncoming(), waiting: 'Waiting for carrier' },
      output: { ready: () => true, put: (product) => this.retire(product) },
    };
    // The station calls reset() once the subclass is fully constructed.
  }

  // ---- Lifecycle ---------------------------------------------------------------------------

  start() {
    if (this.running) return;
    this.running = true;
    if (this.status.state === CYCLE_STATES.IDLE) this.status.step = 'Starting';
    this.emit();
  }

  reset() {
    this.running = false;
    this.sequencer.clear();
    this.owned.forEach((product) => product.dispose());
    this.owned.clear();
    this.product = null;
    this.worked = false;
    this.serialCounter = 0;
    this.alarm = false;
    this.parts.conveyor.stop?.set(0);
    this.parts.conveyor.locator?.set(0);
    this.resetEquipment();
    this.status = {
      state: CYCLE_STATES.IDLE,
      step: 'Ready',
      conveyor: 'STOPPED',
      unit: '—',
      completed: 0,
      cycles: 0,
      speed: this.speed,
      ...this.initialStatus(),
    };
    this.updateStackLight();
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    if (this.running) this.sequencer.advance(delta * this.speed);
    this.updateStackLight();
    this.emit();
  }

  emit() {
    this.onUpdate?.(this);
  }

  updateStackLight() {
    const { state } = this.status ?? {};
    let mode = 'run';
    if (!this.running) mode = 'off';
    else if (this.alarm) mode = 'alarm';
    else if (state === CYCLE_STATES.WAITING || state === CYCLE_STATES.HOLDING) mode = 'wait';
    this.parts.stackLight?.set(mode);
  }

  // ---- Planning ----------------------------------------------------------------------------

  plan() {
    if (!this.product) {
      const product = this.ports.input.take();
      if (!product) {
        this.hold(CYCLE_STATES.WAITING, this.ports.input.waiting);
        return;
      }
      this.adopt(product);
      this.product = product;
      this.worked = false;
      this.status.unit = product.label;
      this.planIntake(product);
      return;
    }
    if (!this.worked) {
      const product = this.product;
      this.planWork(product);
      this.queue(this.workState, 'Process complete', 0, {}, {
        onEnd: () => {
          this.worked = true;
          this.status.cycles += 1;
        },
      });
      return;
    }
    if (!this.ports.output.ready()) {
      this.hold(CYCLE_STATES.HOLDING, 'Holding · downstream busy');
      return;
    }
    this.planOutput(this.product);
  }

  queue(state, label, duration, status = {}, callbacks = {}) {
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  hold(state, label) {
    this.queue(state, label, HOLD_SECONDS, { conveyor: 'STOPPED' });
  }

  planIntake(product) {
    const { ports, beltHeight, lift } = PRINTER_LINE;
    this.beforeIntake(product);
    if (product.root.userData.fromLift) {
      product.root.userData.fromLift = false;
      this.queue(CYCLE_STATES.INFEED, 'Carrier rising from return line', lift.duration, { conveyor: 'LIFT' }, {
        onUpdate: (progress) => { product.root.position.y = beltHeight - lift.drop * (1 - smoother(progress)); },
      });
    }
    this.queue(CYCLE_STATES.INFEED, 'Stop raised · carrier indexing', 0.3, { conveyor: 'STARTING' }, {
      onUpdate: (progress) => this.parts.conveyor.stop?.set(smoother(progress)),
    });
    this.queueTravel(product, product.root.position.x, ports.work, CYCLE_STATES.INFEED, 'Carrier transport to work position');
    this.queue(CYCLE_STATES.INFEED, 'Lift & locate carrier', 0.4, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => this.setLocated(product, smoother(progress)),
    });
    this.afterIntake(product);
  }

  planOutput(product) {
    const { ports } = PRINTER_LINE;
    this.beforeOutput(product);
    this.queue(CYCLE_STATES.OUTPUT, 'Releasing carrier', 0.35, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        this.setLocated(product, 1 - smoother(progress));
        this.parts.conveyor.stop?.set(1 - smoother(progress));
      },
    });
    this.queueTravel(product, ports.work, ports.output, CYCLE_STATES.OUTPUT, 'Transport to output port', {
      onEnd: () => {
        this.product = null;
        this.worked = false;
        this.status.completed += 1;
        this.status.unit = '—';
        this.release(product);
        this.ports.output.put(product);
      },
    });
    this.afterOutput(product);
  }

  /** Carrier lifted off the belts onto the locating pins (0–1). */
  setLocated(product, amount) {
    const lift = this.parts.conveyor.locator?.lift ?? 0;
    this.parts.conveyor.locator?.set(amount);
    product.root.position.y = PRINTER_LINE.beltHeight + amount * lift;
  }

  /** Conveyor move of a carrier between two X positions, belts scrolling with it. */
  queueTravel(product, fromX, toX, state, label, callbacks = {}) {
    const distance = toX - fromX;
    const duration = trapezoidDuration(distance);
    this.queue(state, label, duration, { conveyor: 'RUNNING' }, {
      ...callbacks,
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, distance);
        const before = trapezoidTravel(previous * duration, distance);
        product.root.position.x = fromX + now;
        this.parts.conveyor.advance(now - before);
      },
    });
  }

  /** Queues a tool move of a robot (SCARA or gantry) with the quintic ease. */
  queueToolMove(robot, to, state, label, duration, status = {}, onUpdate = null) {
    let from = null;
    this.queue(state, label, duration, status, {
      onStart: () => { from = { ...robot.state }; },
      onUpdate: (progress) => {
        const pose = lerpTool(from, { ...from, ...to }, smoother(progress));
        robot.setTool(pose);
        onUpdate?.(progress, pose);
      },
    });
  }

  // ---- Ports (stand-alone defaults) ------------------------------------------------------------

  nextSerial() {
    this.serialCounter += 1;
    return this.serialCounter;
  }

  /** A new unit at the stage this station expects, waiting on the input lift below the belt. */
  createIncoming() {
    const product = this.parts.createProduct({ serial: this.nextSerial(), stage: this.inputStage });
    product.root.position.set(PRINTER_LINE.ports.input, PRINTER_LINE.beltHeight - PRINTER_LINE.lift.drop, 0);
    product.root.userData.fromLift = true;
    this.parts.root.add(product.root);
    return product;
  }

  /** Stand-alone output: the carrier is lowered to the return line and leaves the cell. */
  retire(product) {
    this.adopt(product);
    const startY = product.root.position.y;
    this.queue(CYCLE_STATES.OUTPUT, 'Carrier lowering to return line', PRINTER_LINE.lift.duration, { conveyor: 'LIFT' }, {
      onUpdate: (progress) => { product.root.position.y = startY - PRINTER_LINE.lift.drop * smoother(progress); },
      onEnd: () => this.discard(product),
    });
  }

  adopt(product) {
    this.owned.add(product);
  }

  /** The station no longer owns this product (a line took it). */
  release(product) {
    this.owned.delete(product);
  }

  discard(product) {
    this.owned.delete(product);
    product.dispose();
  }

  // ---- Station hooks -----------------------------------------------------------------------------

  initialStatus() { return {}; }

  resetEquipment() {}

  beforeIntake() {}

  afterIntake() {}

  beforeOutput() {}

  afterOutput() {}

  /** Queue the station's own process steps for `product` (located at the work position). */
  planWork() {
    throw new Error('planWork() must be implemented by the station cycle');
  }

  // ---- Helpers for stations ------------------------------------------------------------------

  /** Station-space point of a printer-space point (the product never rotates). */
  toStation(product, printerPoint) {
    return printerPoint.clone().add(product.printerOrigin());
  }

  unitLabel(product) {
    return product ? serialLabel(product.serial) : '—';
  }
}
