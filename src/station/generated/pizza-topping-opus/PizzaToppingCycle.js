// src/station/generated/pizza-topping-opus/PizzaToppingCycle.js
import { StepSequencer } from '../../kit/StepSequencer.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../kit/Motion.js';
import { disposeTree } from '../../kit/Geometry.js';
import { createCheese, createPizzaBase, createSauce, setCheeseFrom, setSauceProgress } from './PizzaProduct.js';
import { PIZZA_STATES, PIZZA_TOPPING } from './PizzaToppingDefinition.js';

const serialText = (serial) => `PZ-${String(serial).padStart(4, '0')}`;

/**
 * The station's process. One pizza at a time: `plan()` queues the whole cycle of the next
 * base (infeed, sauce spiral, head return, cheese curtain, camera check, then out or reject).
 * Every visible change happens inside a step's callbacks, computed from the step's progress.
 */
export class PizzaToppingCycle {
  constructor({ parts, onUpdate, definition = PIZZA_TOPPING }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.binPizzas = [];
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

  /** What kit recipes call to add a step. */
  queue(state, label, duration, status = {}, callbacks = {}) {
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  start() {
    this.running = true;
    this.emit();
  }

  reset() {
    const { head, dispenser, camera, pusher } = this.parts;
    this.running = false;
    this.sequencer.clear();
    [...this.items].forEach((item) => this.discard(item));
    this.binPizzas = [];
    this.serial = 0;
    this.rejecting = false;
    this.lastResult = '—';
    this.lastUnit = '—';
    head.setNozzle(0, 0);
    head.setStream(false);
    dispenser.setCurtain(false, 0);
    dispenser.drum.rotation.z = 0;
    camera.setRing(false);
    camera.setResult(null);
    pusher.setPaddle(this.definition.pusher.restZ);
    this.status = {
      state: PIZZA_STATES.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      sauceHead: 'HOME',
      dispenser: 'OFF',
      camera: 'IDLE',
      coverage: '—',
      sauceGrams: 0,
      cheeseGrams: 0,
      completed: 0,
      passed: 0,
      rejects: 0,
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
    this.parts.stackLight.set(!this.running ? 'off' : this.rejecting ? 'alarm' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  discard(item) {
    disposeTree(item);
    this.items.delete(item);
  }

  /** Moves the pizza along the belt by a trapezoid move, and the belt with it. */
  queueBeltMove(state, label, from, distance, status, callbacks = {}) {
    const { speed, ramp } = this.definition.belt;
    const duration = trapezoidDuration(distance, speed, ramp);
    this.queue(state, label, duration, status, {
      onStart: callbacks.onStart,
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, distance, speed, ramp);
        const before = trapezoidTravel(previous * duration, distance, speed, ramp);
        this.pizza.position.x = from + now;
        this.parts.belt.advance(now - before);
        callbacks.onUpdate?.(progress, from + now, duration);
      },
      onEnd: callbacks.onEnd,
    });
  }

  plan() {
    const d = this.definition;
    const p = d.pizza;
    const t = d.timing;
    const { head, dispenser, camera, root, materials } = this.parts;
    this.serial += 1;
    const serial = this.serial;
    const unit = serialText(serial);
    const fails = serial % 50 === 2;
    const coverage = fails ? d.quality.failCoverage : 94 + ((serial * 7) % 6);

    // 1 · base-in: a new bare base appears at the input port and rides to the sauce head.
    this.queueBeltMove(PIZZA_STATES.INFEED, 'Base arriving to sauce head', p.inputX, p.workX - p.inputX,
      { conveyor: 'RUNNING', camera: 'IDLE', sauceGrams: 0, cheeseGrams: 0, unit }, {
        onStart: () => {
          this.pizza = createPizzaBase(materials, serial);
          this.pizza.position.set(p.inputX, d.belt.top, 0);
          root.add(this.pizza);
          this.items.add(this.pizza);
          camera.setResult(null);
        },
      });

    // 2 · sauce spiral: 5 turns outward to 0.13 m at a steady turn rate; the red layer grows with it.
    const { radius, turns, grams } = p.sauce;
    let sauce = null;
    this.queue(PIZZA_STATES.SAUCING, 'Spiralling sauce onto base', t.spiral, { conveyor: 'STOPPED', sauceHead: 'SPIRALLING' }, {
      onStart: () => {
        sauce = createSauce(materials);
        this.pizza.add(sauce);
        head.setStream(true);
      },
      onUpdate: (progress) => {
        const theta = progress * turns * Math.PI * 2;
        const r = radius * progress;
        head.setNozzle(this.pizza.position.x + r * Math.cos(theta), r * Math.sin(theta));
        setSauceProgress(sauce, progress);
        this.status.sauceGrams = Math.round(grams * progress);
      },
      onEnd: () => {
        head.setStream(false);
        this.status.sauceGrams = grams;
      },
    });

    // 3 · head back to the centre.
    let startX = 0;
    let startZ = 0;
    this.queue(PIZZA_STATES.SAUCING, 'Sauce head returning to centre', t.sauceReturn, { sauceHead: 'RETURNING' }, {
      onStart: () => {
        startX = radius * Math.cos(turns * Math.PI * 2);
        startZ = radius * Math.sin(turns * Math.PI * 2);
      },
      onUpdate: (progress) => {
        const k = 1 - smoother(progress);
        head.setNozzle(startX * k, startZ * k);
      },
    });

    // 4 · cheese curtain: the layer appears strip by strip from the leading (+X) edge.
    let cheese = null;
    const curtainX = p.curtainX;
    const half = p.diameter / 2;
    this.queueBeltMove(PIZZA_STATES.CHEESING, 'Base through cheese curtain', p.workX, p.cameraX - p.workX,
      { conveyor: 'RUNNING', sauceHead: 'HOME', dispenser: 'POURING' }, {
        onStart: () => {
          cheese = createCheese(materials, this.parts.shredGeometry, serial);
          this.pizza.add(cheese);
        },
        onUpdate: (progress, x, duration) => {
          const time = progress * duration;
          const fraction = setCheeseFrom(cheese, curtainX - x - 0.012);
          this.status.cheeseGrams = Math.round(p.cheese.grams * fraction);
          dispenser.setCurtain(Math.abs(x - curtainX) < half + 0.01, time, x - curtainX);
          dispenser.drum.rotation.z = -time * Math.PI * 3;
        },
        onEnd: () => {
          setCheeseFrom(cheese, -1);
          this.status.cheeseGrams = p.cheese.grams;
          dispenser.setCurtain(false, 0);
        },
      });

    // 5 · camera check: belt stopped, ring light on; the result shows at the end.
    this.queue(PIZZA_STATES.INSPECTING, 'Camera checking coverage', t.inspect, { conveyor: 'STOPPED', dispenser: 'OFF', camera: 'CHECKING' }, {
      onStart: () => camera.setRing(true),
      onEnd: () => {
        camera.setRing(false);
        const result = fails ? 'FAIL' : 'PASS';
        camera.setResult(result);
        this.status.camera = result;
        this.status.coverage = coverage;
        this.lastResult = result;
        this.lastUnit = unit;
      },
    });

    // 6 · out: a passed pizza leaves at the output port; a failed one is pushed into the bin.
    if (fails) this.queueReject(serial);
    else {
      this.queueBeltMove(PIZZA_STATES.OUTPUT, 'Pizza leaving on belt', p.cameraX, p.outputX - p.cameraX, { conveyor: 'RUNNING' }, {
        onEnd: () => {
          this.discard(this.pizza);
          this.pizza = null;
          this.status.completed += 1;
          this.status.passed += 1;
          this.status.unit = '—';
          this.status.conveyor = 'STOPPED';
        },
      });
    }
  }

  /** The belt carries the pizza to the pusher, the paddle sweeps it off the front into the bin. */
  queueReject(serial) {
    const d = this.definition;
    const p = d.pizza;
    const r = d.timing.reject;
    const { pusher, belt, bin } = this.parts;
    const { restZ, outZ, paddle } = d.pusher;
    const duration = r.belt + r.out + r.back;
    const half = p.diameter / 2;
    const beltTravel = p.pusherX - p.cameraX;
    const edgeZ = d.belt.width / 2;
    const [binX, binZ] = d.bin.center;
    const paddleZ = (t) => {
      if (t < r.belt) return restZ;
      if (t < r.belt + r.out) return restZ + (outZ - restZ) * smoother((t - r.belt) / r.out);
      return outZ - (outZ - restZ) * smoother((t - r.belt - r.out) / r.back);
    };
    const pushedZ = (t) => Math.max(0, paddleZ(t) + paddle[2] / 2 + half);
    let tEdge = r.belt + r.out;
    for (let t = r.belt; t <= r.belt + r.out; t += 0.001) {
      if (pushedZ(t) >= edgeZ) { tEdge = t; break; }
    }
    let pizza = null;
    let landY = 0;
    this.queue(PIZZA_STATES.OUTPUT, 'Reject pushed into bin', duration, { conveyor: 'RUNNING' }, {
      onStart: () => {
        pizza = this.pizza;
        this.rejecting = true;
        if (this.binPizzas.length >= d.bin.maxShown) {
          this.discard(this.binPizzas.shift());
          this.binPizzas.forEach((old, i) => { old.position.y = bin.floorY + i * 0.023; });
        }
        landY = bin.floorY + this.binPizzas.length * 0.023;
      },
      onUpdate: (progress, previous) => {
        const t = progress * duration;
        const tBefore = previous * duration;
        const travel = (time) => beltTravel * smoother(Math.min(time, r.belt) / r.belt);
        belt.advance(travel(t) - travel(tBefore));
        if (t >= r.belt) this.status.conveyor = 'STOPPED';
        pusher.setPaddle(paddleZ(t));
        if (t < tEdge) {
          pizza.position.set(p.cameraX + travel(t), d.belt.top, pushedZ(t));
          pizza.rotation.x = 0;
        } else {
          const f = Math.min(1, (t - tEdge) / r.fall);
          pizza.position.set(
            p.pusherX + (binX - p.pusherX) * f,
            d.belt.top + (landY - d.belt.top) * f * f,
            edgeZ + (binZ - edgeZ) * smoother(Math.min(1, f * 1.8)),
          );
          pizza.rotation.x = Math.sin(Math.PI * f) * 0.5;
        }
      },
      onEnd: () => {
        // In the bin it is no longer the product: rename so the spec's ids stay unique.
        pizza.name = `Reject pizza ${serial}`;
        pizza.traverse((object) => {
          if (object !== pizza && ['PizzaBase', 'Sauce', 'Cheese'].includes(object.name)) object.name = `Reject ${object.name.toLowerCase()} ${serial}`;
        });
        pizza.rotation.x = 0;
        this.binPizzas.push(pizza);
        this.pizza = null;
        this.rejecting = false;
        this.status.completed += 1;
        this.status.rejects += 1;
        this.status.unit = '—';
      },
    });
  }
}
