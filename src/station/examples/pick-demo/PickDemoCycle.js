import * as THREE from 'three';
import { StepSequencer } from '../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../kit/Motion.js';
import { queuePickPlace } from '../../kit/PickPlace.js';
import { productHandle, standAlonePorts } from '../../kit/Ports.js';
import { createPart } from './PickDemoEquipment.js';
import { PICK_DEMO, PICK_STATES } from './PickDemoDefinition.js';

/**
 * The station's process. `plan()` is called whenever the step queue runs dry and queues one
 * machine cycle (or a tote swap). Every visible change happens inside a step's callbacks, so
 * the cycle looks the same at 1× and 10× speed. Parts come in through the input port and a full
 * tote hands its parts on through the output port (kit Ports.js): alone, the input makes a new
 * part and the output removes what it gets.
 */
export class PickDemoCycle {
  constructor({ parts, onUpdate, definition = PICK_DEMO }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.ports = standAlonePorts({ make: (serial) => productHandle(createPart(this.parts.materials, this.definition.part.size, serial), { serial, stage: 'loose' }) });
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
    const { scara, tote } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((part) => part.dispose());
    this.items.clear();
    this.ports.reset();
    scara.setTool(this.definition.scara.home);
    scara.setGrip(this.definition.grip.open);
    scara.gripper.setHolding(false);
    tote.root.position.z = this.definition.tote.center[1];
    this.status = {
      state: PICK_STATES.IDLE,
      step: 'Ready',
      conveyor: 'STOPPED',
      robot: 'HOME',
      gripper: 'OPEN',
      inTote: 0,
      toteSize: this.definition.tote.columns * this.definition.tote.rows,
      picked: 0,
      totes: 0,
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
    const swapping = this.status.state === PICK_STATES.TOTE_SWAP;
    this.parts.stackLight.set(!this.running ? 'off' : swapping ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  plan() {
    if (this.status.inTote >= this.status.toteSize) this.planToteSwap();
    else this.planPart();
  }

  planPart() {
    const { part: partDef, conveyor: belt, grip, clearY, timing, scara: scaraDef } = this.definition;
    const { scara, tote, root } = this.parts;
    const product = this.ports.input.take();
    const { serial } = product;
    const slot = this.status.inTote;
    const partY = belt.beltHeight + partDef.size[1] / 2;

    let part = null;
    const distance = partDef.pickX - partDef.spawnX;
    const duration = trapezoidDuration(distance, belt.speed, belt.ramp);
    this.queue(PICK_STATES.INFEED, `Part ${serial} to pick point`, duration, { conveyor: 'RUNNING' }, {
      onStart: () => {
        part = product.root;
        part.position.set(partDef.spawnX, partY, 0);
        root.add(part);
        this.items.add(product);
      },
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, distance, belt.speed, belt.ramp);
        const before = trapezoidTravel(previous * duration, distance, belt.speed, belt.ramp);
        part.position.x = partDef.spawnX + now;
        this.parts.conveyor.advance(now - before);
      },
    });

    const { columns, pitch, center } = this.definition.tote;
    const slotX = center[0] + ((slot % columns) - (columns - 1) / 2) * pitch;
    const slotZ = center[1] + (Math.floor(slot / columns) - (columns - 1) / 2) * pitch;
    const placeY = tote.root.position.y + tote.floorY + partDef.size[1] / 2;
    queuePickPlace(this, {
      robot: scara,
      state: PICK_STATES.PICKING,
      name: `part ${serial}`,
      from: { point: new THREE.Vector3(partDef.pickX, partY, 0), yaw: 0, swing: 0 },
      to: { point: new THREE.Vector3(slotX, placeY, slotZ), yaw: 0, swing: 0 },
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
        tote.root.attach(part);
        this.status.inTote += 1;
        this.status.picked += 1;
      },
    });
    // The open fingers are still round the part: rise straight up before moving across.
    queueToolMove(this, scara, { y: clearY }, PICK_STATES.PICKING, 'SCARA rising', timing.lift, { robot: 'RISE', gripper: 'OPEN' });
    queueToolMove(this, scara, scaraDef.home, PICK_STATES.PICKING, 'SCARA returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' });
    this.queue(PICK_STATES.PICKING, 'Cycle complete', 0, {}, { onEnd: () => { this.status.cycles += 1; } });
  }

  /** The operator slides the full tote out towards the front and back in empty. */
  planToteSwap() {
    const { tote } = this.parts;
    const z0 = this.definition.tote.center[1];
    const out = this.definition.tote.swapZ;
    let emptied = false;
    this.queue(PICK_STATES.TOTE_SWAP, 'Swapping full tote', this.definition.timing.toteSwap, { robot: 'HOME', conveyor: 'STOPPED' }, {
      onStart: () => { emptied = false; },
      onUpdate: (progress) => {
        if (progress >= 0.5 && !emptied) {
          emptied = true;
          // The full tote's parts are handed on (alone, the output port removes them).
          this.items.forEach((part) => {
            if (part.root.parent !== tote.root) return;
            this.items.delete(part);
            this.ports.output.put(part);
          });
        }
        const there = progress < 0.5 ? smoother(progress * 2) : 1 - smoother(progress * 2 - 1);
        tote.root.position.z = z0 + out * there;
      },
      onEnd: () => {
        this.status.inTote = 0;
        this.status.totes += 1;
      },
    });
  }
}
