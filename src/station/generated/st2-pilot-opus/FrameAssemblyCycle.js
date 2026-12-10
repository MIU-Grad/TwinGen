// src/station/generated/st2-pilot-opus/FrameAssemblyCycle.js
import * as THREE from 'three';
import { StepSequencer } from '../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../kit/Motion.js';
import { queueDriveScrew, queuePickPlace } from '../../kit/PickPlace.js';
import { createKittedCarrier, poseFromTool, toolFromPose } from './Printer.js';
import { FRAME_ASSEMBLY, FRAME_STATES } from './FrameAssemblyDefinition.js';

/**
 * The station's process. `plan()` runs when the step queue is empty and queues one whole unit:
 * a carrier rises at the input lift and rides to the work position, the gantry installs and
 * screws the eight frame parts in build order, the carrier rides out and is lowered at the
 * output lift. Every visible change happens inside a step, so 1× and 10× look the same.
 */
export class FrameAssemblyCycle {
  constructor({ parts, onUpdate, definition = FRAME_ASSEMBLY }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.serial = 0;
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
    const { gantry, conveyor } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((item) => this.discard(item));
    gantry.setTool(this.definition.gantry.home);
    gantry.setGrip(this.definition.gantry.openGap);
    gantry.gripper.setHolding(false);
    gantry.screwdriver.set(0);
    gantry.screwdriver.showScrew(false);
    conveyor.stop?.set(0);
    conveyor.locator?.set(0);
    this.serial = 0;
    this.status = {
      state: FRAME_STATES.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      robot: 'HOME',
      gripper: 'OPEN',
      screwdriver: '—',
      installed: 0,
      total: this.definition.parts.length,
      screws: 0,
      screwTotal: this.definition.parts.reduce((sum, part) => sum + part.screws.length, 0),
      fastening: 'IDLE',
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

  /** Removes a carrier this cycle created. Its geometry and own materials are freed; shared materials are not. */
  discard(item) {
    item.removeFromParent();
    item.traverse((object) => object.geometry?.dispose());
    item.userData.dispose?.();
    this.items.delete(item);
  }

  plan() {
    this.planIntake();
    this.planWork();
    this.planOutput();
  }

  /** Conveyor move of a carrier along +X from x0 by `distance`, belts scrolled with it. */
  queueTravel(state, label, from, distance, status) {
    const { speed, ramp } = this.definition.conveyor;
    const duration = trapezoidDuration(distance, speed, ramp);
    this.queue(state, label, duration, status, {
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, distance, speed, ramp);
        const before = trapezoidTravel(previous * duration, distance, speed, ramp);
        this.unit.carrier.position.x = from + now;
        this.parts.conveyor.advance(now - before);
      },
    });
  }

  planIntake() {
    const { conveyor: belt, ports, timing } = this.definition;
    const { conveyor, materials, root } = this.parts;
    const S = FRAME_STATES.INFEED;
    this.queue(S, 'Carrier rising from return line', timing.rise, { conveyor: 'LIFT' }, {
      onStart: () => {
        this.serial += 1;
        const serial = `P1-${String(this.serial).padStart(4, '0')}`;
        this.unit = createKittedCarrier(materials, serial);
        this.unit.carrier.userData.dispose = this.unit.dispose;
        this.unit.carrier.position.set(ports.inX, belt.beltHeight - ports.returnDrop, 0);
        root.add(this.unit.carrier);
        this.items.add(this.unit.carrier);
        this.status.unit = serial;
      },
      onUpdate: (progress) => {
        this.unit.carrier.position.y = belt.beltHeight - ports.returnDrop * (1 - smoother(progress));
      },
    });
    this.queue(S, 'Stop raised · carrier indexing', timing.stop, { conveyor: 'STARTING' }, {
      onUpdate: (progress) => conveyor.stop?.set(smoother(progress)),
    });
    this.queueTravel(S, 'Carrier transport to work position', ports.inX, belt.stopX - ports.inX, { conveyor: 'RUNNING' });
    this.queue(S, 'Lift & locate carrier', timing.locate, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        conveyor.locator?.set(smoother(progress));
        this.unit.carrier.position.y = belt.beltHeight + (conveyor.locator?.lift ?? 0.008) * smoother(progress);
      },
    });
  }

  planWork() {
    const { timing } = this.definition;
    this.queue(FRAME_STATES.FRAME_ASSEMBLY, 'RFID read · build order P1 frame', timing.rfid, { installed: 0, screws: 0, fastening: 'IDLE' });
    this.definition.parts.forEach((part) => {
      this.queueInstall(part);
      if (part.screws.length) this.queueScrews(part);
      if (part.after) this.queueAdjust(part.after);
    });
    this.queue(FRAME_STATES.ADJUSTING, 'Frame squareness check · uprights 90°', timing.squareness, { fastening: 'DONE' });
    queueToolMove(this, this.parts.gantry, this.definition.gantry.home, FRAME_STATES.FRAME_ASSEMBLY, 'Gantry returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' });
  }

  /** Printer-space point → station space (the printer sits at its work origin while worked on). */
  toStation(point) {
    return new THREE.Vector3(...this.definition.printerOrigin).add(point);
  }

  queueInstall(def) {
    const { gantry } = this.parts;
    const origin = new THREE.Vector3(...this.definition.printerOrigin);
    const { start } = def;
    const from = { point: this.toStation(toolFromPose(def.grasp, start.at, start.yaw, start.swing)), yaw: start.yaw, swing: start.swing };
    const to = { point: this.toStation(toolFromPose(def.grasp, def.end, 0, 0)), yaw: 0, swing: 0 };
    const part = () => this.unit.parts[def.id].part;
    const carry = (point, yaw, swing) => poseFromTool(part(), def.grasp, point.clone().sub(origin), yaw, swing);
    const turns = def.turns ? this.definition.leadScrewTurns * Math.PI * 2 : 0;
    queuePickPlace(this, {
      robot: gantry,
      state: FRAME_STATES.FRAME_ASSEMBLY,
      name: def.label,
      from,
      to,
      clearY: origin.y + def.travel,
      gap: def.gap,
      openGap: this.definition.gantry.openGap,
      timing: this.definition.timing.pickPlace,
      carry,
      placeCarry: turns ? (point, yaw, swing, progress) => poseFromTool(part(), def.grasp, point.clone().sub(origin), yaw, swing, turns * smoother(progress)) : null,
      onPlace: () => {
        poseFromTool(part(), def.grasp, to.point.clone().sub(origin), 0, 0);
        this.status.installed += 1;
      },
    });
  }

  queueScrews(def) {
    const { gantry } = this.parts;
    const origin = new THREE.Vector3(...this.definition.printerOrigin);
    def.screws.forEach(([, at], i) => {
      const point = this.toStation(new THREE.Vector3(...def.end).add(new THREE.Vector3(...at)));
      queueDriveScrew(this, {
        gantry,
        point,
        centerX: origin.x,
        state: FRAME_STATES.FASTENING,
        label: `${def.name} ${i + 1}/${def.screws.length}`,
        onDriven: () => {
          this.unit.parts[def.id].screws[i].visible = true;
          this.status.screws += 1;
        },
      });
    });
  }

  queueAdjust(kind) {
    const { label, fastening } = this.definition.adjust[kind];
    this.queue(FRAME_STATES.ADJUSTING, label, this.definition.timing[kind], { fastening }, {
      onEnd: () => {
        if (kind === 'belt') this.unit.parts.Motor_Y.loop.visible = true;
      },
    });
  }

  planOutput() {
    const { conveyor: belt, ports, timing } = this.definition;
    const { conveyor } = this.parts;
    const S = FRAME_STATES.OUTPUT;
    this.queue(S, 'Releasing carrier', timing.release, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        const down = 1 - smoother(progress);
        conveyor.locator?.set(down);
        conveyor.stop?.set(down);
        this.unit.carrier.position.y = belt.beltHeight + (conveyor.locator?.lift ?? 0.008) * down;
      },
    });
    this.queueTravel(S, 'Transport to output port', belt.stopX, ports.outX - belt.stopX, { conveyor: 'RUNNING' });
    this.queue(S, 'Carrier lowering to return line', timing.lower, { conveyor: 'LIFT' }, {
      onUpdate: (progress) => {
        this.unit.carrier.position.y = belt.beltHeight - ports.returnDrop * smoother(progress);
      },
      onEnd: () => {
        this.discard(this.unit.carrier);
        this.status.completed += 1;
        this.status.unit = '—';
      },
    });
    this.queue(S, 'Cycle complete', 0, { conveyor: 'STOPPED' }, { onEnd: () => { this.status.cycles += 1; } });
  }
}
