import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, queueToolMove, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { setLamp } from '../../../kit/Materials.js';
import { createProduct, setResult, setStage } from '../product/index.js';
import { OVEN, OVEN_STATES as S } from './OvenInspectionDefinition.js';

const SKID_ORIGIN = 0.15; // the product's origin is on the skid's top, 0.15 m above its underside

/**
 * The oven station's process, written around its ports (handbook 14.1): plan() hands on the
 * finished skid (or holds), takes the next one (or waits) and queues the unit's steps.
 */
export class OvenInspectionCycle {
  constructor({ parts, onUpdate }) {
    this.parts = parts;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.finished = null;
    this.glow = 0;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: OVEN.takes, serial }) });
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
    this.status.ovenTemp = OVEN.oven.temperature;
    this.emit();
  }

  reset() {
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    this.ports.reset?.();
    const { gantry, conveyor, sheet } = this.parts;
    gantry.setTool(OVEN.gantry.home);
    conveyor.stop.set(0);
    conveyor.locator.set(0);
    sheet.visible = false;
    this.glow = 0;
    this.applyGlow();
    this.showResult(null);
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      ovenTemp: 20,
      gantry: 'HOME',
      scanPasses: 0,
      scanTotal: 2,
      result: '—',
      completed: 0,
      passed: 0,
      failed: 0,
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
    const target = !this.running ? 0 : this.items.size > 0 ? 1 : 0.35;
    this.glow += (target - this.glow) * Math.min(1, delta * 2);
    this.applyGlow();
    const waiting = this.status.state === S.WAITING || this.status.state === S.HOLDING;
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  applyGlow() {
    const material = this.parts.materials.element;
    if (this.glow < 0.02) setLamp(material, false);
    else setLamp(material, true, 2.2 * this.glow);
  }

  showResult(result) {
    setLamp(this.parts.materials.lampGreen, result === 'pass', 2.4);
    setLamp(this.parts.materials.lampRed, result === 'fail', 2.4);
  }

  plan() {
    if (this.finished) {
      this.planHandOn();
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(S.WAITING, this.ports.input.waiting, OVEN.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.planBody(product);
  }

  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(S.HOLDING, 'Holding: the next belt is full', OVEN.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.queue(S.OUTPUT, `Skid ${this.finished.serial} handed on`, 0, {}, { onEnd: () => this.handOn(this.finished) });
  }

  handOn(product) {
    this.finished = null;
    this.items.delete(product);
    const passed = product.data.result === 'pass';
    this.status.completed += 1;
    this.status[passed ? 'passed' : 'failed'] += 1;
    this.status.cycles += 1;
    this.status.unit = '—';
    this.ports.output.put(product);
  }

  planBody(product) {
    const { ports, timing: T, travel, gantry: G } = OVEN;
    const { gantry, conveyor, sheet } = this.parts;
    const baseY = ports.input.at[1] + SKID_ORIGIN;
    const fail = product.serial % OVEN.failEvery === 0;
    const result = fail ? 'fail' : 'pass';
    const unit = `BODY-${String(product.serial).padStart(3, '0')}`;
    const lift = (amount) => { product.root.position.y = baseY + OVEN.skidLift * amount; conveyor.locator.set(amount); };

    // Intake: the skid is detected at the oven entry.
    this.queue(S.INFEED, 'Skid detected · oven entry opens', T.detect,
      { conveyor: 'STOPPED', result: '—', scanPasses: 0, gantry: 'HOME', unit }, {
        onStart: () => {
          this.parts.root.attach(product.root);
          product.root.position.set(ports.input.at[0], baseY, 0);
          product.root.rotation.set(0, 0, 0);
          this.items.add(product);
          this.showResult(null);
        },
      });

    // Through the oven at 0.17 m/s.
    const duration = trapezoidDuration(travel.distance, travel.speed, travel.ramp);
    this.queue(S.CURING, 'Body passing slowly through oven', duration, { conveyor: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, travel.distance, travel.speed, travel.ramp);
        const before = trapezoidTravel(previous * duration, travel.distance, travel.speed, travel.ramp);
        product.root.position.x = ports.input.at[0] + now;
        conveyor.advance(now - before);
      },
      onEnd: () => { product.root.position.x = ports.input.at[0] + travel.distance; },
    });

    // Lift and locate under the camera.
    this.queue(S.SCANNING, 'Lift & locate skid under camera', T.locate, { conveyor: 'STOPPED' }, {
      onStart: () => conveyor.stop.set(1),
      onUpdate: (progress) => lift(smoother(progress)),
      onEnd: () => lift(1),
    });

    const show = (visible) => () => { sheet.visible = visible; };
    const move = (label, to, seconds, status, onUpdate = null) => queueToolMove(this, gantry, to, S.SCANNING, label, seconds, status, onUpdate);
    const [z1, z2] = G.passZ;
    move('Camera moving to scan start', { x: G.x[0], y: G.scanY, z: z1 }, T.scanStart, { gantry: 'MOVING' });
    move('Scanning pass 1 · camera over body', { x: G.x[1], y: G.scanY, z: z1 }, T.pass, { gantry: 'SCANNING', scanPasses: 1 }, show(true));
    move('Camera stepping across', { x: G.x[1], y: G.scanY, z: z2 }, T.across, { gantry: 'MOVING' }, show(true));
    move('Scanning pass 2 · camera over body', { x: G.x[0], y: G.scanY, z: z2 }, T.pass, { gantry: 'SCANNING', scanPasses: 2 }, show(true));

    // Evaluate, then show the result.
    this.queue(S.RESULT, 'Evaluating scan', T.evaluate, { gantry: 'HOLD' }, { onStart: show(false) });
    const lightLabel = fail ? 'Result light red · FAIL' : 'Result light green · PASS';
    this.queue(S.RESULT, lightLabel, T.light, { result: fail ? 'FAIL' : 'PASS' }, {
      onStart: () => {
        setStage(product, OVEN.gives);
        setResult(product, result);
        product.data.result = result;
        this.showResult(result);
      },
    });
    move('Camera returning home', { ...G.home }, T.home, { gantry: 'MOVING' });

    // Release the skid and hand it to the outgoing belt.
    this.queue(S.OUTPUT, 'Releasing skid', T.release, { conveyor: 'STARTING', gantry: 'HOME' }, {
      onStart: () => { conveyor.stop.set(0); this.showResult(null); },
      onUpdate: (progress) => lift(1 - smoother(progress)),
      onEnd: () => lift(0),
    });
    const dx = ports.output.at[0] - (ports.input.at[0] + travel.distance);
    this.queue(S.OUTPUT, 'Skid handed to outgoing belt', T.handoff, { conveyor: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        const now = dx * smoother(progress);
        product.root.position.x = ports.input.at[0] + travel.distance + now;
        conveyor.advance(now - dx * smoother(previous));
      },
      onEnd: () => {
        product.root.position.x = ports.output.at[0];
        this.finished = product;
        if (this.ports.output.ready()) this.handOn(product);
      },
    });
  }
}
