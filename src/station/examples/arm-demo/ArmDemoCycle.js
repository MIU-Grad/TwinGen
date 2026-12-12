import * as THREE from 'three';
import { StepSequencer } from '../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../kit/Motion.js';
import { queuePickPlace } from '../../kit/PickPlace.js';
import { createPart } from './ArmDemoEquipment.js';
import { ARM_DEMO, ARM_STATES } from './ArmDemoDefinition.js';

/**
 * The station's process. `plan()` is called whenever the step queue runs dry and queues one
 * machine cycle (or a tray swap). Every visible change happens inside a step's callbacks, so
 * the cycle looks the same at 1× and 10× speed.
 */
export class ArmDemoCycle {
  constructor({ parts, onUpdate, definition = ARM_DEMO }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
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
    const { arm, tray } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((item) => this.discard(item));
    arm.setTool(this.definition.arm.home);
    arm.setGrip(this.definition.grip.open);
    arm.gripper.setHolding(false);
    tray.root.position.z = this.definition.tray.center[1];
    this.status = {
      state: ARM_STATES.IDLE,
      step: 'Ready',
      conveyor: 'STOPPED',
      robot: 'HOME',
      gripper: 'OPEN',
      inTray: 0,
      traySize: this.definition.tray.columns * this.definition.tray.rows,
      placed: 0,
      trays: 0,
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
    const swapping = this.status.state === ARM_STATES.TRAY_SWAP;
    this.parts.stackLight.set(!this.running ? 'off' : swapping ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  /** Removes an object this cycle created. Its geometry is freed; shared materials are not. */
  discard(item) {
    item.removeFromParent();
    item.traverse((object) => object.geometry?.dispose());
    this.items.delete(item);
  }

  plan() {
    if (this.status.inTray >= this.status.traySize) this.planTraySwap();
    else this.planPart();
  }

  planPart() {
    const { part: partDef, conveyor: belt, grip, clearY, timing, placeYaw, arm: armDef } = this.definition;
    const { arm, tray, materials, root } = this.parts;
    const serial = this.status.placed + 1;
    const slot = this.status.inTray;
    const partY = belt.beltHeight + partDef.size[1] / 2;

    let part = null;
    const distance = partDef.pickX - partDef.spawnX;
    const duration = trapezoidDuration(distance, belt.speed, belt.ramp);
    this.queue(ARM_STATES.INFEED, `Part ${serial} to pick point`, duration, { conveyor: 'RUNNING' }, {
      onStart: () => {
        part = createPart(materials, partDef.size, serial);
        part.position.set(partDef.spawnX, partY, 0);
        root.add(part);
        this.items.add(part);
      },
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, distance, belt.speed, belt.ramp);
        const before = trapezoidTravel(previous * duration, distance, belt.speed, belt.ramp);
        part.position.x = partDef.spawnX + now;
        this.parts.conveyor.advance(now - before);
      },
    });

    // Slots fill row by row from the back; the part is set in turned a quarter turn.
    const { columns, rows, pitchX, pitchZ, center } = this.definition.tray;
    const slotX = center[0] + ((slot % columns) - (columns - 1) / 2) * pitchX;
    const slotZ = center[1] + (Math.floor(slot / columns) - (rows - 1) / 2) * pitchZ;
    const placeY = tray.root.position.y + tray.floorY + partDef.size[1] / 2;
    queuePickPlace(this, {
      robot: arm,
      state: ARM_STATES.PICKING,
      name: `part ${serial}`,
      from: { point: new THREE.Vector3(partDef.pickX, partY, 0), yaw: 0, swing: 0 },
      to: { point: new THREE.Vector3(slotX, placeY, slotZ), yaw: placeYaw, swing: 0 },
      clearY,
      gap: grip.gap,
      openGap: grip.open,
      timing,
      status: { conveyor: 'STOPPED' },
      // While held, the part follows the tool point every frame.
      carry: (point, yaw) => {
        part.position.copy(point);
        part.rotation.y = yaw;
      },
      onPlace: () => {
        tray.root.attach(part);
        this.status.inTray += 1;
        this.status.placed += 1;
      },
    });
    // The open fingers are still round the part: rise straight up before moving across.
    queueToolMove(this, arm, { y: clearY }, ARM_STATES.PICKING, 'Arm rising', timing.lift, { robot: 'RISE', gripper: 'OPEN' });
    queueToolMove(this, arm, armDef.home, ARM_STATES.PICKING, 'Arm returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' });
    this.queue(ARM_STATES.PICKING, 'Cycle complete', 0, {}, { onEnd: () => { this.status.cycles += 1; } });
  }

  /** The operator slides the full tray out towards the front and back in empty. */
  planTraySwap() {
    const { tray } = this.parts;
    const z0 = this.definition.tray.center[1];
    const out = this.definition.tray.swapZ;
    let emptied = false;
    this.queue(ARM_STATES.TRAY_SWAP, 'Swapping full tray', this.definition.timing.traySwap, { robot: 'HOME', conveyor: 'STOPPED' }, {
      onStart: () => { emptied = false; },
      onUpdate: (progress) => {
        if (progress >= 0.5 && !emptied) {
          emptied = true;
          this.items.forEach((item) => { if (item.parent === tray.root) this.discard(item); });
        }
        const there = progress < 0.5 ? smoother(progress * 2) : 1 - smoother(progress * 2 - 1);
        tray.root.position.z = z0 + out * there;
      },
      onEnd: () => {
        this.status.inTray = 0;
        this.status.trays += 1;
      },
    });
  }
}
