import { SimLineDriver } from './SimLineDriver.js';

/** The speeds the Simulation step offers (simulated seconds a real second). */
export const SPEEDS = [1, 10, 60, 600];
/** Above this speed a station's motion is skipped to each step's end; its state still shows. */
export const STATE_SPEED = 20;
/** The longest piece of simulated time one line update takes (seconds): at 1× a frame is far less. */
const CHUNK = { slow: 0.5, fast: 2 };

/**
 * Plays a whole shift of a SimPy run on a ProductionLine, with a clock you can speed up, pause and
 * jump (SimPlan.md batch 8). SimPy decides when everything happens (SimLineDriver.js); this only
 * runs the line's own clock.
 *
 *   const player = new ShiftPlayer(line)
 *   player.load(log)             a shift log (log.shift): the line's supply opens (no run size)
 *   player.time / player.end     simulated seconds since the run began; the shift's end
 *   player.play() · pause() · setSpeed(60)
 *   player.frame(realSeconds)    called every animation frame while it plays
 *   player.seekNow(t)            jumps there at once (replays the line without drawing)
 *   await player.seek(t, { onProgress })   the same in slices, so the page keeps drawing
 *   player.dispose()             the line is self-timed again, with its own run size
 *
 * Jumping replays: the stations keep their state inside their own code, so there is no generic
 * snapshot to restore. A jump back starts the line again and runs it forward without drawing,
 * 2 simulated seconds an update (a whole 8-hour shift in about a second); a jump forward runs on
 * from where the line is.
 */
export class ShiftPlayer {
  constructor(line) {
    this.line = line;
    this.runSize = line.runSize;
    this.driver = null;
    this.log = null;
    this.speed = 1;
    this.playing = false;
    this.seeking = 0;
    this.onEnd = null;
  }

  get time() {
    return this.driver?.time ?? 0;
  }

  get start() {
    return this.log?.shift?.start ?? 0;
  }

  get end() {
    return this.log?.shift?.end ?? this.log?.summary?.makespan ?? 0;
  }

  /** Plays this log from the start (time 0). A log without `shift` plays its run of units. */
  load(log) {
    this.driver?.detach();
    this.log = log;
    this.line.runSize = log.shift ? Infinity : this.runSize;
    this.line.setSpeed(1);
    this.line.reset();
    this.driver = new SimLineDriver(this.line, log).attach();
    this.line.start();
    return this;
  }

  play() {
    if (this.time >= this.end - 1e-6) this.seekNow(this.start);
    this.playing = true;
  }

  pause() {
    this.playing = false;
  }

  setSpeed(speed) {
    this.speed = speed;
  }

  /** Runs the line `seconds` of simulated time, in pieces short enough for the stations to follow. */
  advance(seconds, { fast = this.speed > STATE_SPEED } = {}) {
    if (!this.driver) return;
    const until = Math.min(this.end, this.time + seconds);
    const chunk = fast ? CHUNK.fast : CHUNK.slow;
    // Fast: a station that starts a step late may finish it at once, so the line keeps up with the log.
    this.driver.maxCatchUp = fast ? 1000 : 3;
    let guard = 0;
    while (this.time < until - 1e-9 && guard < 100000) {
      this.line.update(Math.min(chunk, until - this.time));
      guard += 1;
    }
    if (this.time >= this.end - 1e-6 && this.playing) {
      this.playing = false;
      this.onEnd?.();
    }
  }

  frame(realSeconds) {
    if (!this.playing || this.seeking) return;
    // A tab in the background sends one long frame: never more than a tenth of a second of it.
    this.advance(Math.min(realSeconds, 0.1) * this.speed);
  }

  /** Back to the start of the run, nothing on the line. */
  restart() {
    this.line.reset();
    this.line.start();
  }

  seekNow(t) {
    const target = Math.max(0, Math.min(this.end, t));
    if (target < this.time - 1e-9) this.restart();
    this.advance(target - this.time, { fast: true });
  }

  /**
   * Jumps to t in slices of `budgetMs`, yielding between them so the page keeps drawing (a
   * progress ring). A newer seek cancels this one: it then resolves false.
   */
  async seek(t, { onProgress = () => {}, budgetMs = 12, yieldFrame = defaultYield } = {}) {
    const ticket = (this.seekTicket ?? 0) + 1;
    this.seekTicket = ticket;
    this.seeking += 1;
    try {
      const target = Math.max(0, Math.min(this.end, t));
      if (target < this.time - 1e-9) this.restart();
      const from = this.time;
      const span = Math.max(1e-9, target - from);
      while (this.time < target - 1e-9) {
        if (this.seekTicket !== ticket) return false;
        const started = now();
        while (this.time < target - 1e-9 && now() - started < budgetMs) this.advance(Math.min(30, target - this.time), { fast: true });
        onProgress(Math.min(1, (this.time - from) / span));
        if (this.time < target - 1e-9) await yieldFrame();
      }
      onProgress(1);
      return this.seekTicket === ticket;
    } finally {
      this.seeking -= 1;
    }
  }

  dispose() {
    this.playing = false;
    this.driver?.detach();
    this.driver = null;
    this.line.runSize = this.runSize;
    this.line.reset();
  }
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const defaultYield = () => new Promise((resolve) => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
  else setTimeout(resolve, 0);
});
