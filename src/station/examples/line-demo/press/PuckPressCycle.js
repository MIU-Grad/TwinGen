import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct, pocketPoint, setStage, TRAY } from '../product/index.js';
import { PRESS_STATES } from './PuckPressDefinition.js';

/**
 * The press's process, written around its ports (kit Ports.js): `plan()` first hands on a
 * finished tray (or holds while the next place is full), then takes the next tray (or waits while
 * none is there), and queues its work. Alone, the ports make a new tray at the stage this press
 * takes and remove the finished one; in a line, the line connects them to its belts.
 */
export class PuckPressCycle {
  constructor({ parts, onUpdate, definition }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.finished = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: definition.takes, serial }) });
    this.sequencer = new StepSequencer({
      plan: () => this.plan(),
      onStepStart: (step) => {
        this.status.state = step.state;
        this.status.step = step.label;
        Object.assign(this.status, step.status);
      },
    });
    this.reset();
  }

  queue(state, label, duration, status = {}, callbacks = {}) {
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  start() {
    this.running = true;
    this.emit();
  }

  reset() {
    this.running = false;
    this.sequencer.clear();
    // Trays still in the station go; a tray already handed on belongs to the line.
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    this.ports.reset?.();
    this.parts.ram.position.y = this.definition.ram.up;
    this.parts.puck.visible = true;
    this.status = {
      state: PRESS_STATES.IDLE,
      step: 'Ready',
      unit: '—',
      belt: 'STOPPED',
      ram: 'UP',
      completed: 0,
      speed: this.speed,
    };
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    if (this.running) this.sequencer.advance(delta * this.speed);
    const waiting = this.status.state === PRESS_STATES.WAITING || this.status.state === PRESS_STATES.HOLDING;
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  plan() {
    if (this.finished) {
      this.planHandOn();
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(PRESS_STATES.WAITING, this.ports.input.waiting, this.definition.timing.wait, { belt: 'STOPPED' });
      return;
    }
    this.planTray(product);
  }

  /** Hands the finished tray on, or holds it at the output point while the next place is full. */
  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(PRESS_STATES.HOLDING, 'Holding: the next belt is full', this.definition.timing.wait, { belt: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(PRESS_STATES.OUTFEED, `Tray ${product.serial} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
      },
    });
  }

  planTray(product) {
    const { belt, ports, ram, timing, pocket, gives } = this.definition;
    const { root, conveyor } = this.parts;
    // The tray stops with its pocket under the ram.
    const stopX = ram.x - TRAY.pocketX[pocket];
    const ride = (from, to, state, label) => {
      const distance = to - from;
      const duration = trapezoidDuration(distance, belt.speed, belt.ramp);
      this.queue(state, label, duration, { belt: 'RUNNING', unit: `T-${String(product.serial).padStart(3, '0')}` }, {
        onUpdate: (progress, previous) => {
          const now = trapezoidTravel(progress * duration, distance, belt.speed, belt.ramp);
          const before = trapezoidTravel(previous * duration, distance, belt.speed, belt.ramp);
          product.root.position.x = from + now;
          conveyor.advance(now - before);
        },
      });
    };

    // In: the tray joins the station at its input point, in the station's frame.
    this.queue(PRESS_STATES.INFEED, `Tray ${product.serial} in`, 0, {}, {
      onEnd: () => {
        root.attach(product.root);
        product.root.position.set(...ports.input.at);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
    });
    ride(ports.input.at[0], stopX, PRESS_STATES.INFEED, `Tray ${product.serial} to the press`);

    // The ram comes down with the puck, lets go, and goes back up.
    const down = belt.height + pocketPoint(pocket).y + TRAY.puck.height / 2;
    const moveRam = (from, to, label, duration, status) => this.queue(PRESS_STATES.PRESSING, label, duration, { belt: 'STOPPED', ...status }, {
      onUpdate: (progress) => { this.parts.ram.position.y = from + (to - from) * smoother(progress); },
    });
    moveRam(ram.up, down, 'Ram down', timing.down, { ram: 'DOWN' });
    this.queue(PRESS_STATES.PRESSING, 'Puck in', timing.drop, {}, {
      onEnd: () => {
        this.parts.puck.visible = false;
        setStage(product, gives);
      },
    });
    moveRam(down, ram.up, 'Ram up', timing.up, { ram: 'UP' });
    this.queue(PRESS_STATES.PRESSING, 'Next puck loaded', 0, {}, { onEnd: () => { this.parts.puck.visible = true; } });

    // Out: to the output point, where it waits to be handed on.
    ride(stopX, ports.output.at[0], PRESS_STATES.OUTFEED, `Tray ${product.serial} to the output`);
    this.queue(PRESS_STATES.OUTFEED, `Tray ${product.serial} at the output`, 0, {}, { onEnd: () => { this.finished = product; } });
  }
}
