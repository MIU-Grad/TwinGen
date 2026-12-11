import * as THREE from 'three';
import { StepSequencer } from '../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../kit/Motion.js';
import { queueDriveScrew, queuePickPlace } from '../../kit/PickPlace.js';
import { createWorkUnit } from './St2Equipment.js';
import { createScrewHead } from './St2Printer.js';
import { ST2, ST2_STATES as S } from './St2Definition.js';

const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);

/** The process of ST2: one unit per `plan()` (intake, eight installs with screws and adjustments, output). */
export class St2Cycle {
  constructor({ parts, onUpdate, definition = ST2 }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.unit = null;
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
    const { gantry, conveyor } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.discardUnit();
    gantry.setTool(this.definition.gantry.home);
    gantry.setGrip(this.definition.gantry.maxGap);
    gantry.gripper.setHolding(false);
    gantry.screwdriver.set(0);
    gantry.screwdriver.showScrew(false);
    conveyor.stop.set(0);
    conveyor.locator.set(0);
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      robot: 'HOME',
      gripper: 'OPEN',
      screwdriver: 'RETRACTED',
      installed: 0,
      total: this.definition.units.parts,
      screws: 0,
      screwTotal: this.definition.units.screws,
      fastening: 'IDLE',
      completed: 0,
      cycles: 0,
      speed: this.speed,
    };
    this.parts.stackLight.set('off');
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    if (this.running) this.sequencer.advance(delta * this.speed);
    this.parts.stackLight.set(this.running ? 'run' : 'off');
    this.parts.feedTube.update();
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  /** Removes the carrier with everything on it, including a part still in the gripper. */
  discardUnit() {
    if (!this.unit) return;
    const { root, parts, disposables } = this.unit;
    Object.values(parts).forEach((part) => part.removeFromParent());
    root.removeFromParent();
    [root, ...Object.values(parts)].forEach((object) => object.traverse((o) => o.geometry?.dispose()));
    disposables.forEach((material) => { material.map?.dispose(); material.dispose(); });
    this.unit = null;
  }

  plan() {
    this.planIntake();
    this.planWork();
    this.planOutput();
  }

  /** Carrier position along the conveyor, on the belt. */
  placeCarrier(x, lift = 0, drop = 0) {
    this.unit.root.position.set(x, this.definition.conveyor.beltHeight + this.definition.carrier.size[1] / 2 + lift - drop, 0);
  }

  planIntake() {
    const { conveyor: belt, carrier, timing } = this.definition;
    const { conveyor } = this.parts;
    const rise = { x: -1.6 };
    this.queue(S.INFEED, 'Carrier rising from return line', timing.rise, { conveyor: 'LIFT' }, {
      onStart: () => {
        const serial = `${this.definition.units.prefix}${String(this.status.completed + 1).padStart(4, '0')}`;
        this.unit = createWorkUnit(this.parts.materials, serial);
        this.parts.root.add(this.unit.root);
        this.status.unit = serial;
        this.placeCarrier(rise.x, 0, carrier.riseDepth);
      },
      onUpdate: (progress) => this.placeCarrier(rise.x, 0, carrier.riseDepth * (1 - smoother(progress))),
    });
    this.queue(S.INFEED, 'Stop raised · carrier indexing', timing.stop, { conveyor: 'STARTING' }, {
      onUpdate: (progress) => conveyor.stop.set(smoother(progress)),
    });
    const duration = trapezoidDuration(belt.travel, belt.speed, belt.ramp);
    this.queue(S.INFEED, 'Carrier transport to work position', duration, { conveyor: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, belt.travel, belt.speed, belt.ramp);
        const before = trapezoidTravel(previous * duration, belt.travel, belt.speed, belt.ramp);
        this.placeCarrier(rise.x + now);
        conveyor.advance(now - before);
      },
    });
    this.queue(S.INFEED, 'Lift & locate carrier', timing.locate, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        conveyor.locator.set(smoother(progress));
        this.placeCarrier(0, conveyor.locator.lift * smoother(progress));
      },
    });
  }

  planWork() {
    const { timing, parts, adjust, gantry: gantryDef } = this.definition;
    const { gantry } = this.parts;
    this.queue(S.FRAME_ASSEMBLY, 'RFID read · build order P1 frame', timing.rfid, { installed: 0, screws: 0, fastening: 'IDLE', robot: 'HOME', gripper: 'OPEN' });
    parts.forEach((def) => {
      this.planInstall(def);
      this.planScrews(def);
      const step = adjust.find((a) => a.key === def.after);
      if (step) this.planAdjust(step, timing[step.key]);
    });
    this.queue(S.ADJUSTING, 'Frame squareness check · uprights 90°', timing.squareness, { fastening: 'DONE' });
    queueToolMove(this, gantry, gantryDef.home, S.FRAME_ASSEMBLY, 'Gantry returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' });
  }

  /** Station-space position of a point given in printer space. */
  station(at) {
    const [ox, oy, oz] = this.definition.workOrigin;
    return new THREE.Vector3(ox + at[0], oy + at[1], oz + at[2]);
  }

  planInstall(def) {
    const { gantry } = this.parts;
    const grasp = new THREE.Vector3(...def.grasp);
    const pickQuaternion = new THREE.Quaternion().setFromAxisAngle(UP, def.yaw).multiply(new THREE.Quaternion().setFromAxisAngle(FORWARD, def.swing));
    const part = () => this.unit.parts[def.id];
    const quaternionOf = (yaw, swing) => new THREE.Quaternion().setFromAxisAngle(UP, yaw).multiply(new THREE.Quaternion().setFromAxisAngle(FORWARD, swing));
    queuePickPlace(this, {
      robot: gantry,
      state: S.FRAME_ASSEMBLY,
      name: def.step,
      from: { point: this.station(def.start).add(grasp.clone().applyQuaternion(pickQuaternion)), yaw: def.yaw, swing: def.swing },
      to: { point: this.station(def.end).add(grasp), yaw: 0, swing: 0 },
      clearY: this.definition.workOrigin[1] + def.travel,
      gap: def.grip,
      openGap: Math.min(def.grip + 0.02, this.definition.gantry.maxGap),
      timing: this.definition.pickPlace,
      carry: (point, yaw, swing) => {
        const q = quaternionOf(yaw, swing);
        part().quaternion.copy(q);
        part().position.copy(point).sub(grasp.clone().applyQuaternion(q));
      },
      // The lead screw turns `turns` times while it is lowered into its nut and coupler.
      placeCarry: def.turns ? (point, yaw, swing, progress) => {
        const q = quaternionOf(yaw, swing);
        part().position.copy(point).sub(grasp.clone().applyQuaternion(q));
        part().quaternion.copy(q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, def.turns * Math.PI * 2 * progress)));
      } : null,
      onPick: () => this.parts.root.attach(part()),
      onPlace: () => {
        this.unit.printer.attach(part());
        this.status.installed += 1;
      },
    });
  }

  planScrews(def) {
    def.screws.forEach((at, index) => {
      const target = [def.end[0] + at[0], def.end[1] + at[1], def.end[2] + at[2]];
      queueDriveScrew(this, {
        gantry: this.parts.gantry,
        point: this.station(target),
        centerX: this.definition.workOrigin[0],
        state: S.FASTENING,
        label: `${def.name} ${index + 1}/${def.screws.length}`,
        timing: this.definition.screwTiming,
        status: { robot: 'CLEAR', gripper: 'OPEN' },
        onDriven: () => {
          const head = createScrewHead(this.parts.materials, def.screwSize, this.status.screws + 1);
          head.position.set(...target);
          this.unit.printer.add(head);
          this.status.screws += 1;
        },
      });
    });
  }

  /** Belt, eccentric nuts and coupler set screws: a short hold with a visible result. */
  planAdjust(step, duration) {
    const { materials } = this.parts;
    this.queue(S.ADJUSTING, step.label, duration, { fastening: step.fastening, robot: 'HOME', gripper: 'OPEN' }, {
      onEnd: () => {
        const { printer, parts } = this.unit;
        if (step.key === 'belt') {
          const belt = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.003, 0.405), materials.beltRubber);
          belt.name = 'Y belt';
          belt.position.set(-0.084, 0.058, 0.0125);
          printer.add(belt);
        } else if (step.key === 'eccentrics') {
          [-1, 1].forEach((side) => {
            const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.004, 6), materials.safetyYellow);
            nut.name = 'Eccentric nut';
            nut.rotation.x = Math.PI / 2;
            nut.position.set(side * 0.185, 0.015, 0.0075);
            parts.XGantry.add(nut);
          });
        } else if (step.key === 'coupler') {
          const mark = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.003, 0.004), materials.emergency);
          mark.name = 'Torque mark';
          mark.position.set(0.0, 0.0315, 0.0105);
          parts.Motor_Z.add(mark);
        }
      },
    });
  }

  planOutput() {
    const { conveyor: belt, carrier, timing } = this.definition;
    const { conveyor } = this.parts;
    this.queue(S.OUTPUT, 'Releasing carrier', timing.release, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        conveyor.locator.set(1 - smoother(progress));
        conveyor.stop.set(1 - smoother(progress));
        this.placeCarrier(0, conveyor.locator.lift * (1 - smoother(progress)));
      },
    });
    const duration = trapezoidDuration(belt.travel, belt.speed, belt.ramp);
    this.queue(S.OUTPUT, 'Transport to output port', duration, { conveyor: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, belt.travel, belt.speed, belt.ramp);
        const before = trapezoidTravel(previous * duration, belt.travel, belt.speed, belt.ramp);
        this.placeCarrier(now);
        conveyor.advance(now - before);
      },
    });
    this.queue(S.OUTPUT, 'Carrier lowering to return line', timing.lower, { conveyor: 'LIFT' }, {
      onUpdate: (progress) => this.placeCarrier(belt.travel, 0, carrier.riseDepth * smoother(progress)),
      onEnd: () => {
        this.discardUnit();
        this.status.completed += 1;
        this.status.unit = '—';
        this.status.conveyor = 'STOPPED';
      },
    });
    this.queue(S.OUTPUT, 'Cycle complete', 0, {}, { onEnd: () => { this.status.cycles += 1; } });
  }
}
