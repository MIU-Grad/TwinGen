/**
 * Wraps functions of a built ProductionLine and its stations, and puts every one back on
 * `restore()`. The log player and the recorder (src/sim/) both work this way, so neither changes
 * a station's code: they wrap the two contracts every station already keeps, its ports
 * (kit/Ports.js) and its StepSequencer.
 *
 *   const taps = new Taps()
 *   taps.wrap(object, 'name', (original) => function (...args) { … original(...args) … })
 *   taps.restore()
 *
 * Wrapping the same function twice nests: the later wrapper sees what the earlier one returns
 * (the recorder is attached after the player, so it records what the stations actually got).
 */
export class Taps {
  constructor() {
    this.undo = [];
  }

  wrap(object, name, make) {
    const original = object[name];
    if (typeof original !== 'function') throw new Error(`can't wrap ${name}: not a function`);
    const bound = original.bind(object);
    object[name] = make(bound);
    this.undo.push(() => { object[name] = original; });
  }

  /** Sets a plain property for as long as the taps are on. */
  set(object, name, value) {
    const had = Object.hasOwn(object, name);
    const original = object[name];
    object[name] = value;
    this.undo.push(() => {
      if (had) object[name] = original;
      else delete object[name];
    });
  }

  restore() {
    this.undo.splice(0).reverse().forEach((undo) => undo());
  }
}

/** The kit sequencer of a station in a line (every generated cycle keeps it as `sequencer`). */
export function sequencerOf(station) {
  const sequencer = station.cycle?.sequencer;
  if (!sequencer || typeof sequencer.advance !== 'function') throw new Error('this station has no kit StepSequencer (cycle.sequencer): the simulation can only drive kit stations');
  return sequencer;
}
