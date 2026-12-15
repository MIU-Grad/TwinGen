import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { queuePickPlace } from '../../../kit/PickPlace.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { disposeTree } from '../../../kit/Geometry.js';
import { createAxleA, createAxleB, createProduct, setStage } from '../product/index.js';
import { AXLE_INSERT, AXLE_STATES } from './AxleInsertDefinition.js';
import { slotPoint } from './AxleInsertEquipment.js';

const AXLE_MAKERS = { AxleA: createAxleA, AxleB: createAxleB };
const OWN_PARTS = ['RearAxle', 'FrontAxle', 'WheelRearNear', 'WheelRearFar', 'WheelFrontNear', 'WheelFrontFar'];
const setOwnParts = (product, visible) => OWN_PARTS.forEach((part) => { const object = product.root.getObjectByName(part); if (object) object.visible = visible; });
const unitName = (serial) => `C-${String(serial).padStart(4, '0')}`;

/**
 * The station's process, written around its ports: hand on the finished car, take the next
 * drilled car, ride it to the stop pin, insert and press two axles, ride it to the output.
 */
export class AxleInsertCycle {
  constructor({ parts, onUpdate, definition = AXLE_INSERT }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.slots = { AxleA: null, AxleB: null };
    this.finished = null;
    this.loose = [];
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

  /** (Re)fills the tray's two pick slots with new axle assemblies. */
  refill() {
    Object.entries(AXLE_MAKERS).forEach(([name, make]) => {
      if (this.slots[name]) return;
      const axle = make();
      axle.position.set(...slotPoint(this.definition.axles[name].slot - 1));
      this.parts.root.add(axle);
      this.slots[name] = axle;
    });
  }

  disposeAxle(axle) {
    disposeTree(axle, { materials: axle.userData.materials });
  }

  reset() {
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    this.loose = [];
    Object.keys(this.slots).forEach((name) => {
      if (this.slots[name]) this.disposeAxle(this.slots[name]);
      this.slots[name] = null;
    });
    this.ports.reset?.();
    const { robot, pusher, stop } = this.parts;
    robot.setTool(this.definition.robot.home);
    robot.setGrip(this.definition.grip.open);
    robot.gripper.setHolding(false);
    pusher.set(0, false);
    stop.set(1);
    this.refill();
    this.status = {
      state: AXLE_STATES.IDLE,
      step: 'Ready',
      unit: '—',
      belt: 'STOPPED',
      robot: 'HOME',
      gripper: 'OPEN',
      force: 'IDLE',
      axles: 0,
      axleTotal: 2,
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
    const { state } = this.status;
    const waiting = state === AXLE_STATES.WAITING || state === AXLE_STATES.HOLDING;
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
      this.queue(AXLE_STATES.WAITING, this.ports.input.waiting, this.definition.timing.wait, { belt: 'STOPPED' });
      return;
    }
    this.planCar(product);
  }

  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(AXLE_STATES.HOLDING, 'Holding: the next belt is full', this.definition.timing.wait, { belt: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(AXLE_STATES.OUTPUT, `Car ${unitName(product.serial)} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        // The loose copies of the axles were only the robot's: the car's own fitted parts remain.
        this.loose.splice(0).forEach((axle) => this.disposeAxle(axle));
        setOwnParts(product, true);
        this.ports.output.put(product);
        this.status.completed += 1;
      },
    });
  }

  planCar(product) {
    const d = this.definition;
    const { belt, ports, timing } = d;
    const { robot, pusher, stop, conveyor, root } = this.parts;
    const name = unitName(product.serial);
    const stopX = d.work[0];

    const ride = (from, to, state, label, status, pin) => {
      const distance = to - from;
      const duration = trapezoidDuration(distance, belt.speed, belt.ramp);
      this.queue(state, label, duration, { belt: 'RUNNING', ...status }, {
        onUpdate: (progress, previous) => {
          const now = trapezoidTravel(progress * duration, distance, belt.speed, belt.ramp);
          const before = trapezoidTravel(previous * duration, distance, belt.speed, belt.ramp);
          product.root.position.x = from + now;
          conveyor.advance(now - before);
          if (pin) stop.set(pin(Math.min(1, (progress * duration) / d.stop.move)));
        },
        onEnd: () => { product.root.position.x = to; },
      });
    };

    // In: the car joins the station at its input point, the tray's slots are refilled by hand.
    this.queue(AXLE_STATES.INFEED, `Car ${name} in`, 0, { unit: name, axles: 0, force: 'IDLE' }, {
      onEnd: () => {
        root.attach(product.root);
        product.root.position.set(...ports.input.at);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
        this.refill();
      },
    });
    ride(ports.input.at[0], stopX, AXLE_STATES.INFEED, `Car ${name} to the stop pin`, { robot: 'HOME', gripper: 'OPEN' }, (t) => smoother(t));

    const axlePlace = (axleName) => {
      const info = d.axles[axleName];
      const to = new THREE.Vector3(d.work[0] + info.end[0], d.work[1] + info.end[1], d.work[2] + info.end[2]);
      const from = new THREE.Vector3(...slotPoint(info.slot - 1));
      let axle = null;
      queuePickPlace(this, {
        robot,
        state: AXLE_STATES.AXLE_INSERTION,
        name: info.place,
        from: { point: from, yaw: 0, swing: 0 },
        to: { point: to, yaw: 0, swing: 0 },
        clearY: d.clearY,
        gap: d.grip.gap,
        openGap: d.grip.open,
        timing,
        status: { belt: 'STOPPED', force: 'IDLE' },
        onPick: () => { pusher.set(0, false); axle = this.slots[axleName]; this.slots[axleName] = null; },
        carry: (point, yaw) => {
          axle ??= this.slots[axleName];
          axle.position.copy(point);
          axle.rotation.y = yaw;
        },
        onPlace: () => {
          product.root.attach(axle);
          this.loose.push(axle);
        },
      });
      this.queue(AXLE_STATES.PRESSING, info.press, timing.press, { force: 'PRESSING', robot: 'PLACE', gripper: 'OPEN' }, {
        onUpdate: (progress) => pusher.set(Math.sin(Math.PI * progress), progress > 0.1),
        onEnd: () => {
          pusher.set(0, true);
          this.status.axles += 1;
          if (axleName === 'AxleB') {
            // Both axles are in: the car is 'axled'. Its own fitted parts stay hidden while the
            // robot's loose copies (the same look, in the same place) show, until the car is handed on.
            setStage(product, d.gives);
            setOwnParts(product, false);
          }
        },
      });
    };
    axlePlace('AxleA');
    axlePlace('AxleB');

    // Home: straight up first, then across.
    queueToolMove(this, robot, { y: d.clearY }, AXLE_STATES.AXLE_INSERTION, 'Robot returning home', timing.rise, { robot: 'CLEAR', gripper: 'OPEN', force: 'OK' });
    queueToolMove(this, robot, d.robot.home, AXLE_STATES.AXLE_INSERTION, 'Robot returning home', timing.home, { robot: 'HOME', gripper: 'OPEN', force: 'OK' });

    // Out: the pin retracts in the first 0.2 s while the belt starts.
    ride(stopX, ports.output.at[0], AXLE_STATES.OUTPUT, `Stop lowered · car ${name} to the output`, { robot: 'HOME' }, (t) => 1 - smoother(t));
    this.queue(AXLE_STATES.OUTPUT, `Car ${name} at the output`, 0, {}, {
      onEnd: () => {
        this.finished = product;
        this.status.cycles += 1;
      },
    });
  }
}
