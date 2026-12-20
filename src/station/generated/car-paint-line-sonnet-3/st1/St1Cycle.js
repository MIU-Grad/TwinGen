import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { addMesh, disposeTree } from '../../../kit/Geometry.js';
import { createProduct, setCoat, setStage, setWetness } from '../product/index.js';
import { ST1, ST1_STATES as S } from './St1Definition.js';

const DROP_GEOMETRY = new THREE.SphereGeometry(ST1.drip.radius, 8, 6);
DROP_GEOMETRY.userData.shared = true;

const lerp = (a, b, t) => a + (b - a) * t;
const serialText = (serial) => `BODY-${String(serial).padStart(4, '0')}`;

export class PretreatmentCycle {
  constructor({ parts, onUpdate }) {
    this.parts = parts;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.drops = new Set();
    this.finished = null;
    this.carried = null;
    this.pose = { z: 0, y: ST1.hoist.frameHome };
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: ST1.takes, serial }) });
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
    this.clearDrops();
    this.finished = null;
    this.carried = null;
    this.submerged = false;
    this.ports.reset?.();
    this.setPose(0, ST1.hoist.frameHome);
    this.status = {
      state: S.IDLE, step: 'Ready', unit: '—', conveyor: 'STOPPED', hoist: 'HOME', body: '—',
      dipped: 0, completed: 0, cycles: 0, rejects: 0, speed: this.speed,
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
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  /** Moves the hoist (bridge z, frame height) and whatever hangs on its hooks. */
  setPose(z, y) {
    this.pose = { z, y };
    this.parts.hoist.setPose(z, y);
    if (this.carried) this.carried.root.position.set(ST1.workX, y - ST1.hoist.skidOffset, z);
  }

  clearDrops() {
    this.drops.forEach((drop) => disposeTree(drop.mesh));
    this.drops.clear();
  }

  plan() {
    if (this.finished) {
      if (!this.ports.output.ready()) {
        this.queue(S.HOLDING, 'Holding: the next belt is full', ST1.timing.wait, { conveyor: 'STOPPED' });
        return;
      }
      const product = this.finished;
      this.queue(S.OUTPUT, `Body ${serialText(product.serial)} handed on`, 0, {}, {
        onEnd: () => {
          this.finished = null;
          this.items.delete(product);
          this.ports.output.put(product);
          this.status.completed += 1;
        },
      });
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(S.WAITING, this.ports.input.waiting, ST1.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.planUnit(product);
  }

  planUnit(product) {
    const { timing: t, belt, ports } = ST1;
    const { conveyor } = this.parts;
    const beltY = belt.height + ST1.skidThickness;
    const inX = ports.input.at[0];
    const outX = ports.output.at[0];

    const ride = (from, to, label, duration) => {
      const distance = to - from;
      this.queue(label.state, label.text, duration, label.status, {
        onUpdate: (progress, previous) => {
          const now = trapezoidTravel(progress * duration, distance, belt.speed, belt.ramp);
          const before = trapezoidTravel(previous * duration, distance, belt.speed, belt.ramp);
          product.root.position.x = from + now;
          conveyor.advance(now - before);
        },
      });
    };
    const move = (state, label, duration, status, to, extra = {}) => {
      let from = null;
      this.queue(state, label, duration, status, {
        onStart: () => { from = { ...this.pose }; extra.onStart?.(); },
        onUpdate: (progress, previous) => {
          const e = smoother(progress);
          this.setPose(lerp(from.z, to.z ?? from.z, e), lerp(from.y, to.y ?? from.y, e));
          extra.onUpdate?.(progress, previous);
        },
        onEnd: () => { this.setPose(to.z ?? from.z, to.y ?? from.y); extra.onEnd?.(); },
      });
    };
    const body = ST1.hoist;
    const unit = serialText(product.serial);

    // In: the skid joins the station at the input point.
    this.queue(S.INFEED, `Body ${unit} in`, 0, { unit, dipped: 0 }, {
      onEnd: () => {
        this.parts.root.attach(product.root);
        product.root.position.set(inX, ports.input.at[1] + ST1.skidThickness, 0);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
    });
    ride(inX, ST1.workX, { state: S.INFEED, text: 'Skid transport to pick position', status: { conveyor: 'RUNNING', body: 'ON CONVEYOR', dipped: 0 } }, t.skidIn);
    this.queue(S.INFEED, 'Skid stopped at pick position', t.skidStop, { conveyor: 'STOPPED' });

    move(S.HOISTING, 'Hoist lowering to skid', t.lower, { hoist: 'LOWERING' }, { y: body.frameHooked + 0.03 });
    move(S.HOISTING, 'Hooks engaging skid', t.engage, { hoist: 'HOOKING' }, { y: body.frameHooked }, { onEnd: () => { this.carried = product; } });
    move(S.HOISTING, 'Lifting body from conveyor', t.lift, { hoist: 'LIFTING', body: 'LIFTED' }, { y: body.frameHome });
    move(S.HOISTING, 'Hoist travelling over tank', t.toTank, { hoist: 'MOVING' }, { z: body.tankZ });

    move(S.DIPPING, 'Lowering body into tank', t.dipLower, { hoist: 'LOWERING', body: 'SUBMERGED' }, { y: body.frameBottom }, {
      onUpdate: () => {
        const top = product.root.position.y + 1.4;
        if (!this.submerged && top <= ST1.tank.solutionTop) {
          this.submerged = true;
          setCoat(product, 'treated');
          setWetness(product, 1);
        }
      },
    });
    this.queue(S.DIPPING, 'Holding body in solution', t.hold, { hoist: 'HOLDING', body: 'SUBMERGED', dipped: 1 });
    move(S.DIPPING, 'Raising body from tank', t.dipRaise, { hoist: 'LIFTING', body: 'LIFTED' }, { y: body.frameHome });

    let spawned = 0;
    this.queue(S.DRIPPING, 'Dripping over tank', t.drip, { hoist: 'HOLDING', body: 'DRIPPING' }, {
      onUpdate: (progress, previous) => {
        const dt = (progress - previous) * t.drip;
        setWetness(product, 1 - progress);
        this.stepDrops(dt);
        const spawnUntil = (t.drip - ST1.drip.life) * ST1.drip.rate;
        const target = Math.min(Math.floor(progress * t.drip * ST1.drip.rate), Math.floor(spawnUntil));
        while (spawned < target && this.drops.size < ST1.drip.max) { spawned += 1; this.spawnDrop(spawned, product); }
        spawned = Math.max(spawned, target);
      },
      onEnd: () => { this.stepDrops(1); this.clearDrops(); setWetness(product, 0); },
    });

    move(S.HOISTING, 'Hoist travelling back to conveyor', t.fromTank, { hoist: 'MOVING' }, { z: 0 });
    move(S.HOISTING, 'Lowering body onto conveyor', t.lowerBack, { hoist: 'LOWERING' }, { y: body.frameHooked });
    this.queue(S.HOISTING, 'Hooks releasing skid', t.release, { hoist: 'RELEASING', body: 'ON CONVEYOR' }, {
      onStart: () => {
        this.carried = null;
        product.root.position.set(ST1.workX, beltY, 0);
      },
      onUpdate: (progress) => this.setPose(0, body.frameHooked + 0.03 * smoother(progress)),
    });
    move(S.HOISTING, 'Hoist rising to home', t.home, { hoist: 'RISING' }, { y: body.frameHome }, { onEnd: () => { this.status.hoist = 'HOME'; } });

    this.queue(S.OUTPUT, 'Conveyor releasing skid', t.skidRelease, { conveyor: 'STARTING', hoist: 'HOME' });
    ride(ST1.workX, outX, { state: S.OUTPUT, text: 'Skid transport to output port', status: { conveyor: 'RUNNING' } }, t.skidOut);
    this.queue(S.OUTPUT, `Body ${unit} at the output`, 0, { conveyor: 'STOPPED' }, {
      onEnd: () => {
        setStage(product, ST1.gives);
        product.root.position.y = beltY;
        this.finished = product;
        this.status.cycles += 1;
      },
    });
  }

  spawnDrop(index, product) {
    const x = ((index * 0.618034) % 1 - 0.5) * 4.4;
    const edge = index % 3 === 0;
    const zr = ((index * 0.371) % 1 - 0.5) * 1.8;
    const z = edge ? (index % 2 ? 0.93 : -0.93) : zr;
    const underside = product.root.position.y - ST1.skidThickness;
    const mesh = addMesh(this.parts.root, DROP_GEOMETRY, this.parts.materials.drop, `Drip drop ${index}`, [x, underside - 0.03, ST1.tank.center[1] + z], { castShadow: false });
    this.drops.add({ mesh, age: 0, y0: underside - 0.03 });
  }

  stepDrops(dt) {
    this.drops.forEach((drop) => {
      drop.age += dt;
      if (drop.age >= ST1.drip.life) {
        disposeTree(drop.mesh);
        this.drops.delete(drop);
        return;
      }
      const f = drop.age / ST1.drip.life;
      drop.mesh.position.y = drop.y0 - (drop.y0 - ST1.tank.solutionTop) * f * f;
    });
  }
}
