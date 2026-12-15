import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct, setHoles, setStage } from '../product/index.js';
import { DRILL_STATION as D, STATES } from './DrillAxleHolesDefinition.js';

const lerp = (a, b, t) => a + (b - a) * t;

/**
 * The station's process, written around its ports (kit Ports.js): plan() hands a finished car on
 * (or holds it), then takes the next one (or waits), and queues the work on it. Alone, the ports
 * make a plain car at the input and remove the drilled one; in a line the line connects them.
 */
export class DrillAxleHolesCycle {
  constructor({ parts, onUpdate }) {
    this.parts = parts;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.finished = null;
    this.spin = 0;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: D.takes, serial }) });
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
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    this.ports.reset?.();
    this.spin = 0;
    this.parts.setClamp(0);
    this.parts.setDrill({ x: D.drill.park, feed: 0 });
    this.parts.bit.rotation.z = 0;
    this.status = {
      state: STATES.IDLE,
      step: 'Ready',
      unit: '—',
      belt: 'STOPPED',
      clamp: 'OPEN',
      drill: 'PARKED',
      holes: 0,
      holeTotal: D.holeTotal,
      completed: 0,
      cycles: 0,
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
    const waiting = this.status.state === STATES.WAITING || this.status.state === STATES.HOLDING;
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
      this.queue(STATES.WAITING, this.ports.input.waiting, D.timing.wait, { belt: 'STOPPED' });
      return;
    }
    this.planCar(product);
  }

  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(STATES.HOLDING, 'Holding: the next belt is full', D.timing.wait, { belt: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(STATES.OUTPUT, `Car ${product.serial} handed on`, 0, { unit: '—' }, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
      },
    });
  }

  planCar(product) {
    const { parts } = this;
    const { belt, ports, timing, drill } = D;
    const unit = `C-${String(product.serial).padStart(4, '0')}`;
    const ride = (from, to, state, label, status) => {
      const distance = to - from;
      const duration = trapezoidDuration(distance, belt.speed, belt.ramp);
      this.queue(state, label, duration, { belt: 'RUNNING', unit, ...status }, {
        onUpdate: (progress, previous) => {
          const now = trapezoidTravel(progress * duration, distance, belt.speed, belt.ramp);
          const before = trapezoidTravel(previous * duration, distance, belt.speed, belt.ramp);
          product.root.position.x = from + now;
          parts.conveyor.advance(now - before);
        },
      });
    };
    const turnBit = (duration) => (progress, previous) => {
      this.spin += (progress - previous) * duration * drill.spin;
      parts.bit.rotation.z = this.spin;
    };

    // In: the car joins the station at its input point and rolls to the drill.
    this.queue(STATES.INFEED, `Car ${product.serial} in`, 0, { unit, holes: 0, clamp: 'OPEN', drill: 'PARKED' }, {
      onEnd: () => {
        parts.root.attach(product.root);
        product.root.position.set(...ports.input.at);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
    });
    ride(ports.input.at[0], belt.workX, STATES.INFEED, 'Car rolling in to the drill');
    this.queue(STATES.INFEED, 'Car stopped at the drill', timing.stop, { belt: 'STOPPED' });

    // Clamp: the pad comes down while the carriage slides to hole 1.
    this.queue(STATES.CLAMPING, 'Clamp car on belt', timing.clamp, { clamp: 'CLOSING' }, {
      onUpdate: (progress) => {
        const e = smoother(progress);
        parts.setClamp(e);
        parts.setDrill({ x: lerp(drill.park, D.holeX[0], e), feed: 0 });
      },
      onEnd: () => { this.status.clamp = 'CLAMPED'; },
    });

    // Drill one hole at x: feed through, back out.
    const drillHole = (index, x) => {
      const label = `Drilling hole ${index + 1} of ${D.holeTotal}`;
      this.queue(STATES.DRILLING, label, timing.feed, { clamp: 'CLAMPED', drill: 'CUTTING' }, {
        onUpdate: (progress, previous, step) => {
          parts.setDrill({ x, feed: smoother(progress) });
          turnBit(timing.feed)(progress, previous, step);
        },
        onEnd: () => {
          setHoles(product, index + 1);
          this.status.holes = index + 1;
        },
      });
      this.queue(STATES.DRILLING, `Drill backing out of hole ${index + 1}`, timing.retract, { drill: 'RETRACTING' }, {
        onUpdate: (progress, previous) => {
          parts.setDrill({ x, feed: 1 - smoother(progress) });
          turnBit(timing.retract)(progress, previous);
        },
      });
    };
    drillHole(0, D.holeX[0]);
    this.queue(STATES.DRILLING, 'Drill sliding to hole 2', timing.slide, { drill: 'SLIDING' }, {
      onUpdate: (progress) => parts.setDrill({ x: lerp(D.holeX[0], D.holeX[1], smoother(progress)), feed: 0 }),
    });
    drillHole(1, D.holeX[1]);

    // Release: the pad rises while the carriage returns to its park position.
    this.queue(STATES.CLAMPING, 'Release clamp', timing.release, { clamp: 'OPENING', drill: 'PARKED' }, {
      onUpdate: (progress) => {
        const e = smoother(progress);
        parts.setClamp(1 - e);
        parts.setDrill({ x: lerp(D.holeX[1], drill.park, e), feed: 0 });
      },
      onEnd: () => {
        this.status.clamp = 'OPEN';
        setStage(product, D.gives);
      },
    });

    // Out: to the output point, where it waits to be handed on.
    ride(belt.workX, ports.output.at[0], STATES.OUTPUT, 'Drilled car leaving', { clamp: 'OPEN' });
    this.queue(STATES.OUTPUT, `Car ${product.serial} at the output`, 0, { belt: 'STOPPED' }, {
      onEnd: () => {
        this.status.cycles += 1;
        this.finished = product;
      },
    });
  }
}
