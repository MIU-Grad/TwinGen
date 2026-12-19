import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { disposeTree } from '../../../kit/Geometry.js';
import { queueToolMove, smoother } from '../../../kit/Motion.js';
import { queuePickPlace } from '../../../kit/PickPlace.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createFoilLid, createProduct, setStage } from '../product/index.js';
import { createCarrier } from './St2Equipment.js';
import { ST2, ST2_STATES as S } from './St2Definition.js';

const yawOnly = new THREE.Vector3();

/** ST2's process: takes a filled capsule, places and seals a foil lid, hands on a sealed one. */
export class St2Cycle {
  constructor({ parts, onUpdate, definition = ST2 }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.finished = null;
    this.lid = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'filled', serial }), waiting: 'Waiting for ST1' });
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
    const d = this.definition;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    if (this.lid) disposeTree(this.lid);
    this.lid = null;
    this.ports.reset?.();
    this.parts.scara.setTool(d.scara.home);
    this.parts.scara.setGrip(d.lid.gripWidth);
    this.parts.scara.gripper.setHolding(false);
    this.parts.press.setHead(0);
    this.parts.stop.set(0);
    this.parts.magazine.topLid.visible = true;
    this.status = {
      state: S.IDLE, step: 'Ready', unit: '—', conveyor: 'STOPPED', robot: 'HOME', gripper: 'OPEN', sealHead: 'UP',
      sealTemp: d.sealTemp, lids: 0, lidTotal: 1, completed: 0, faults: 0, rejects: 0, cycles: 0, speed: this.speed,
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
    this.parts.stackLight.set(!this.running ? 'off' : this.status.state === S.FAULT ? 'alarm' : waiting ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  plan() {
    if (this.finished) {
      if (!this.ports.output.ready()) {
        this.queue(S.HOLDING, 'Holding: the next belt is full', this.definition.timing.wait, { conveyor: 'STOPPED' });
        return;
      }
      const product = this.finished;
      this.queue(S.OUTPUT, `Capsule ${product.serial} handed on`, 0, {}, {
        onEnd: () => {
          this.finished = null;
          this.items.delete(product);
          this.ports.output.put(product);
          this.status.completed += 1;
          this.status.unit = '—';
        },
      });
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(S.WAITING, this.ports.input.waiting, this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.planUnit(product);
  }

  planUnit(product) {
    const d = this.definition;
    const { root, scara, stop, press, magazine, belt } = this.parts;
    const t = d.timing;
    const inX = d.ports.input.at[0];
    const outX = d.ports.output.at[0];
    const serial = String(product.serial).padStart(3, '0');
    const unit = `C-${serial}`;
    const moveCarrier = (from, to) => {
      let last = 0;
      return (progress) => {
        product.root.position.x = from + (to - from) * smoother(progress);
        belt.advance((to - from) * (smoother(progress) - last));
        last = smoother(progress);
      };
    };

    // 1 · locate: the carrier is indexed from the input port against the stop finger.
    const locate = moveCarrier(inX, 0);
    this.queue(S.INFEED, `Carrier located at stop (unit ${serial})`, t.locate, { conveyor: 'INDEXING', lids: 0, sealHead: 'UP', unit, robot: 'HOME', gripper: 'OPEN' }, {
      onStart: () => {
        root.attach(product.root);
        product.root.position.set(inX, d.workY, 0);
        product.root.rotation.set(0, 0, 0);
        if (!product.root.getObjectByName('PocketCarrier')) {
          const carrier = createCarrier(this.parts.materials);
          carrier.position.y = -d.carrier.size[1];
          product.root.add(carrier);
        }
        this.items.add(product);
        stop.set(1);
      },
      onUpdate: locate,
      onEnd: () => { product.root.position.x = 0; },
    });

    // 2 · the SCARA places a foil lid from the magazine on the capsule mouth.
    const grasp = new THREE.Vector3(...d.lid.grip);
    const topLid = magazine.topLid;
    const pickPoint = new THREE.Vector3(d.magazine.x, d.magazine.topLidY, d.magazine.z).add(grasp);
    const placePoint = new THREE.Vector3(0, d.workY + d.lid.endAt[1], 0).add(grasp);
    const clearY = d.workY + d.lid.travelHeight;
    queuePickPlace(this, {
      robot: scara,
      state: S.LID_PLACING,
      name: 'Foil lid',
      from: { point: pickPoint, yaw: 0, swing: 0 },
      to: { point: placePoint, yaw: 0, swing: 0 },
      clearY,
      gap: d.lid.gripWidth,
      openGap: d.lid.openGap,
      timing: t.pick,
      status: { conveyor: 'STOPPED' },
      onPick: () => {
        if (this.lid) disposeTree(this.lid);
        this.lid = createFoilLid('FoilLid');
        this.lid.position.copy(pickPoint).sub(grasp);
        root.add(this.lid);
        topLid.visible = false;
      },
      carry: (point, yaw) => {
        if (!this.lid) return;
        yawOnly.copy(point).sub(grasp);
        this.lid.position.copy(yawOnly);
        this.lid.rotation.set(0, yaw, 0);
        // The spring riser pushes the next lid up as soon as the first one has left.
        if (point.y > pickPoint.y + 0.004) topLid.visible = true;
      },
      onPlace: () => {
        if (this.lid) disposeTree(this.lid);
        this.lid = null;
        const placed = product.root.getObjectByName('FoilLid');
        if (placed) placed.visible = true;
        this.status.lids = 1;
      },
    });
    // 3 · rise straight up, then home.
    queueToolMove(this, scara, { y: clearY }, S.LID_PLACING, 'SCARA rising and returning home', t.retractRise, { robot: 'CLEAR', gripper: 'OPEN' });
    queueToolMove(this, scara, d.scara.home, S.LID_PLACING, 'SCARA rising and returning home', t.retractHome, { robot: 'HOME', gripper: 'OPEN' });

    // 4 · the seal head lowers, presses the lid rim, rises.
    const headMove = (from, to) => (progress) => press.setHead(from + (to - from) * smoother(progress));
    this.queue(S.SEALING, 'Heat-seal head lowering', t.lower, { sealHead: 'LOWERING', conveyor: 'STOPPED' }, { onUpdate: headMove(0, d.press.drop) });
    this.queue(S.SEALING, 'Heat-seal head pressing lid', t.press, { sealHead: 'PRESSING' }, {
      onStart: () => press.setHead(d.press.drop),
      onEnd: () => setStage(product, 'sealed'),
    });
    this.queue(S.SEALING, 'Heat-seal head raising', t.raise, { sealHead: 'RAISING' }, { onUpdate: headMove(d.press.drop, 0), onEnd: () => press.setHead(0) });

    // 5 · release: the stop lowers and the carrier goes to the output port.
    const release = moveCarrier(0, outX);
    this.queue(S.OUTPUT, 'Carrier released to belt', t.release, { conveyor: 'RUNNING', sealHead: 'UP' }, {
      onStart: () => stop.set(0),
      onUpdate: release,
      onEnd: () => { product.root.position.x = outX; this.finished = product; },
    });
    this.queue(S.OUTPUT, 'Cycle complete', 0, {}, { onEnd: () => { this.status.cycles += 1; } });
  }
}
