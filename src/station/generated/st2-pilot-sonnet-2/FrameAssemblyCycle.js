// src/station/generated/st2-pilot-sonnet-2/FrameAssemblyCycle.js
import * as THREE from 'three';
import { StepSequencer } from '../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../kit/Motion.js';
import { queueDriveScrew, queuePickPlace } from '../../kit/PickPlace.js';
import { FRAME_ASSEMBLY, FRAME_STATES as S } from './FrameAssemblyDefinition.js';
import { createCarrier, createPrinter } from './PrinterProduct.js';

const rad = THREE.MathUtils.degToRad;

/**
 * The station's process, one carrier at a time: intake (alone: a new carrier rises from the return line),
 * eight parts installed in build order (six of them screwed), four adjustments, output.
 * `plan()` queues a whole unit; every visible change happens inside a step.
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
    this.serial = 0;
    gantry.setTool(this.definition.gantry.home);
    gantry.setGrip(this.definition.gantry.openGap);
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
      screwdriver: '—',
      installed: 0,
      total: this.definition.parts.length,
      screws: 0,
      screwTotal: this.definition.screwTotal,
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

  /** Removes an object this cycle created, freeing its geometry and the materials/textures made for it. */
  discard(item) {
    item.removeFromParent();
    item.traverse((object) => object.geometry?.dispose());
    (item.userData.own ?? []).forEach((resource) => resource.dispose());
    item.traverse((object) => (object.userData.own ?? []).forEach((resource) => resource.dispose()));
    this.items.delete(item);
  }

  plan() {
    const { definition: d } = this;
    const { conveyor, gantry } = this.parts;
    const { timing, conveyor: belt } = d;
    const beltY = belt.beltHeight + d.carrier.size[1] / 2;
    const lift = conveyor.locator.lift;
    this.serial += 1;
    const serial = `P1-${String(this.serial).padStart(4, '0')}`;
    const unit = { carrier: null, printer: null, parts: null, belt: null };
    const setCarrierY = (y) => { unit.carrier.position.y = y; };
    const distance = d.lifts.outputX - d.conveyor.stopX;
    const travelTime = trapezoidDuration(distance, belt.speed, belt.ramp);
    const travel = (progress) => trapezoidTravel(progress * travelTime, distance, belt.speed, belt.ramp);

    // ── intake ─────────────────────────────────────────────
    this.queue(S.INFEED, 'Carrier rising from return line', timing.rise, { conveyor: 'LIFT' }, {
      onStart: () => {
        unit.carrier = createCarrier(this.parts.materials, serial);
        const printer = createPrinter(this.parts.materials);
        unit.printer = printer.root;
        unit.parts = printer.parts;
        unit.belt = printer.belt;
        unit.printer.position.set(d.carrier.buildX, d.carrier.size[1] / 2, 0);
        unit.carrier.add(unit.printer);
        unit.carrier.position.set(d.lifts.inputX, beltY - d.lifts.drop, 0);
        this.parts.root.add(unit.carrier);
        this.items.add(unit.carrier);
        this.status.unit = serial;
        this.status.installed = 0;
        this.status.screws = 0;
        this.status.fastening = 'IDLE';
      },
      onUpdate: (progress) => setCarrierY(beltY - d.lifts.drop * (1 - smoother(progress))),
    });
    this.queue(S.INFEED, 'Stop raised · carrier indexing', timing.stopRaise, { conveyor: 'STARTING' }, {
      onUpdate: (progress) => conveyor.stop.set(smoother(progress)),
    });
    this.queue(S.INFEED, 'Carrier transport to work position', travelTime, { conveyor: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        unit.carrier.position.x = d.lifts.inputX + travel(progress);
        conveyor.advance(travel(progress) - travel(previous));
      },
    });
    this.queue(S.INFEED, 'Lift & locate carrier', timing.locate, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        conveyor.locator.set(smoother(progress));
        setCarrierY(beltY + lift * smoother(progress));
      },
    });

    // ── work ───────────────────────────────────────────────
    this.queue(S.FRAME_ASSEMBLY, 'RFID read · build order P1 frame', timing.rfid, { installed: 0, screws: 0, fastening: 'IDLE', robot: 'HOME' });
    d.parts.forEach((part) => {
      this.planPart(part, unit);
      if (part.screws.length) this.planScrews(part, unit);
      if (part.adjust) {
        this.queue(S.ADJUSTING, part.adjust.label, part.adjust.duration, { fastening: part.adjust.fastening }, {
          onEnd: () => { if (part.id === 'Motor_Y' && unit.belt) unit.belt.visible = true; },
        });
      }
    });
    this.queue(S.ADJUSTING, 'Frame squareness check · uprights 90°', timing.squareness, { fastening: 'DONE' });
    queueToolMove(this, gantry, d.gantry.home, S.FRAME_ASSEMBLY, 'Gantry returning home', timing.home, { robot: 'HOME', gripper: 'OPEN', screwdriver: '—' });

    // ── output ─────────────────────────────────────────────
    this.queue(S.OUTPUT, 'Releasing carrier', timing.release, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        conveyor.stop.set(1 - smoother(progress));
        conveyor.locator.set(1 - smoother(progress));
        setCarrierY(beltY + lift * (1 - smoother(progress)));
      },
    });
    this.queue(S.OUTPUT, 'Transport to output port', travelTime, { conveyor: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        unit.carrier.position.x = d.conveyor.stopX + travel(progress);
        conveyor.advance(travel(progress) - travel(previous));
      },
    });
    this.queue(S.OUTPUT, 'Carrier lowering to return line', timing.lower, { conveyor: 'LIFT' }, {
      onUpdate: (progress) => setCarrierY(beltY - d.lifts.drop * smoother(progress)),
      onEnd: () => {
        this.discard(unit.carrier);
        this.status.completed += 1;
        this.status.unit = '—';
      },
    });
    this.queue(S.OUTPUT, 'Cycle complete', 0, {}, { onEnd: () => { this.status.cycles += 1; } });
  }

  /** Station-frame point of a product-frame point (the printer stands at its work position while work is done). */
  productPoint(at) {
    const origin = this.definition.product.originAtWork;
    return new THREE.Vector3(origin[0] + at[0], origin[1] + at[1], origin[2] + at[2]);
  }

  /** Tool point for a part pose: pose.at + R(yaw, swing) · grasp, in the station frame. */
  toolPoint(part, pose) {
    const grasp = new THREE.Vector3(...part.grasp).applyEuler(new THREE.Euler(0, rad(pose.yaw ?? 0), rad(pose.swing ?? 0), 'YZX'));
    return this.productPoint(pose.at).add(grasp);
  }

  planPart(part, unit) {
    const { gantry } = this.parts;
    const d = this.definition;
    const object = () => unit.parts[part.id];
    const from = { point: this.toolPoint(part, part.start), yaw: rad(part.start.yaw), swing: rad(part.start.swing) };
    const end = { ...part.end, yaw: 0, swing: 0 };
    const to = { point: this.toolPoint(part, end), yaw: 0, swing: 0 };
    const grasp = new THREE.Vector3(...part.grasp);
    const euler = new THREE.Euler(0, 0, 0, 'YZX');
    const place = (point, yaw, swing, spin = 0) => {
      euler.set(0, yaw + spin, swing, 'YZX');
      const target = object();
      target.rotation.copy(euler);
      target.position.copy(point).sub(grasp.clone().applyEuler(new THREE.Euler(0, yaw, swing, 'YZX')));
    };
    const turns = part.turns ?? 0;
    queuePickPlace(this, {
      robot: gantry,
      state: S.FRAME_ASSEMBLY,
      name: part.placeName,
      from,
      to,
      clearY: d.product.originAtWork[1] + part.travelHeight,
      gap: part.gripWidth,
      openGap: d.gantry.openGap,
      timing: d.pickPlace,
      status: { conveyor: 'STOPPED' },
      onPick: () => this.parts.root.attach(object()),
      carry: (point, yaw, swing) => place(point, yaw, swing),
      placeCarry: turns
        ? (point, yaw, swing) => place(point, yaw, swing, Math.PI * 2 * turns * (1 - THREE.MathUtils.clamp((point.y - to.point.y) / part.turnDepth, 0, 1)))
        : undefined,
      onPlace: () => {
        unit.printer.attach(object());
        object().position.set(...part.end.at);
        object().rotation.set(0, 0, 0, 'YZX');
        this.status.installed += 1;
      },
    });
  }

  planScrews(part, unit) {
    const { gantry } = this.parts;
    const d = this.definition;
    part.screws.forEach((screw, index) => {
      const point = this.productPoint(part.end.at).add(new THREE.Vector3(...screw.at));
      queueDriveScrew(this, {
        gantry,
        point,
        centerX: d.product.originAtWork[0],
        state: S.FASTENING,
        label: `${part.name} ${index + 1}/${part.screws.length}`,
        timing: d.screw,
        status: { conveyor: 'STOPPED' },
        onDriven: () => {
          const head = unit.parts[part.id].children.find((child) => child.name === `Screw ${part.id} ${index + 1}`);
          if (head) head.visible = true;
          this.status.screws += 1;
        },
      });
    });
  }
}
