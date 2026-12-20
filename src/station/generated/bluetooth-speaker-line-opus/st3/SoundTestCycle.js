// src/station/generated/bluetooth-speaker-line-opus/st3/SoundTestCycle.js
import * as THREE from 'three';
import { disposeTree } from '../../../kit/Geometry.js';
import { setLamp } from '../../../kit/Materials.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { queuePickPlace } from '../../../kit/PickPlace.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { createProduct, partPoint, setStage, setTestResult } from '../product/index.js';
import { SOUND_TEST, SOUND_TEST_STATES as S } from './SoundTestDefinition.js';

const vec = (array) => new THREE.Vector3(...array);
const serialText = (serial) => `S-${String(serial).padStart(4, '0')}`;

/**
 * The station's process, written around its ports (kit Ports.js). `plan()` first hands on a
 * finished tray (or holds while the output belt is full), then takes the next tray (or waits) and
 * queues the whole unit: intake, loading, the sound test, sorting and the output. A good speaker
 * goes back into its tray and leaves with it; a failed one goes down the reject chute (counted in
 * `rejects`, never put), and its empty tray rides to the output point and is removed there.
 */
export class SoundTestCycle {
  constructor({ parts, onUpdate, definition = SOUND_TEST }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set(); // products in the station
    this.loose = new Set(); // objects taken out of a product (an empty tray, a lifted housing)
    this.finished = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: definition.takes, serial }), waiting: 'Waiting for a tray' });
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
    const { arm, trayStop, testBox, materials } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.loose.forEach((object) => disposeTree(object));
    this.loose.clear();
    this.finished = null;
    this.ports.reset?.();
    arm.setTool(this.definition.arm.home);
    arm.setGrip(this.definition.grip.open);
    arm.gripper.setHolding(false);
    trayStop.setBlade(0);
    trayStop.setPads(0);
    testBox.setLid(1);
    setLamp(materials.greenLamp, false);
    setLamp(materials.redLamp, false);
    this.rejectAlarm = false;
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      robot: 'HOME',
      gripper: 'OPEN',
      lid: 'OPEN',
      result: '—',
      tested: 0,
      sorted: 0,
      testElapsed: 0,
      testTotal: this.definition.test.length,
      good: 0,
      rejected: 0,
      rejects: 0,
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
    const waiting = this.status.state === S.WAITING || this.status.state === S.HOLDING;
    const mode = !this.running ? 'off' : this.rejectAlarm ? 'alarm' : waiting ? 'wait' : 'run';
    this.parts.stackLight.set(mode);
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
      this.queue(S.WAITING, this.ports.input.waiting, this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.planUnit(product);
  }

  /** Hands the finished good speaker on, or holds it at the output point while the belt is full. */
  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(S.HOLDING, 'Holding: the output belt is full', this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(S.OUTPUT, `Tray ${serialText(product.serial)} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        this.status.good += 1;
        this.status.unit = '—';
      },
    });
  }

  /** Good or failed: the line's decision (data.reject) when it gives one, else the 3D run's rule. */
  isReject(product) {
    if (typeof product.data.reject === 'boolean') return product.data.reject;
    const { first, every } = this.definition.failsAt;
    return product.serial === first || (product.serial > first && (product.serial - first) % every === 0);
  }

  planUnit(product) {
    const d = this.definition;
    const { root, conveyor, trayStop, testBox, arm, materials } = this.parts;
    const { timing, belt, clearY, grip } = d;
    const reject = this.isReject(product);
    const unit = serialText(product.serial);
    const housing = product.root.getObjectByName('SpeakerHousing');
    let tray = product.root; // what rides the belt out: the product, or the empty tray after a reject

    const ride = (getObject, from, to, state, label, status) => {
      const distance = to - from;
      const duration = trapezoidDuration(distance, belt.speed, belt.ramp);
      this.queue(state, label, duration, status, {
        onUpdate: (progress, previous) => {
          const now = trapezoidTravel(progress * duration, distance, belt.speed, belt.ramp);
          const before = trapezoidTravel(previous * duration, distance, belt.speed, belt.ramp);
          getObject().position.x = from + now;
          conveyor.advance(now - before);
        },
      });
    };

    // ── Intake: the tray joins at the input point, the stop rises, the tray indexes to x = 0.
    this.queue(S.INFEED, 'Stop raised · tray indexing', timing.stop, { conveyor: 'STARTING', unit, result: this.status.result }, {
      onStart: () => {
        root.attach(product.root);
        product.root.position.set(...d.ports.input.at);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
      onUpdate: (progress) => trayStop.setBlade(smoother(progress)),
    });
    ride(() => product.root, d.ports.input.at[0], d.workX, S.INFEED, 'Tray moving to work position', { conveyor: 'RUNNING', robot: 'HOME' });
    this.queue(S.INFEED, 'Tray located · side pads close', timing.locate, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => trayStop.setPads(smoother(progress)),
    });

    // ── Loading: the arm lifts the speaker (housing and cap) into the open test box.
    const trayPoint = vec(d.points.tray);
    const boxPoint = vec(d.points.box);
    const chutePoint = vec(d.points.chute);
    const pickTiming = timing.pickPlace;
    const carryHousing = (point, yaw, swing) => {
      housing.position.copy(point);
      housing.rotation.set(0, yaw, swing, 'YZX');
    };
    queuePickPlace(this, {
      robot: arm,
      state: S.LOADING,
      name: 'speaker in test box',
      from: { point: trayPoint, yaw: 0, swing: 0 },
      to: { point: boxPoint, yaw: 0, swing: 0 },
      clearY,
      gap: grip.gap,
      openGap: grip.open,
      timing: pickTiming,
      status: { tested: 0, sorted: 0, testElapsed: 0 },
      carry: carryHousing,
      onPick: () => {
        root.attach(housing);
        this.loose.add(housing);
      },
    });
    queueToolMove(this, arm, { y: clearY }, S.LOADING, 'Gripper rising from test box', timing.riseBox, { robot: 'CLEAR', gripper: 'OPEN' });

    // ── Testing: the lid closes, the test runs, the result lamp lights and the lid opens.
    this.queue(S.TESTING, 'Sound test running', timing.test, { result: 'TESTING', lid: 'CLOSED' }, {
      onStart: () => {
        setLamp(materials.greenLamp, false);
        setLamp(materials.redLamp, false);
      },
      onUpdate: (progress) => {
        const t = progress * timing.test;
        testBox.setLid(1 - smoother(t / d.test.lidClose));
        this.status.testElapsed = Math.round(progress * d.test.length * 10) / 10;
      },
    });
    this.queue(S.TESTING, 'Result light shows green or red', timing.result, { tested: 1, lid: 'OPEN' }, {
      onStart: () => {
        this.status.result = reject ? 'FAILED' : 'GOOD';
        setLamp(reject ? materials.redLamp : materials.greenLamp, true, 1.2);
      },
      onUpdate: (progress) => testBox.setLid(smoother(progress)),
    });

    // ── Sorting: a good speaker back into its tray, a failed one onto the reject chute.
    if (!reject) {
      queuePickPlace(this, {
        robot: arm,
        state: S.SORTING,
        name: 'speaker back in tray',
        from: { point: boxPoint, yaw: 0, swing: 0 },
        to: { point: trayPoint, yaw: 0, swing: 0 },
        clearY,
        gap: grip.gap,
        openGap: grip.open,
        timing: pickTiming,
        status: { sorted: 1 },
        carry: carryHousing,
        onPlace: () => {
          // Back into the product at its fitted spot, then the test label (green).
          product.root.add(housing);
          housing.position.copy(partPoint('SpeakerHousing'));
          housing.rotation.set(0, 0, 0);
          this.loose.delete(housing);
          setTestResult(product, true);
          setStage(product, d.gives);
        },
      });
      queueToolMove(this, arm, { y: clearY }, S.SORTING, 'Gripper rising', timing.riseOut, { robot: 'CLEAR', gripper: 'OPEN' });
      queueToolMove(this, arm, d.arm.home, S.SORTING, 'Arm returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' });
    } else {
      let slot = 0;
      const grasp = new THREE.Vector3(0, d.housingCentre, 0);
      const offset = new THREE.Vector3();
      const euler = new THREE.Euler();
      const carryProduct = (point, yaw, swing) => {
        euler.set(0, yaw, swing, 'YZX');
        offset.copy(grasp).applyEuler(euler);
        product.root.position.copy(point).sub(offset);
        product.root.rotation.copy(euler);
      };
      queuePickPlace(this, {
        robot: arm,
        state: S.SORTING,
        name: 'speaker on reject chute',
        from: { point: boxPoint, yaw: 0, swing: 0 },
        to: { point: chutePoint, yaw: 0, swing: d.rejectSwing },
        clearY,
        gap: grip.gap,
        openGap: grip.open,
        timing: pickTiming,
        status: { sorted: 1 },
        carry: carryProduct,
        onPick: () => {
          this.rejectAlarm = true;
          // The tray stays on the belt; the speaker (the product) is what goes to the bin.
          tray = product.root.getObjectByName('SpeakerTray');
          root.attach(tray);
          this.loose.add(tray);
          product.root.rotation.set(0, 0, 0);
          product.root.position.copy(housing.position).sub(grasp);
          product.root.attach(housing);
          this.loose.delete(housing);
          setTestResult(product, false);
          setStage(product, d.gives);
        },
        onPlace: () => {
          slot = this.status.rejects;
          this.status.rejects += 1;
          this.status.rejected += 1;
        },
      });
      // The speaker slides down the chute and drops into the bin while the arm rises and goes home.
      const slideTime = timing.riseOut + timing.home;
      const slide = (seconds) => this.placeSliding(product, seconds / slideTime, slot);
      queueToolMove(this, arm, { y: clearY }, S.SORTING, 'Gripper rising', timing.riseOut, { robot: 'CLEAR', gripper: 'OPEN' }, (progress) => slide(progress * timing.riseOut));
      queueToolMove(this, arm, d.arm.home, S.SORTING, 'Arm returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' }, (progress) => slide(timing.riseOut + progress * timing.home));
    }

    // ── Output: the stop lowers, the pads open and the tray rides to the output point.
    this.queue(S.OUTPUT, 'Releasing tray', timing.release, { conveyor: 'STARTING' }, {
      onUpdate: (progress) => {
        trayStop.setBlade(1 - smoother(progress));
        trayStop.setPads(1 - smoother(progress));
      },
      onEnd: () => {
        this.rejectAlarm = false;
        if (reject) {
          // The failed speaker stays lying in the bin (disposed with the station at reset).
          product.root.userData.inBin = true;
        }
      },
    });
    ride(() => tray, d.workX, d.ports.output.at[0], S.OUTPUT, 'Tray moving to output belt', { conveyor: 'RUNNING' });
    this.queue(S.OUTPUT, `Tray ${unit} at the output`, 0, { conveyor: 'STOPPED' }, {
      onEnd: () => {
        this.status.cycles += 1;
        if (reject) {
          // The empty tray of a failed speaker leaves the station (removed: it is no product).
          this.loose.delete(tray);
          disposeTree(tray);
          this.status.completed += 1;
          this.status.unit = '—';
        } else {
          this.finished = product;
        }
      },
    });
  }

  /**
   * The failed speaker after release, `u` 0 → 1: it settles onto the slope, slides down to the
   * lower lip and drops into the bin. Moves `product.root` (origin at the housing's bottom centre).
   */
  placeSliding(product, u, slot = 0) {
    const d = this.definition;
    const { chute } = this.parts;
    const c = d.chute;
    const angle = chute.angle;
    const radius = 0.04;
    const tilt = Math.PI / 2 - angle; // housing axis along the slope, cap end uphill
    const centreOnSlope = (x) => new THREE.Vector3(x + chute.normal.x * radius, chute.surfaceAt(x) + chute.normal.y * radius, c.position[2]);
    const placed = new THREE.Vector3(...d.points.chute);
    const settled = centreOnSlope(d.points.chute[0]);
    const lip = centreOnSlope(c.lowX - 0.03);
    const binCentre = new THREE.Vector3(
      d.bin.position[0] + 0.02,
      d.bin.wall + radius + Math.floor(slot / 3) * 2 * radius,
      d.bin.position[2] + ((slot % 3) - 1) * 0.11,
    );
    let centre;
    let swing;
    if (u < 0.15) {
      const t = smoother(u / 0.15);
      centre = placed.clone().lerp(settled, t);
      swing = d.rejectSwing + (tilt - d.rejectSwing) * t;
    } else if (u < 0.7) {
      const t = (u - 0.15) / 0.55;
      centre = settled.clone().lerp(lip, t * t); // speeds up as it slides
      swing = tilt;
    } else {
      const t = Math.min(1, (u - 0.7) / 0.3);
      centre = lip.clone().lerp(binCentre, t);
      centre.y = lip.y + (binCentre.y - lip.y) * t * t; // falls
      centre.x = lip.x + (binCentre.x - lip.x) * t;
      swing = tilt + (d.rejectSwing - tilt) * smoother(t);
    }
    const offset = new THREE.Vector3(0, d.housingCentre, 0).applyEuler(new THREE.Euler(0, 0, swing, 'YZX'));
    product.root.position.copy(centre).sub(offset);
    product.root.rotation.set(0, 0, swing, 'YZX');
  }
}
