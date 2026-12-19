// src/station/generated/coffee-capsule-line-sonnet/st3/InspectionCycle.js
import * as THREE from 'three';
import { disposeTree } from '../../../kit/Geometry.js';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { queuePickPlace } from '../../../kit/PickPlace.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct, slotPoint } from '../product/index.js';
import { createBox, createCarrier } from './InspectionEquipment.js';
import { INSPECTION as D, INSPECTION_STATES as S } from './InspectionDefinition.js';

const lerp = THREE.MathUtils.lerp;
const slotOrigin = (index) => {
  const slot = slotPoint(index);
  return [D.boxTable.place[0] - slot.x, D.boxTable.place[1] - slot.z];
};

/**
 * ST3's process. `plan()` hands on a finished product, takes the next sealed capsule through
 * `ports.input` (or waits), and queues its whole work: carrier in, camera check, pick and place
 * (box or reject pad), gantry home with box indexing, reject push, carrier out, and for the tenth
 * capsule the box change. Accepted capsules go through `ports.output.put`; rejects are counted
 * in `status.rejects` and never put.
 */
export class InspectionCycle {
  constructor({ parts, onUpdate }) {
    this.parts = parts;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set(); // products in the station
    this.things = new Set(); // carriers, boxes
    this.finished = null;
    this.box = null;
    this.outfeedBox = null;
    this.blanks = D.magazine.blanks;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'sealed', serial }) });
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
    this.things.forEach((thing) => disposeTree(thing));
    this.things.clear();
    this.finished = null;
    this.box = null;
    this.outfeedBox = null;
    this.blanks = D.magazine.blanks;
    this.ports.reset?.();
    const { gantry, camera, setPusher, monitor } = this.parts;
    gantry.setTool(D.gantry.home);
    gantry.setGrip(D.capsule.open);
    gantry.gripper.setHolding(false);
    camera.setLight(false);
    setPusher(0);
    this.setStack();
    this.newBox();
    this.placeBox(0);
    this.status = {
      state: S.IDLE, step: 'Ready', unit: '—', conveyor: 'STOPPED', camera: '—', checked: 0, robot: 'HOME', gripper: 'OPEN',
      accepted: 0, rejects: 0, boxFill: 0, boxSize: D.boxSize, boxes: 0, faults: 0, completed: 0, cycles: 0, speed: this.speed,
    };
    this.verdict = { seal: '—', label: '—' };
    monitor.update({ unit: '—', camera: '—', seal: '—', label: '—' });
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    if (this.running) this.sequencer.advance(delta * this.speed);
    const waiting = [S.WAITING, S.HOLDING, S.BOX_CHANGE].includes(this.status.state);
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    this.parts.monitor.update({ unit: this.status.unit, camera: this.status.camera, seal: this.verdict.seal, label: this.verdict.label });
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  // ---- boxes -------------------------------------------------------------------------------

  setStack() {
    const { stack } = this.parts;
    stack.visible = this.blanks > 0;
    stack.scale.y = Math.max(0.01, this.blanks / D.magazine.blanks);
  }

  newBox() {
    this.box = createBox(this.parts.materials);
    this.box.count = 0;
    this.parts.root.add(this.box.root);
    this.things.add(this.box.root);
    this.box.root.position.y = D.boxTable.carriageTop;
  }

  /** Puts the carriage (and the box on it) so slot `index` is under the place point. */
  placeBox(index, amount = 1, from = index) {
    const [x1, z1] = slotOrigin(index);
    const [x0, z0] = slotOrigin(from);
    const x = lerp(x0, x1, amount);
    const z = lerp(z0, z1, amount);
    this.box.root.position.x = x;
    this.box.root.position.z = z;
    this.parts.carriage.position.set(x, 0.815, z);
  }

  // ---- planning ----------------------------------------------------------------------------

  plan() {
    if (this.finished) {
      if (!this.ports.output.ready()) {
        this.queue(S.HOLDING, 'Holding for the next place', D.timing.hold);
        return;
      }
      const product = this.finished;
      this.finished = null;
      this.queue(S.OUTPUT, 'Handing on', 0, {}, { onEnd: () => this.ports.output.put(product) });
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(S.WAITING, this.ports.input.waiting, D.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.planUnit(product);
  }

  planUnit(product) {
    const { gantry, camera, conveyor, root, monitor } = this.parts;
    const { serial } = product;
    const reject = typeof product.data?.reject === 'boolean' ? product.data.reject : serial % 100 === D.rejectSerial;
    const timing = D.timing;
    const slotIndex = this.box.count;
    const full = !reject && slotIndex + 1 >= D.boxSize;
    const grasp = new THREE.Vector3(...D.pick);
    const half = new THREE.Vector3(0, D.capsule.mid, 0);
    let carrier = null;
    let capsule = null;
    const box = this.box;
    const verdict = { seal: reject && serial % 2 === 0 ? 'BAD' : 'OK', label: reject && serial % 2 === 1 ? 'BAD' : 'OK' };

    // 1 · carrier and capsule move under the camera
    const distance = D.conveyor.distance;
    const move = trapezoidDuration(distance, D.conveyor.speed, D.conveyor.ramp);
    this.queue(S.INFEED, `Carrier ${serial} moving under the camera`, move, { conveyor: 'RUNNING', camera: '—', checked: 0, unit: serial, robot: 'HOME', gripper: 'OPEN' }, {
      onStart: () => {
        this.verdict = { seal: '—', label: '—' };
        carrier = createCarrier(this.parts.materials);
        carrier.position.set(D.ports.inputX, D.belt.height, 0);
        root.add(carrier);
        this.things.add(carrier);
        root.attach(product.root);
        product.root.position.set(D.ports.inputX, D.belt.carrierTop, 0);
        product.root.rotation.set(0, 0, 0);
        capsule = product.root.getObjectByName('Capsule');
        this.items.add(product);
      },
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * move, distance, D.conveyor.speed, D.conveyor.ramp);
        const before = trapezoidTravel(previous * move, distance, D.conveyor.speed, D.conveyor.ramp);
        carrier.position.x = D.ports.inputX + now;
        product.root.position.x = D.ports.inputX + now;
        conveyor.advance(now - before);
      },
    });

    // 2 · camera check
    this.queue(S.INSPECTING, 'Camera check · seal and label', timing.check, { conveyor: 'STOPPED' }, {
      onStart: () => camera.setLight(true),
      onEnd: () => {
        camera.setLight(false);
        this.verdict = verdict;
        this.status.camera = reject ? 'REJECT' : 'PASS';
        this.status.checked = 1;
      },
    });

    // 3 · pick and place
    const state = reject ? S.REJECTING : S.PACKING;
    const target = reject
      ? new THREE.Vector3(...D.reject.pad)
      : new THREE.Vector3(D.boxTable.place[0], D.boxTable.toolY, D.boxTable.place[1]);
    queuePickPlace(this, {
      robot: gantry,
      state,
      name: 'Capsule',
      from: { point: grasp, yaw: 0, swing: 0 },
      to: { point: target, yaw: 0, swing: 0 },
      clearY: D.clearY,
      gap: D.capsule.grip,
      openGap: D.capsule.open,
      timing,
      status: { conveyor: 'STOPPED', camera: reject ? 'REJECT' : 'PASS' },
      onPick: () => root.attach(capsule),
      carry: (point) => capsule.position.copy(point).sub(half),
      onPlace: () => {
        if (reject) return;
        box.root.attach(capsule);
        capsule.position.copy(slotPoint(slotIndex));
        capsule.rotation.set(0, 0, 0);
        box.count += 1;
        this.status.accepted += 1;
        this.status.boxFill = box.count;
      },
    });

    // 4 · gantry up and home; the carriage indexes the box
    queueToolMove(this, gantry, { y: D.clearY }, state, 'Gantry rising home', timing.rise, { robot: 'CLEAR', gripper: 'OPEN' });
    queueToolMove(this, gantry, D.gantry.home, S.PACKING, 'Gantry rising home · box indexing', timing.home, { robot: 'HOME', gripper: 'OPEN' }, (progress) => {
      if (!reject && !full) this.placeBox(slotIndex + 1, smoother(progress), slotIndex);
    });

    // 5 · reject push
    if (reject) this.planRejectPush(product, () => capsule);

    // 6 · carrier leaves
    this.queue(S.OUTPUT, 'Empty carrier leaving', move, { conveyor: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * move, distance, D.conveyor.speed, D.conveyor.ramp);
        const before = trapezoidTravel(previous * move, distance, D.conveyor.speed, D.conveyor.ramp);
        carrier.position.x = D.ports.workX + now;
        if (!reject) product.root.position.x = D.ports.workX + now;
        conveyor.advance(now - before);
      },
      onEnd: () => {
        disposeTree(carrier);
        this.things.delete(carrier);
        this.status.completed += 1;
        if (!reject) {
          this.items.delete(product);
          product.stage = 'packed';
          if (this.ports.output.ready()) this.ports.output.put(product);
          else this.finished = product;
        }
      },
    });

    // 7 · full box: close it, send it out, erect a new one
    if (full) this.planBoxChange();
    this.queue(S.OUTPUT, 'Cycle complete', 0, { conveyor: 'STOPPED' }, { onEnd: () => { this.status.cycles += 1; monitor.update({ unit: this.status.unit, camera: this.status.camera, seal: this.verdict.seal, label: this.verdict.label }); } });
  }

  planRejectPush(product, getCapsule) {
    const { setPusher } = this.parts;
    const r = D.reject;
    const [padX, , padZ] = r.pad;
    const slideDy = (0.85 - r.slideEnd[1]) / (r.padEnd - r.slideEnd[0]);
    let capsule = null;
    this.queue(S.REJECTING, 'Pusher sending capsule down reject chute', D.timing.push, { robot: 'HOME', gripper: 'OPEN' }, {
      onStart: () => { capsule = getCapsule(); },
      onUpdate: (p) => {
        const e = p < 0.3 ? smoother(p / 0.3) : p < 0.6 ? 1 - smoother((p - 0.3) / 0.3) : 0;
        setPusher(e);
        const face = r.headRetracted - r.stroke * e;
        const pushed = Math.min(padZ, face - 0.02);
        let z = pushed;
        let y = r.pad[1] - D.capsule.mid;
        if (p >= 0.3) {
          const t = Math.min(1, (p - 0.3) / 0.55);
          z = lerp(-0.485, r.slideEnd[0], t * t);
          y = z > r.padEnd ? y : 0.85 - (r.padEnd - z) * slideDy;
          if (p > 0.85) {
            const f = (p - 0.85) / 0.15;
            y = lerp(r.slideEnd[1], r.binFloor, f * f);
            z = r.slideEnd[0] - 0.06 * f;
          }
        }
        capsule.position.set(padX, y, z);
      },
      onEnd: () => {
        setPusher(0);
        product.root.attach(capsule);
        this.items.delete(product);
        product.dispose();
        this.status.rejects += 1;
      },
    });
  }

  /** The full box closes, is pushed onto the outfeed lane, and a new one is erected and slid onto the carriage. */
  planBoxChange() {
    const { root } = this.parts;
    const closing = this.box;
    let fresh = null;
    let previous = null;
    let released = false;
    const mag = D.magazine;
    this.queue(S.BOX_CHANGE, 'Closing full box and fetching a new one', D.timing.boxChange, { conveyor: 'STOPPED', robot: 'HOME', gripper: 'OPEN' }, {
      onUpdate: (p) => {
        closing.set(smoother(Math.min(1, p / 0.15)));
        if (p >= 0.25 && p < 0.4) {
          if (!released) {
            released = true;
            previous = this.outfeedBox;
            if (previous) { disposeTree(previous.root); this.things.delete(previous.root); }
          }
          const t = smoother((p - 0.25) / 0.15);
          const [x0, z0] = slotOrigin(D.boxSize - 1);
          closing.root.position.set(lerp(x0, D.outfeed.center[0], t), lerp(D.boxTable.carriageTop, D.outfeed.top, t), lerp(z0, D.outfeed.center[1], t));
        }
        if (p >= 0.4 && p < 0.55) {
          const [x0, z0] = slotOrigin(D.boxSize - 1);
          const [x1, z1] = slotOrigin(0);
          const t = smoother((p - 0.4) / 0.15);
          this.parts.carriage.position.set(lerp(x0, x1, t), 0.815, lerp(z0, z1, t));
        }
        if (p >= 0.45 && !fresh) {
          this.outfeedBox = closing;
          fresh = createBox(this.parts.materials);
          fresh.count = 0;
          root.add(fresh.root);
          this.things.add(fresh.root);
          this.blanks = Math.max(0, this.blanks - 1);
          this.setStack();
          fresh.set(0);
        }
        if (fresh) {
          const top = mag.plateTop + (this.blanks + 1) * mag.blankThickness;
          const e = smoother(Math.min(1, Math.max(0, (p - 0.45) / 0.25)));
          const s = smoother(Math.min(1, Math.max(0, (p - 0.7) / 0.3)));
          const [x1, z1] = slotOrigin(0);
          fresh.root.scale.set(lerp(1.15, 1, e), lerp(0.07, 1, e), lerp(1.45, 1, e));
          fresh.root.position.set(lerp(mag.center[0], x1, s), lerp(top, D.boxTable.carriageTop, e), lerp(mag.center[1], z1, s));
        }
      },
      onEnd: () => {
        this.box = fresh;
        this.placeBox(0);
        this.status.boxes += 1;
        this.status.boxFill = 0;
      },
    });
  }
}
