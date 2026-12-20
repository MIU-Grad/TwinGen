// src/station/generated/bluetooth-speaker-line-opus/st1/DriverBatteryCycle.js
import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { queuePickPlace } from '../../../kit/PickPlace.js';
import { disposeTree } from '../../../kit/Geometry.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createBattery, createDriver, createProduct, fitPart, setStage } from '../product/index.js';
import { DRIVER_BATTERY, DRIVER_BATTERY_STATES as S } from './DriverBatteryDefinition.js';

const serialText = (serial) => `S-${String(serial).padStart(4, '0')}`;

/**
 * The station's process, around its ports (kit Ports.js): `plan()` first hands on a loaded
 * speaker (or holds while the belt to ST2 is full), then takes the next tray (or waits), and
 * queues all of its work at once: stop out, ride to the stop, locate, tag read, housing check,
 * driver, check, home, battery, check, home, stop in, ride to the output point.
 */
export class DriverBatteryCycle {
  constructor({ parts, onUpdate, definition = DRIVER_BATTERY }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.loose = new Set();
    this.finished = null;
    this.picks = 0;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'open-housing', serial }) });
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
    const { scara, trayStop, driverTray, batteryTray } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.loose.forEach((part) => disposeTree(part));
    this.loose.clear();
    this.finished = null;
    this.picks = 0;
    this.ports.reset?.();
    scara.setTool(this.definition.scara.home);
    scara.gripper.setHolding(false);
    trayStop.set(0);
    [...driverTray.copies, ...batteryTray.copies].forEach((copy) => { copy.visible = true; });
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      robot: 'HOME',
      gripper: 'OPEN',
      placed: 0,
      total: 2,
      driversLeft: 20,
      batteriesLeft: 20,
      completed: 0,
      rejects: 0,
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
    const waiting = this.status.state === S.WAITING || this.status.state === S.HOLDING;
    this.parts.stackLight.set(!this.running ? 'off' : this.status.state === 'DOWN' ? 'alarm' : waiting ? 'wait' : 'run');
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
      this.queue(S.WAITING, this.ports.input.waiting, this.definition.timing.wait, { conveyor: 'STOPPED', unit: '—' });
      return;
    }
    this.planSpeaker(product);
  }

  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(S.HOLDING, 'Holding: the belt to ST2 is full', this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(S.OUTPUT, `Speaker ${serialText(product.serial)} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        this.status.unit = '—';
      },
    });
  }

  /** A belt ride of the tray from x `from` to x `to` (trapezoid profile). */
  ride(product, from, to, state, label) {
    const { speed, ramp } = this.definition.belt;
    const distance = to - from;
    const duration = trapezoidDuration(Math.abs(distance), speed, ramp);
    this.queue(state, label, duration, { conveyor: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, distance, speed, ramp);
        const before = trapezoidTravel(previous * duration, distance, speed, ramp);
        product.root.position.x = from + now;
        this.parts.conveyor.advance(now - before);
      },
    });
  }

  stopPin(from, to, state, label, duration, status) {
    this.queue(state, label, duration, status, {
      onUpdate: (progress) => this.parts.trayStop.set(THREE.MathUtils.lerp(from, to, smoother(progress))),
    });
  }

  planSpeaker(product) {
    const def = this.definition;
    const { root } = this.parts;
    const unit = serialText(product.serial);
    const { timing } = def;

    // Intake (4.0 s): stop out, ride to the stop, located.
    this.stopPin(0, 1, S.INFEED, 'Stop pin extended', timing.stopExtend, { conveyor: 'STARTING', unit, placed: 0 });
    this.queue(S.INFEED, `Tray ${unit} in`, 0, {}, {
      onEnd: () => {
        root.attach(product.root);
        product.root.position.set(...def.ports.input.at);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
    });
    this.ride(product, def.ports.input.at[0], def.stopX, S.INFEED, 'Tray transport to the stop');
    this.queue(S.INFEED, 'Tray located at the stop', timing.locate, { conveyor: 'STOPPED' });

    // Work (14.35 s).
    this.queue(S.CHECKING, 'Tray tag read', timing.rfid, { placed: 0, robot: 'HOME', gripper: 'OPEN' });
    this.queue(S.CHECKING, 'Camera check · open housing present', timing.check, {});
    this.placePart(product, 'Driver');
    this.queue(S.CHECKING, 'Camera check · driver seated', timing.check, {});
    this.goHome(product, 'Driver', 'SCARA rising and returning home');
    this.placePart(product, 'Battery');
    this.queue(S.CHECKING, 'Camera check · battery seated', timing.check, {}, {
      onEnd: () => setStage(product, 'loaded'),
    });
    this.goHome(product, 'Battery', 'SCARA returning home');

    // Output (3.65 s): stop in, ride to the output point.
    this.stopPin(1, 0, S.OUTPUT, 'Stop pin retracted · tray released', timing.release, { conveyor: 'STARTING' });
    this.ride(product, def.stopX, def.ports.output.at[0], S.OUTPUT, 'Tray transport to the output');
    this.queue(S.OUTPUT, `Speaker ${unit} at the output`, 0, { conveyor: 'STOPPED' }, {
      onEnd: () => {
        this.finished = product;
        this.status.cycles += 1;
      },
    });
  }

  /** Station-frame point of a product-frame point (the product stands at the stop). */
  productPoint(local) {
    const def = this.definition;
    return new THREE.Vector3(def.stopX, def.belt.height, 0).add(new THREE.Vector3(...local));
  }

  placePart(product, id) {
    const def = this.definition;
    const { scara, root, driverTray, batteryTray } = this.parts;
    const partDef = def.parts[id];
    const isDriver = id === 'Driver';
    const tray = isDriver ? driverTray : batteryTray;
    const trayDef = isDriver ? def.driverTray : def.batteryTray;
    const slot = this.picks % tray.pockets.length;
    const [px, pz] = tray.pockets[slot];
    const grasp = new THREE.Vector3(...partDef.grasp);
    const startAt = new THREE.Vector3(px, trayDef.partY, pz);
    const endAt = this.productPoint(partDef.end);
    const clearY = def.belt.height + partDef.travelHeight;
    let part = null;

    queuePickPlace(this, {
      robot: scara,
      state: S.PLACING,
      name: partDef.name,
      from: { point: startAt.clone().add(grasp), yaw: 0, swing: 0 },
      to: { point: endAt.clone().add(grasp), yaw: 0, swing: 0 },
      clearY,
      gap: def.grip.gap,
      openGap: def.grip.open,
      timing: def.timing.pickPlace,
      insert: new THREE.Vector3(...def.insert),
      carry: (point) => { part?.position.copy(point).sub(grasp); },
      onPick: () => {
        // A full tray again once the last pocket was used (the operator's swap).
        if (slot === 0) tray.copies.forEach((copy) => { copy.visible = true; });
        tray.copies[slot].visible = false;
        part = isDriver ? createDriver('Driver') : createBattery('Battery');
        part.position.copy(startAt);
        root.add(part);
        this.loose.add(part);
        const left = tray.pockets.length - slot - 1;
        if (isDriver) this.status.driversLeft = left;
        else this.status.batteriesLeft = left;
      },
      onPlace: () => {
        fitPart(product, part);
        this.loose.delete(part);
        this.status.placed += 1;
        if (!isDriver) this.picks += 1;
      },
    });
  }

  /** Rise straight up out of the housing, then back home (the spec's 0.5 s + 1.0 s). */
  goHome(product, id, label) {
    const def = this.definition;
    const { scara } = this.parts;
    const clearY = def.belt.height + def.parts[id].travelHeight;
    queueToolMove(this, scara, { y: clearY }, S.PLACING, label, def.timing.rise, { robot: 'CLEAR', gripper: 'OPEN' });
    queueToolMove(this, scara, def.scara.home, S.PLACING, label, def.timing.home, { robot: 'HOME', gripper: 'OPEN' });
  }
}
