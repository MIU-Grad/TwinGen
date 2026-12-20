import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { lerpTool, smoother, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { COATS, createProduct, setCoat, setStage } from '../product/index.js';
import { BOOTH, BOOTH_STATES as S } from './PaintBoothDefinition.js';

const COAT_ORDER = ['primer', 'base', 'clear'];
const { xMin, xMax, rows } = BOOTH.spray;
const SWEEP = xMax - xMin;
const DROP = rows[0] - rows[1];
const PATH_LENGTH = 3 * SWEEP + 2 * DROP;

/** Gun x, y along the zigzag (three sweeps, two drops at the ends) for progress 0..1. */
function zigzag(progress) {
  let d = THREE.MathUtils.clamp(progress, 0, 1) * PATH_LENGTH;
  for (let row = 0; row < 3; row += 1) {
    const forward = row % 2 === 0;
    if (d <= SWEEP || row === 2) {
      const f = Math.min(d, SWEEP) / SWEEP;
      return { x: forward ? xMin + f * SWEEP : xMax - f * SWEEP, y: rows[row] };
    }
    d -= SWEEP;
    if (d <= DROP) {
      return { x: forward ? xMax : xMin, y: rows[row] - d };
    }
    d -= DROP;
  }
  return { x: xMax, y: rows[2] };
}

/** Station process: skid in, three coats from two arms, skid out, written around its ports. */
export class PaintBoothCycle {
  constructor({ parts, onUpdate }) {
    this.parts = parts;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.finished = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'treated', serial }) });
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
    this.finished = null;
    this.ports.reset?.();
    Object.values(BOOTH.arms).forEach((a) => this.parts.arms[a.id === 'FrontArm' ? 'front' : 'rear'].robot.setTool(a.home));
    this.showCones(false);
    this.status = {
      state: S.IDLE, step: 'Ready', unit: '—', conveyor: 'STOPPED', arms: 'HOME', coat: 'NONE',
      coatsDone: 0, coatTotal: 3, completed: 0, cycles: 0, rejects: 0, speed: this.speed,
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

  showCones(on, color) {
    Object.values(this.parts.arms).forEach((a) => {
      a.cone.visible = on;
      if (color !== undefined) a.coneMat.color.setHex(color);
    });
  }

  plan() {
    if (this.finished) {
      const product = this.finished;
      if (!this.ports.output.ready()) {
        this.queue(S.HOLDING, 'Waiting for the next station', BOOTH.timing.hold, { conveyor: 'STOPPED' });
        return;
      }
      this.queue(S.OUTPUT, 'Handing the body on', 0, {}, {
        onEnd: () => {
          this.items.delete(product);
          this.finished = null;
          this.ports.output.put(product);
          this.status.completed += 1;
          this.status.cycles += 1;
          this.status.unit = '—';
        },
      });
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(S.WAITING, this.ports.input.waiting, BOOTH.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.planBody(product);
  }

  /** Moves both arms together through `targets(arm)` poses; `end` poses are optional per call. */
  queueArmMove(state, label, duration, status, target) {
    let starts = null;
    this.queue(state, label, duration, status, {
      onStart: () => {
        starts = Object.fromEntries(Object.entries(this.parts.arms).map(([key, a]) => [key, { ...a.robot.state }]));
      },
      onUpdate: (progress) => {
        const t = smoother(progress);
        Object.entries(this.parts.arms).forEach(([key, a]) => {
          const to = target(key);
          a.robot.setTool(lerpTool(starts[key], { ...to }, t));
        });
      },
    });
  }

  queueSpray(coatKey, index) {
    const coat = BOOTH.coats[coatKey];
    const to = (key) => {
      const home = BOOTH.arms[key].home;
      return { x: xMin, y: rows[0], z: home.z, yaw: home.yaw };
    };
    const { timing } = BOOTH;
    this.queueArmMove(coat.state, coat.move, timing.move, { conveyor: 'STOPPED', arms: 'MOVING', coat: coat.name, coatsDone: index }, to);
    const from = COATS[coat.from];
    const target = COATS[coat.coat];
    const colorFrom = new THREE.Color(from.color);
    const colorTo = new THREE.Color(target.color);
    this.queue(coat.state, coat.label, timing.spray, { arms: 'SPRAYING', coat: coat.name }, {
      onStart: () => this.showCones(true, coat.cone),
      onUpdate: (progress) => {
        const blend = Math.min(1, progress * 1.8);
        const pos = zigzag(progress);
        Object.entries(this.parts.arms).forEach(([key, a]) => {
          const home = BOOTH.arms[key].home;
          a.robot.setTool({ x: pos.x, y: pos.y, z: home.z, yaw: home.yaw });
        });
        // The whole body's colour blends over the pass (the product has no per-coat blend).
        const material = this.body?.data.bodyMaterial;
        if (material) {
          material.color.lerpColors(colorFrom, colorTo, blend);
          material.metalness = THREE.MathUtils.lerp(from.metalness, target.metalness, blend);
          material.roughness = THREE.MathUtils.lerp(from.roughness, target.roughness, blend);
          material.clearcoat = THREE.MathUtils.lerp(from.clearcoat, target.clearcoat, blend);
        }
      },
      onEnd: () => {
        this.showCones(false);
        if (this.body) setCoat(this.body, coat.coat);
        this.status.coatsDone = index + 1;
      },
    });
  }

  planBody(product) {
    const { timing, conveyor } = BOOTH;
    const travel = (progress) => Math.min(1, trapezoidTravel(progress * timing.skid, 1, conveyor.speed, conveyor.ramp));
    const move = (fromX, toX) => {
      let last = 0;
      return (progress) => {
        const t = travel(progress);
        product.root.position.x = fromX + (toX - fromX) * t;
        this.parts.conveyor.advance((t - last) * (toX - fromX));
        last = t;
      };
    };
    const moveIn = move(BOOTH.inputX, BOOTH.workX);
    this.queue(S.INFEED, 'Skid transport into booth', timing.skid, { conveyor: 'RUNNING', arms: 'HOME', coat: 'NONE', coatsDone: 0 }, {
      onStart: () => {
        this.parts.root.attach(product.root);
        product.root.position.set(BOOTH.inputX, BOOTH.skidTopHeight, 0);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
        this.body = product;
        this.status.unit = String(product.serial);
      },
      onUpdate: moveIn,
      onEnd: () => { product.root.position.x = BOOTH.workX; },
    });
    COAT_ORDER.forEach((key, index) => this.queueSpray(key, index));
    this.queueArmMove(S.CLEAR_COATING, 'Arms returning home', timing.home, { arms: 'HOME', coat: 'CLEAR COAT' }, (key) => BOOTH.arms[key].home);
    const moveOut = move(BOOTH.workX, BOOTH.outputX);
    this.queue(S.OUTPUT, 'Skid transport out of booth', timing.skid, { conveyor: 'RUNNING', coat: 'NONE' }, {
      onStart: () => setStage(product, 'painted'),
      onUpdate: moveOut,
      onEnd: () => {
        product.root.position.x = BOOTH.outputX;
        this.finished = product;
        this.status.conveyor = 'STOPPED';
      },
    });
  }
}
