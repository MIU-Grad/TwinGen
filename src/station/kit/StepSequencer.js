/**
 * Timed step queue for station process animations.
 *
 * A step is { state, label, duration, status?, onStart?, onUpdate?(progress, previous), onEnd? }.
 * `advance(time)` consumes scaled time across as many steps as it covers, so a
 * 10× speed frame completes several steps without skipping their callbacks.
 * When the queue runs dry, `plan()` is asked to queue the next phase.
 *
 * Two hooks for the simulation (sim/README.md, src/sim/): a station never sets them itself.
 *   now        the sequencer's own clock: seconds advanced since the last clear(), exact inside a
 *              frame (a step that begins mid-frame sees the moment it began, not the frame's end)
 *   stretch    optional (step, queued) → duration: called as each step begins, before onStepStart;
 *              the log player sets it so a phase ends when the SimPy log says. Motion follows a
 *              step's progress, so a stretched step looks the same, only slower or faster.
 */
export class StepSequencer {
  constructor({ plan, onStepStart } = {}) {
    this.plan = plan;
    this.onStepStart = onStepStart;
    this.steps = [];
    this.active = null;
    this.now = 0;
    this.stretch = null;
  }

  clear() {
    this.steps = [];
    this.active = null;
    this.now = 0;
  }

  queue(state, label, duration, status = {}, callbacks = {}) {
    this.steps.push({ state, label, duration, status, elapsed: 0, ...callbacks });
  }

  advance(time) {
    const start = this.now;
    let remaining = time;
    for (let guard = 0; remaining > 1e-9 && guard < 128; guard += 1) {
      this.now = start + (time - remaining);
      if (!this.active && !this.begin()) break;
      const step = this.active;
      const previous = step.duration > 0 ? step.elapsed / step.duration : 0;
      const used = Math.min(remaining, step.duration - step.elapsed);
      step.elapsed += used;
      remaining -= used;
      this.now = start + (time - remaining);
      const progress = step.duration > 0 ? step.elapsed / step.duration : 1;
      step.onUpdate?.(progress, previous, step);
      if (step.elapsed >= step.duration - 1e-9) {
        step.onEnd?.();
        this.active = null;
      }
    }
    this.now = start + time;
  }

  begin() {
    if (!this.steps.length) this.plan?.();
    if (!this.steps.length) return false;
    this.active = this.steps.shift();
    this.active.elapsed = 0;
    if (this.stretch) {
      const duration = this.stretch(this.active, this.steps);
      if (Number.isFinite(duration) && duration >= 0) this.active.duration = duration;
    }
    this.onStepStart?.(this.active);
    this.active.onStart?.();
    return true;
  }
}
