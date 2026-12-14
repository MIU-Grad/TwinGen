import * as THREE from 'three';
import { StepSequencer } from '../../kit/StepSequencer.js';
import { smoother, trapezoidTravel } from '../../kit/Motion.js';
import { queuePickPlace } from '../../kit/PickPlace.js';
import { createBearing, createPallet, createPickSlotBearing } from './BearingPressEquipment.js';
import { BP, BP_STATES } from './BearingPressDefinition.js';

const S = BP_STATES;

/**
 * The station's process. `plan()` queues one whole machine cycle (20 s): pallet in, bearing
 * placed, press, pallet out. Every visible change happens in a step's callbacks.
 */
export class BearingPressCycle {
  constructor({ parts, onUpdate, definition = BP }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.serial = 0;
    this.slotBearing = null;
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
    const { arm, conveyor, press } = this.parts;
    this.running = false;
    this.sequencer.clear();
    [...this.items].forEach((item) => this.discard(item));
    this.serial = 0;
    conveyor.stop.set(0);
    conveyor.locator.set(0);
    press.ram.position.y = 0;
    arm.setTool(this.definition.arm.home);
    arm.setGrip(this.definition.arm.openGap);
    arm.gripper.setHolding(false);
    this.refillSlot();
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      robot: 'HOME',
      gripper: 'OPEN',
      press: 'RETRACTED',
      depth: 0,
      placed: 0,
      pressed: 0,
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
    this.parts.stackLight.set(this.running ? 'run' : 'off');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  /** Removes an object the cycle created; frees its own geometry and materials, never shared ones. */
  discard(item) {
    item.removeFromParent();
    item.traverse((object) => {
      if (object.geometry && !object.geometry.userData.shared) object.geometry.dispose();
      if (object.userData.ownMaterial) {
        object.material.map?.dispose();
        object.material.dispose();
      }
    });
    this.items.delete(item);
  }

  /** The tray is always full: a bearing sits in the pick slot unless the arm has it. */
  refillSlot() {
    if (this.slotBearing) return;
    this.slotBearing = createPickSlotBearing(this.parts.materials, 'Tray bearing 6');
    this.parts.tray.add(this.slotBearing);
  }

  plan() {
    const d = this.definition;
    const { materials, root, conveyor, arm, press } = this.parts;
    const c = d.conveyor;
    const st = d.steps;
    const serial = `BP-${String(this.serial + 1).padStart(4, '0')}`;
    const ctx = { pallet: null, product: null, bearing: null, depth: 0 };
    const home = d.arm.home;

    // --- intake -------------------------------------------------------------------------
    this.queue(S.INFEED, 'Stop raised · pallet indexing', st.stopRaise, { conveyor: 'STARTING' }, {
      onStart: () => {
        this.serial += 1;
        const { root: pallet, product } = createPallet(materials, serial);
        pallet.position.set(c.inX, c.beltHeight, 0);
        root.add(pallet);
        this.items.add(pallet);
        ctx.pallet = pallet;
        ctx.product = product;
        this.status.unit = serial;
        // The bearing waits in the tray's pick slot.
        if (this.slotBearing) {
          this.slotBearing.removeFromParent();
          this.slotBearing = null;
        }
        const bearing = createBearing(materials, 'Bearing');
        bearing.position.set(...d.tray.pick);
        root.add(bearing);
        this.items.add(bearing);
        ctx.bearing = bearing;
      },
      onUpdate: (progress) => conveyor.stop.set(smoother(progress)),
    });
    this.queueTravel('Pallet transport to work position', c.inX, st.palletIn, { conveyor: 'RUNNING' }, S.INFEED, ctx);
    this.queue(S.INFEED, 'Lift & locate pallet', st.locate, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => this.setLocated(ctx, smoother(progress)),
    });

    // --- work ---------------------------------------------------------------------------
    this.queue(S.PLACING, 'Pallet tag read · shaft present', st.rfid, { placed: 0, pressed: 0, depth: 0, press: 'RETRACTED' });
    const b = d.bearing;
    const tool = (at, y) => new THREE.Vector3(at[0], y, at[2]);
    queuePickPlace(this, {
      robot: arm,
      state: S.PLACING,
      name: 'Ball bearing',
      from: { point: new THREE.Vector3(...d.tray.pick), yaw: 0, swing: 0 },
      to: { point: tool([0, 0, 0], d.workY + b.release), yaw: 0, swing: 0 },
      clearY: d.workY + b.travelHeight,
      gap: b.gripWidth,
      openGap: d.arm.openGap,
      timing: d.timing,
      status: { conveyor: 'STOPPED' },
      carry: (point, yaw, swing) => {
        ctx.bearing.position.copy(point);
        ctx.bearing.rotation.set(0, yaw, swing, 'YZX');
      },
      onPlace: () => {
        ctx.product.attach(ctx.bearing);
        ctx.bearing.position.set(0, b.release, 0);
        ctx.bearing.rotation.set(0, 0, 0);
        this.status.placed = 1;
        this.refillSlot();
      },
    });
    this.queueArmHome(home);

    const sleeveDown = (y) => { press.ram.position.y = -y; };
    this.queue(S.PRESSING, 'Press ram descending', st.pressDown, { press: 'DESCENDING' }, {
      onUpdate: (progress) => sleeveDown(d.press.descend * smoother(progress)),
      onEnd: () => sleeveDown(d.press.descend),
    });
    this.queue(S.PRESSING, 'Pressing bearing down 40 mm', st.pressing, { press: 'PRESSING' }, {
      onUpdate: (progress) => {
        sleeveDown(d.press.descend + b.travel * progress);
        ctx.bearing.position.y = b.release - b.travel * progress;
        this.status.depth = Math.round(b.travel * 1000 * progress);
      },
      onEnd: () => {
        sleeveDown(d.press.stroke);
        ctx.bearing.position.y = b.seat;
        this.status.depth = 40;
      },
    });
    this.queue(S.PRESSING, 'Holding pressure', st.hold, { press: 'HOLDING', pressed: 1 });
    this.queue(S.PRESSING, 'Press ram retracting', st.retract, { press: 'RETRACTING' }, {
      onUpdate: (progress) => sleeveDown(d.press.stroke * (1 - smoother(progress))),
      onEnd: () => sleeveDown(0),
    });
    this.queue(S.PRESSING, 'Seat check · bearing 40 mm down', st.seatCheck, { press: 'RETRACTED' });

    // --- output -------------------------------------------------------------------------
    this.queue(S.OUTPUT, 'Releasing pallet', st.release, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        this.setLocated(ctx, 1 - smoother(progress));
        conveyor.stop.set(1 - smoother(progress));
      },
    });
    this.queueTravel('Transport to output port', 0, st.palletOut, { conveyor: 'RUNNING' }, S.OUTPUT, ctx, () => {
      this.discard(ctx.pallet);
      this.items.delete(ctx.bearing);
      this.status.unit = '—';
      this.status.completed += 1;
    });
    this.queue(S.OUTPUT, 'Cycle complete', 0, { conveyor: 'STOPPED' }, { onEnd: () => { this.status.cycles += 1; } });
  }

  /** Raises or lowers the located pallet together with the locate plate. */
  setLocated(ctx, amount) {
    const { conveyor } = this.parts;
    conveyor.locator.set(amount);
    ctx.pallet.position.y = this.definition.conveyor.beltHeight + (conveyor.locator.lift ?? this.definition.conveyor.lift) * amount;
  }

  /** Pallet travel of 1.6 m along the belt with the kit's trapezoid profile. */
  queueTravel(label, fromX, duration, status, state, ctx, onEnd = null) {
    const c = this.definition.conveyor;
    const travel = (progress) => trapezoidTravel(progress * duration, c.travel, c.speed, c.ramp);
    this.queue(state, label, duration, status, {
      onUpdate: (progress, previous) => {
        ctx.pallet.position.x = fromX + travel(progress);
        this.parts.conveyor.advance(travel(progress) - travel(previous));
      },
      onEnd: () => {
        ctx.pallet.position.x = fromX + c.travel;
        onEnd?.();
      },
    });
  }

  /** The arm rises straight up off the placed bearing, then goes home outside the press zone. */
  queueArmHome(home) {
    const { arm } = this.parts;
    const clearY = this.definition.workY + this.definition.bearing.travelHeight;
    let from = null;
    this.queue(S.PLACING, 'Arm moving to home outside the press zone', this.definition.steps.armHome, { robot: 'HOME', gripper: 'OPEN' }, {
      onStart: () => { from = arm.toolPoint().clone(); },
      onUpdate: (progress) => {
        if (progress < 0.25) {
          arm.setTool({ x: from.x, y: from.y + (clearY - from.y) * smoother(progress / 0.25), z: from.z, yaw: 0 });
        } else {
          const t = smoother((progress - 0.25) / 0.75);
          arm.setTool({ x: from.x + (home.x - from.x) * t, y: clearY + (home.y - clearY) * t, z: from.z + (home.z - from.z) * t, yaw: 0 });
        }
      },
      onEnd: () => arm.setTool(home),
    });
  }
}
