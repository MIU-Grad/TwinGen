/**
 * Puck press: the station of the handbook's example line (src/station/examples/line-demo/).
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the belt's centre line, +Z
 * is the operator (front) side, Y is up and the floor is y = 0.
 *
 * A tray comes in at the input point and rides the belt until its pocket is under the ram. The ram
 * comes down with a puck, drops it in, and goes back up; the tray rides on to the output point
 * and is handed on. One press per stage: `pocket` says which pocket it fills, `takes` / `gives`
 * the tray's stage before and after. The line uses three presses with different numbers.
 */
const PRESS = {
  bounds: { minX: -1.3, maxX: 1.3, minZ: -1.1, maxZ: 1.2 },
  belt: { start: -1.3, end: 1.3, height: 0.9, width: 0.34, speed: 0.35, ramp: 0.3 },
  ports: {
    input: { at: [-0.95, 0.9, 0], edge: [-1.3, 0.9, 0] },
    output: { at: [0.95, 0.9, 0], edge: [1.3, 0.9, 0] },
  },
  ram: { x: 0, up: 1.32, clear: 0.06, frameZ: -0.42 },
  timing: { down: 0.7, drop: 0.25, up: 0.6, wait: 0.5 },
};

export const PUCK_PRESSES = Object.freeze([
  { ...PRESS, code: 'P1', title: 'Red puck press', pocket: 0, takes: 'empty', gives: 'one' },
  { ...PRESS, code: 'P2', title: 'Yellow puck press', pocket: 1, takes: 'one', gives: 'two' },
  { ...PRESS, code: 'P3', title: 'Blue puck press', pocket: 2, takes: 'two', gives: 'three' },
]);

export const PRESS_STATES = Object.freeze({ IDLE: 'IDLE', WAITING: 'WAITING', INFEED: 'INFEED', PRESSING: 'PRESSING', OUTFEED: 'OUTFEED', HOLDING: 'HOLDING' });
