import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { setLamp } from '../../../kit/Materials.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct, setStage } from '../product/index.js';
import { createCarrier } from './FillEquipment.js';
import { FILL, FILL_STATES } from './FillDefinition.js';

/**
 * The station's process, written around its ports: `plan()` hands on a finished carrier (or holds),
 * takes the next one (or waits) and queues its work. Every visible change happens in a step.
 */
export class FillCycle {
  constructor({ parts, onUpdate, definition = FILL }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.finished = null;
    this.hopper = 100;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'empty', serial }) });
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
    const { auger, stream, grains, hopperCoffee } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    this.hopper = 100;
    this.ports.reset?.();
    this.setFinger(0);
    auger.rotation.y = 0;
    stream.visible = false;
    grains.forEach((grain) => { grain.visible = false; });
    hopperCoffee.scale.y = 1;
    setLamp(this.parts.sensorLamp, false);
    this.status = {
      state: FILL_STATES.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      auger: 'STOPPED',
      hopperLevel: 100,
      dose: 0,
      doseTarget: this.definition.dose.grams,
      completed: 0,
      faults: 0,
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
    const waiting = state === FILL_STATES.WAITING || state === FILL_STATES.HOLDING;
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  /** 0 = retracted, 1 = extended. */
  setFinger(extended) {
    const { tipExtended, tipRetracted, fingerLength } = this.definition.locator;
    const tip = tipRetracted + (tipExtended - tipRetracted) * extended;
    this.parts.finger.position.z = tip + fingerLength / 2;
  }

  plan() {
    if (this.finished) {
      this.planHandOn();
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(FILL_STATES.WAITING, this.ports.input.waiting, this.definition.timing.wait, { conveyor: 'STOPPED', unit: '—' });
      return;
    }
    this.planUnit(product);
  }

  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(FILL_STATES.HOLDING, 'Holding: the belt to ST2 is full', this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(FILL_STATES.OUTPUT, `Capsule ${this.serialOf(product)} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        this.status.unit = '—';
      },
    });
  }

  serialOf(product) {
    return `C-${String(product.serial).padStart(4, '0')}`;
  }

  /** Moves the product along the belt from x0 to x1 over `duration` seconds (trapezoid speed profile). */
  ride(product, x0, x1, duration) {
    const { belt } = this.definition;
    const distance = x1 - x0;
    const at = (progress) => trapezoidTravel(Math.min(progress * duration, duration), distance, belt.speed, belt.ramp);
    return (progress, previous) => {
      const now = at(progress);
      product.root.position.x = x0 + now;
      this.parts.belt.advance(now - at(previous));
    };
  }

  planUnit(product) {
    const { timing, ports, belt, fillX, dose, hopper } = this.definition;
    const { root, materials, auger, stream, grains, hopperCoffee, sensorLamp } = this.parts;
    const unit = this.serialOf(product);
    const standY = belt.height + this.definition.carrier.size[1];
    const coffee = product.root.getObjectByName('Coffee');
    const surface = (fraction) => standY + 0.003 + dose.fillHeight * fraction * 0.8;
    const tipY = this.definition.nozzleTipY;

    // Carrier travel needs the move to finish before its step does; the rest of the step holds.
    const moveTime = trapezoidDuration(fillX - ports.input.at[0], belt.speed, belt.ramp);
    const moveFrac = moveTime / timing.carrierIn;
    const travelIn = this.ride(product, ports.input.at[0], fillX, moveTime);
    this.queue(FILL_STATES.INFEED, 'Carrier transport to fill point', timing.carrierIn, { conveyor: 'RUNNING', auger: 'STOPPED', dose: 0, unit }, {
      onStart: () => {
        product.root.add(createCarrier(materials));
        root.attach(product.root);
        product.root.position.set(ports.input.at[0], standY, ports.input.at[2]);
        product.root.rotation.set(0, 0, 0);
        coffee.visible = false;
        this.items.add(product);
      },
      onUpdate: (progress, previous) => {
        this.setFinger(smoother(progress / 0.4));
        travelIn(Math.min(progress / moveFrac, 1), Math.min(previous / moveFrac, 1));
      },
    });
    this.queue(FILL_STATES.INFEED, 'Carrier located under nozzle', timing.locate, { conveyor: 'STOPPED' }, {
      onStart: () => { product.root.position.x = fillX; },
    });
    this.queue(FILL_STATES.FILLING, 'Hopper level checked', timing.check, { auger: 'STOPPED' }, {
      onUpdate: (progress) => setLamp(sensorLamp, progress > 0.15 && progress < 0.85),
      onEnd: () => setLamp(sensorLamp, false),
    });
    this.queue(FILL_STATES.FILLING, 'Auger dosing coffee', timing.dose, { auger: 'RUNNING' }, {
      onStart: () => {
        coffee.visible = true;
        coffee.scale.y = 0.001;
        stream.visible = true;
      },
      onUpdate: (progress) => {
        const fraction = smoother(progress);
        coffee.scale.y = Math.max(0.001, fraction);
        this.status.dose = Math.round(fraction * dose.grams * 10) / 10;
        auger.rotation.y = -progress * timing.dose / timing.augerTurn * Math.PI * 2;
        const top = surface(fraction);
        stream.scale.y = tipY - top;
        stream.position.y = (tipY + top) / 2;
        grains.forEach((grain, index) => {
          const phase = (progress * timing.dose * 3 + index / grains.length) % 1;
          grain.visible = true;
          grain.position.set(((index % 2) - 0.5) * 0.006, tipY - phase * (tipY - top), ((index % 3) - 1) * 0.003);
        });
      },
    });
    this.queue(FILL_STATES.FILLING, 'Auger stopped · nozzle drip-free', timing.settle, { auger: 'STOPPED', dose: dose.grams }, {
      onStart: () => {
        stream.visible = false;
        grains.forEach((grain) => { grain.visible = false; });
        coffee.scale.y = 1;
        setStage(product, 'filled');
        this.hopper -= hopper.perCapsule;
        if (this.hopper <= hopper.refillAt) this.hopper = 100;
        this.status.hopperLevel = Math.round(this.hopper * 10) / 10;
        hopperCoffee.scale.y = Math.max(0.001, this.hopper / 100);
      },
    });
    this.queue(FILL_STATES.OUTPUT, 'Releasing carrier', timing.release, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => this.setFinger(1 - smoother(progress)),
    });
    const travelOut = this.ride(product, fillX, ports.output.at[0], moveTime);
    this.queue(FILL_STATES.OUTPUT, 'Transport to output port', timing.carrierOut, { conveyor: 'RUNNING' }, {
      onUpdate: (progress, previous) => travelOut(Math.min(progress / moveFrac, 1), Math.min(previous / moveFrac, 1)),
      onEnd: () => {
        product.root.position.x = ports.output.at[0];
        this.status.conveyor = 'STOPPED';
        this.finished = product;
      },
    });
    this.queue(FILL_STATES.OUTPUT, 'Cycle complete', 0, {}, { onEnd: () => { this.status.cycles += 1; } });
  }
}
