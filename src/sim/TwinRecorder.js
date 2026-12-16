import { Taps, sequencerOf } from './lineTaps.js';

const PHASES = ['intake', 'work', 'output'];

/**
 * Records what the 3D line does as a twinlog (sim/FORMAT.md, source 'twin'): the same events a
 * SimPy model writes, so the two can be compared (the Sim validator's conformance check) and
 * the 3D run can be summarised like a SimPy run.
 *
 *   const recorder = new TwinRecorder(line, params, { rejects: false })
 *   recorder.attach()    after line.build(); line.reset() starts a new recording
 *   …run the line…
 *   recorder.log()       the twinlog (summary null: sim/summarize.py works it out)
 *   recorder.detach()
 *
 * `params` is the line's params.json (agent/sim/params.mjs): station i of the line is
 * params.stations[i], the belt after it params.belts[i]; `stateToPhase` gives each step's phase.
 * `rejects: false` makes every unit good (product.data.reject = false), for comparing with a
 * SimPy run without scrap; leave it out to keep the stations' own reject rules.
 *
 * Times are the line's clock (frame time × speed since Start), made exact inside a frame by how
 * far each station's sequencer (`StepSequencer.now`) has moved in it. A station paused by a
 * breakdown keeps the line's time. Like the driver, it only wraps the ports and the sequencers'
 * step starts; no station code changes. Attach it after a SimLineDriver to record what a played
 * log really did.
 */
export class TwinRecorder {
  constructor(line, params, { rejects = null, scenario = '3d', seed = 0 } = {}) {
    this.line = line;
    this.params = params;
    this.rejects = rejects;
    this.scenario = scenario;
    this.seed = seed;
    this.taps = new Taps();
    this.events = [];
  }

  attach() {
    const { line, params, taps } = this;
    if (!line.stations) throw new Error('build the line before recording it');
    if (line.stations.length !== params.stations.length) {
      throw new Error(`params.json has ${params.stations.length} stations, the line ${line.stations.length}`);
    }
    this.clear();
    taps.wrap(line, 'update', (update) => (delta) => {
      const running = line.visible && line.state === 'RUNNING';
      if (running) {
        this.frameStart = this.time;
        this.time += delta * line.speed;
        line.stations.forEach((station, i) => { this.seqStart[i] = station.cycle.sequencer.now; });
      }
      update(delta);
    });
    taps.wrap(line, 'reset', (reset) => () => {
      this.resetting = true;
      reset();
      this.resetting = false;
      this.clear();
    });
    line.stations.forEach((station, i) => {
      const { ports } = station.cycle;
      const sequencer = sequencerOf(station);
      taps.wrap(ports.input, 'take', (take) => () => this.take(i, take()));
      taps.wrap(ports.output, 'ready', (ready) => () => {
        const open = ready();
        if (!open) this.blocked(i);
        return open;
      });
      taps.wrap(ports.output, 'put', (put) => (product) => {
        this.handedOn(i);
        put(product);
      });
      const onStepStart = sequencer.onStepStart;
      taps.set(sequencer, 'onStepStart', (step) => {
        this.stepStarted(i, step);
        onStepStart?.(step);
      });
    });
    return this;
  }

  detach() {
    this.taps.restore();
  }

  clear() {
    this.events = [];
    this.time = 0;
    this.frameStart = 0;
    this.seqStart = this.line.stations.map(() => 0);
    this.state = this.line.stations.map(() => ({ unit: null, phase: null, waiting: false, blocked: false, rejecting: false }));
  }

  // ---- events --------------------------------------------------------------------------------

  now(i) {
    const elapsed = this.line.stations[i].cycle.sequencer.now - this.seqStart[i];
    const t = Math.min(this.time, this.frameStart + Math.max(0, elapsed));
    return Math.round(t * 1e6) / 1e6;
  }

  add(i, kind, fields) {
    if (this.resetting) return;
    this.events.push({ t: this.now(i), kind, station: this.params.stations[i].id, ...fields });
  }

  take(i, product) {
    const state = this.state[i];
    if (state.rejecting) this.rejected(i);
    if (!product) {
      if (!state.waiting && state.unit == null) {
        state.waiting = true;
        this.add(i, 'wait', { reason: this.line.stations[i].cycle.ports.input.waiting ?? 'Waiting' });
      }
      return product;
    }
    if (this.rejects === false) {
      product.data ??= {};
      product.data.reject = false;
    }
    const unit = product.serial;
    if (i === 0) this.add(i, 'release', { unit });
    this.add(i, 'arrive', { unit, source: i === 0 ? 'source' : this.params.belts[i - 1].id });
    Object.assign(state, { unit, phase: null, waiting: false, blocked: false, rejecting: false });
    // Disposed while the station still holds it: it went into the reject bin. The reject path
    // (paddle back, chute) still belongs to the unit, so the reject is logged when it ends.
    const dispose = product.dispose;
    product.dispose = () => {
      if (state.unit === unit && !this.resetting) state.rejecting = true;
      dispose.call(product);
    };
    return product;
  }

  stepStarted(i, step) {
    const state = this.state[i];
    if (state.unit == null) return;
    const phase = this.params.stations[i].stateToPhase?.[step.state] ?? null;
    if (state.rejecting && phase !== state.phase) {
      this.rejected(i);
      return;
    }
    if (phase === state.phase) return;
    this.closePhase(i);
    if (phase && PHASES.includes(phase)) {
      state.phase = phase;
      this.add(i, 'start', { unit: state.unit, phase });
    }
  }

  closePhase(i) {
    const state = this.state[i];
    if (state.phase) this.add(i, 'finish', { unit: state.unit, phase: state.phase });
    state.phase = null;
  }

  blocked(i) {
    const state = this.state[i];
    if (state.unit == null || state.blocked || i === this.line.stations.length - 1) return;
    this.closePhase(i);
    state.blocked = true;
    this.add(i, 'block', { unit: state.unit, belt: this.params.belts[i].id });
  }

  handedOn(i) {
    const state = this.state[i];
    if (state.unit == null) return;
    this.closePhase(i);
    const last = i === this.line.stations.length - 1;
    this.add(i, last ? 'exit' : 'leave', last ? { unit: state.unit } : { unit: state.unit, belt: this.params.belts[i].id });
    Object.assign(state, { unit: null, blocked: false });
  }

  rejected(i) {
    const state = this.state[i];
    this.closePhase(i);
    this.add(i, 'reject', { unit: state.unit, reason: 'reject bin' });
    Object.assign(state, { unit: null, blocked: false, rejecting: false });
  }

  // ---- the log -------------------------------------------------------------------------------

  log() {
    const { params } = this;
    // A reject path still running when the line finished ends now.
    this.state.forEach((state, i) => { if (state.rejecting) this.rejected(i); });
    const events = [...this.events].sort((a, b) => a.t - b.t);
    return {
      format: 'twinlog',
      formatVersion: 1,
      line: params.line,
      name: params.name,
      source: 'twin',
      scenario: this.scenario,
      seed: this.seed,
      options: { variability: false, breakdowns: false, scrap: this.rejects !== false },
      paramsHash: null,
      modelHash: null,
      runSize: params.runSize,
      horizon: params.horizon,
      stations: params.stations.map(({ id, code, name, label, stateToPhase }) => ({ id, code, name, label, stateToPhase })),
      belts: params.belts.map(({ id, from, to, capacity }) => ({ id, from, to, capacity })),
      events,
      summary: null,
    };
  }
}
