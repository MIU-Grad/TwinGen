// src/station/generated/bluetooth-speaker-line-opus/st2/CapScrewingCycle.js
import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { queueDriveScrew, queuePickPlace } from '../../../kit/PickPlace.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createEndCap, createProduct, fitPart, partPoint, screwPoint, setStage, showScrews } from '../product/index.js';
import { CAP_SCREWING, CAP_STATES } from './CapScrewingDefinition.js';

const serialText = (serial) => (typeof serial === 'number' ? `S-${String(serial).padStart(4, '0')}` : String(serial));

/**
 * The station's process, written around its ports (kit Ports.js): `plan()` first hands on a
 * finished speaker (or holds while the next belt is full), then takes the next one (or waits),
 * and queues its whole work at once. Alone, the input makes a new 'loaded' speaker and the output
 * removes the capped one; in a line, the line connects both ports to its belts.
 */
export class CapScrewingCycle {
  constructor({ parts, onUpdate, definition = CAP_SCREWING }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.loose = new Set();
    this.finished = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: definition.takes, serial }), waiting: 'Waiting for ST1' });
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

  /** What the kit's motion recipes call to add a step. */
  queue(state, label, duration, status = {}, callbacks = {}) {
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  start() {
    this.running = true;
    this.emit();
  }

  reset() {
    const { gantry, locator, capTray, feeder } = this.parts;
    this.running = false;
    this.sequencer.clear();
    // Products still in the station go; one already handed on belongs to the line.
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.loose.forEach((part) => part.removeFromParent());
    this.loose.clear();
    this.finished = null;
    this.ports.reset?.();
    gantry.setTool(this.definition.gantry.home);
    gantry.setGrip(this.definition.grip.open);
    gantry.gripper.setHolding(false);
    gantry.screwdriver.set(0);
    gantry.screwdriver.showScrew(false);
    locator.setPin(0);
    locator.setClamp(0);
    capTray.pickCopy.visible = true;
    feeder.vibrate(0);
    this.parts.setFeedLamp(false);
    this.parts.setCheckLamp(false);
    this.status = {
      state: CAP_STATES.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      robot: 'HOME',
      gripper: 'OPEN',
      screwdriver: '—',
      screws: 0,
      screwTotal: this.definition.screwTotal,
      completed: 0,
      rejects: 0,
      jams: 0,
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
    const waiting = state === CAP_STATES.WAITING || state === CAP_STATES.HOLDING || state === CAP_STATES.JAM;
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
      this.queue(CAP_STATES.WAITING, this.ports.input.waiting, this.definition.timing.wait, { conveyor: 'STOPPED', unit: '—' });
      return;
    }
    this.planSpeaker(product);
  }

  /** Hands the capped speaker on, or holds it at the output point while the next belt is full. */
  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(CAP_STATES.HOLDING, 'Holding: the belt to ST3 is full', this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(CAP_STATES.OUTPUT, `Speaker ${serialText(product.serial)} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        this.status.unit = '—';
      },
    });
  }

  /** A belt move of the tray from x `from` to x `to`. */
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

  planSpeaker(product) {
    const d = this.definition;
    const { root, gantry, locator, capTray, feeder } = this.parts;
    const { timing } = d;
    const unit = serialText(product.serial);
    const inAt = d.ports.input.at;
    const productY = d.belt.height;

    // ---- Intake: stop pin up, tray in, clamp.
    this.queue(CAP_STATES.INFEED, 'Stop pin raised', timing.stopRaise, { conveyor: 'STARTING', unit, screws: 0, screwdriver: '—' }, {
      onStart: () => {
        root.attach(product.root);
        product.root.position.set(...inAt);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
      onUpdate: (progress) => locator.setPin(smoother(progress)),
    });
    this.ride(product, inAt[0], d.workX, CAP_STATES.INFEED, 'Tray transport to work position');
    this.queue(CAP_STATES.INFEED, 'Clamping tray', timing.clamp, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => locator.setClamp(smoother(progress)),
    });

    // ---- Work: check, cap, screws, flush check, home.
    this.queue(CAP_STATES.CHECKING, 'Sensors check tray and housing', timing.trayCheck, { screws: 0, robot: 'HOME' }, {
      onStart: () => this.parts.setCheckLamp(true),
      onEnd: () => this.parts.setCheckLamp(false),
    });

    let cap = null;
    const pick = new THREE.Vector3(...d.cap.pick);
    const place = partPoint('EndCap').add(new THREE.Vector3(d.workX, productY, 0));
    const clearY = productY + d.cap.travelHeight;
    this.queue(CAP_STATES.CAP_PLACING, 'End cap ready in pick slot', 0, {}, {
      onStart: () => {
        cap = createEndCap();
        cap.position.copy(pick);
        root.add(cap);
        this.loose.add(cap);
        capTray.pickCopy.visible = false;
      },
    });
    queuePickPlace(this, {
      robot: gantry,
      state: CAP_STATES.CAP_PLACING,
      name: 'End cap',
      from: { point: pick, yaw: 0, swing: 0 },
      to: { point: place, yaw: 0, swing: 0 },
      clearY,
      gap: d.grip.gap,
      openGap: d.grip.open,
      timing: timing.pickPlace,
      carry: (point) => { cap.position.copy(point); },
      onPlace: () => {
        fitPart(product, cap);
        this.loose.delete(cap);
      },
    });
    // Straight up so the open fingers don't drag over the cap.
    queueToolMove(this, gantry, { y: clearY }, CAP_STATES.CAP_PLACING, 'Gripper rising clear of cap', timing.rise, { gripper: 'OPEN', robot: 'CLEAR' }, (progress) => {
      if (progress >= 1) capTray.pickCopy.visible = true;
    });

    for (let i = 0; i < d.screwTotal; i += 1) {
      const label = `End cap screw ${i + 1}/${d.screwTotal}`;
      this.queue(CAP_STATES.SCREWING, `Feeder presenting screw ${i + 1}/${d.screwTotal}`, timing.feed, { screwdriver: 'FEEDING' }, {
        onStart: () => this.parts.setFeedLamp(true),
        onUpdate: (progress) => feeder.vibrate(progress),
        onEnd: () => {
          feeder.vibrate(0);
          this.parts.setFeedLamp(false);
        },
      });
      const seat = screwPoint(i).add(new THREE.Vector3(d.workX, productY, 0));
      queueDriveScrew(this, {
        gantry,
        point: seat,
        centerX: d.workX,
        state: CAP_STATES.SCREWING,
        label,
        timing: timing.screw,
        onDriven: () => {
          showScrews(product, i + 1);
          this.status.screws = i + 1;
        },
      });
    }

    this.queue(CAP_STATES.CHECKING, 'Checking cap flush and 4 screws', timing.flushCheck, {}, {
      onStart: () => this.parts.setCheckLamp(true),
      onEnd: () => {
        this.parts.setCheckLamp(false);
        setStage(product, d.gives);
      },
    });
    // One spec step for the way home: up first, then across.
    queueToolMove(this, gantry, { y: clearY }, CAP_STATES.CAP_PLACING, 'Gantry returning home', timing.homeRise, { robot: 'CLEAR' });
    queueToolMove(this, gantry, d.gantry.home, CAP_STATES.CAP_PLACING, 'Gantry returning home', timing.home, { robot: 'HOME', gripper: 'OPEN', screwdriver: '—' });

    // ---- Output: open the clamp, lower the pin, tray to the output port.
    this.queue(CAP_STATES.OUTPUT, 'Releasing tray', timing.release, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        const k = smoother(progress);
        locator.setClamp(1 - k);
        locator.setPin(1 - k);
      },
    });
    this.ride(product, d.workX, d.ports.output.at[0], CAP_STATES.OUTPUT, 'Transport to output port');
    this.queue(CAP_STATES.OUTPUT, `Speaker ${unit} at the output`, 0, { conveyor: 'STOPPED' }, { onEnd: () => { this.finished = product; } });
  }
}
