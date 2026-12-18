import { StepSequencer } from '../../../kit/StepSequencer.js';
import { setLamp } from '../../../kit/Materials.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct, setStage } from '../product/index.js';
import { CHECK, CHECK_STATES } from './CheckWheelsDefinition.js';

const carLabel = (serial) => `C-${String(serial).padStart(4, '0')}`;

/**
 * The station's process, written around its ports: plan() hands on a finished car (or holds),
 * takes the next one (or waits), and queues: car in, belt stop, camera check, decision, then
 * either release and ride out (pass) or paddle push into the bin (reject).
 */
export class CheckWheelsCycle {
  constructor({ parts, onUpdate, definition = CHECK }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.finished = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'axled', serial }) });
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
    const { head, paddle } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    this.ports.reset?.();
    paddle.set(this.definition.paddle.restZ);
    this.lights(false, false, false);
    head.root.visible = true;
    this.status = {
      state: CHECK_STATES.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      camera: 'OFF',
      paddle: 'RETRACTED',
      wheelsChecked: 0,
      wheelsFound: 0,
      wheelTotal: 4,
      result: '—',
      passed: 0,
      rejected: 0,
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
    const waiting = this.status.state === CHECK_STATES.WAITING || this.status.state === CHECK_STATES.HOLDING;
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  lights(ring, pass, fail) {
    const { materials } = this.parts;
    setLamp(materials.ringLight, ring);
    setLamp(materials.lampPass, pass);
    setLamp(materials.lampFail, fail);
  }

  plan() {
    if (this.finished) {
      this.planHandOn();
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(CHECK_STATES.WAITING, this.ports.input.waiting, this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.planCar(product);
  }

  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(CHECK_STATES.HOLDING, 'Holding: the belt out is full', this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(CHECK_STATES.OUTPUT, `Car ${carLabel(product.serial)} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        this.lights(false, false, false);
      },
    });
  }

  /** A ride along the belt from x `from` to x `to`, moving the car and scrolling the belt. */
  ride(product, from, to, state, label, status, callbacks = {}) {
    const { beltSpeed, beltRamp } = this.definition;
    const distance = to - from;
    const duration = trapezoidDuration(distance, beltSpeed, beltRamp);
    this.queue(state, label, duration, status, {
      ...callbacks,
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, distance, beltSpeed, beltRamp);
        const before = trapezoidTravel(previous * duration, distance, beltSpeed, beltRamp);
        product.root.position.x = from + now;
        this.parts.conveyor.advance(now - before);
      },
    });
  }

  planCar(product) {
    const { timing, ports, car, wheels } = this.definition;
    const { root, paddle } = this.parts;
    const unit = carLabel(product.serial);
    // A line playing a SimPy run decides rejects (handbook 14.1, product.data.reject); otherwise the station's own rule.
    const missing = typeof product.data?.reject === 'boolean'
      ? product.data.reject
      : car.rejectSerials.includes(product.serial) || product.serial % car.rejectEvery === 0;
    const wheelVisible = (name) => product.root.getObjectByName(name)?.visible !== false;
    let found = 0;

    // In: the car joins the station at the input port and rides to the work position.
    this.ride(product, ports.input.at[0], this.definition.beltStopX ?? 0, CHECK_STATES.INFEED, 'Car transport in', {
      conveyor: 'RUNNING', camera: 'OFF', paddle: 'RETRACTED', wheelsChecked: 0, wheelsFound: 0, result: '—', unit,
    }, {
      onStart: () => {
        root.attach(product.root);
        product.root.position.set(...ports.input.at);
        product.root.rotation.set(0, 0, 0);
        if (missing) {
          const wheel = product.root.getObjectByName('WheelRearNear');
          if (wheel) wheel.visible = false;
        }
        this.items.add(product);
        this.lights(false, false, false);
      },
    });
    this.queue(CHECK_STATES.INFEED, 'Belt stopped · car in position', timing.stop, { conveyor: 'STOPPED' });

    this.queue(CHECK_STATES.CHECKING, 'Camera checking four wheels', timing.imaging, { camera: 'IMAGING' }, {
      onStart: () => this.lights(true, false, false),
      onUpdate: (progress) => {
        const checked = Math.min(4, Math.floor(progress * 4 + 1e-6));
        this.status.wheelsChecked = checked;
        found = wheels.filter((name, i) => i < checked && wheelVisible(name)).length;
        // The camera counts the wheels in order; wheels are listed with the missing-able one last.
        this.status.wheelsFound = found;
      },
    });
    this.queue(CHECK_STATES.CHECKING, 'Deciding pass or reject', timing.decide, { camera: 'RESULT' }, {
      onStart: () => {
        const good = found === 4;
        this.status.result = good ? 'PASS' : 'FAIL';
        this.lights(false, good, !good);
      },
    });

    if (!missing) {
      this.queue(CHECK_STATES.OUTPUT, 'Belt restarting · car released', timing.release, { conveyor: 'STARTING' }, {
        onStart: () => setStage(product, 'checked'),
      });
      this.ride(product, 0, ports.output.at[0], CHECK_STATES.OUTPUT, 'Car transport out', { conveyor: 'RUNNING' });
      this.queue(CHECK_STATES.OUTPUT, `Car ${unit} checked`, 0, { camera: 'OFF' }, {
        onEnd: () => {
          this.finished = product;
          this.status.passed += 1;
          this.status.cycles += 1;
        },
      });
      return;
    }

    // Reject: the paddle pushes the car off the back of the belt, down the chute, into the bin.
    const { paddle: p, car: carDef } = this.definition;
    const stroke = timing.pushStroke;
    this.queue(CHECK_STATES.REJECTING, 'Paddle pushing car into bin', timing.push, { paddle: 'PUSHING', conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        const t = progress * timing.push;
        const zc = p.restZ + (p.pushZ - p.restZ) * smoother(t / stroke);
        paddle.set(zc);
        const pushedZ = Math.min(0, zc - p.plate[2] / 2 - carDef.halfWidth);
        if (t <= stroke) this.placeCar(product, pushedZ);
        else {
          const u = Math.min(1, (t - stroke) / (timing.push - stroke));
          const start = p.pushZ - p.plate[2] / 2 - carDef.halfWidth;
          this.placeCar(product, start + (this.definition.bin.center[1] - start) * u * u);
        }
      },
      onEnd: () => {
        this.items.delete(product);
        product.dispose();
        this.status.rejected += 1;
      },
    });
    this.queue(CHECK_STATES.REJECTING, 'Paddle returning', timing.return, { paddle: 'RETURNING' }, {
      onUpdate: (progress) => {
        const e = smoother(Math.min(1, (progress * timing.return) / timing.returnStroke));
        paddle.set(p.pushZ + (p.restZ - p.pushZ) * e);
      },
      onEnd: () => {
        this.status.paddle = 'RETRACTED';
        this.status.completed += 1;
        this.status.cycles += 1;
        this.lights(false, false, false);
      },
    });
  }

  /** The car at z: on the belt, on the chute, or falling into the bin. */
  placeCar(product, z) {
    const { chute, bin } = this.definition;
    const path = [[-0.05, this.definition.beltHeight], ...chute];
    const end = chute[chute.length - 1];
    const slope = (a, b) => (b[1] - a[1]) / (b[0] - a[0]);
    let y;
    let tilt;
    if (z > path[0][0]) {
      y = this.definition.beltHeight;
      tilt = 0;
    } else if (z >= end[0]) {
      let i = 0;
      while (i < path.length - 2 && z < path[i + 1][0]) i += 1;
      y = path[i][1] + slope(path[i], path[i + 1]) * (z - path[i][0]);
      // Tilt eases in over the first 3 cm of each steeper piece.
      const into = Math.min(1, (path[i][0] - z) / 0.03);
      const before = i === 0 ? 0 : Math.atan(slope(path[i - 1], path[i]));
      tilt = -(before + (Math.atan(slope(path[i], path[i + 1])) - before) * into);
    } else {
      const s = Math.min(1, (end[0] - z) / (end[0] - bin.center[1]));
      y = Math.max(0.03, end[1] - (end[1] - 0.03) * s * s);
      tilt = -Math.atan(slope(path[path.length - 2], end)) * (1 - s);
    }
    product.root.position.set(0, y, z);
    product.root.rotation.set(tilt, 0, 0);
  }
}
