// ST2 · Insert axles: the numbers of the station (from spec.json).
// A drilled car rides in and stops against the stop pin at the work position. The SCARA picks
// axle assembly 1 from the tray, lowers it onto the car at hole 1 and the pusher presses it in;
// the same with assembly 2 at hole 2; the robot goes home, the pin retracts and the car leaves.
export const AXLE_INSERT = Object.freeze({
  code: 'ST2',
  title: 'Insert axles',
  color: '#3a8f5a',
  bounds: Object.freeze({ minX: -1.75, maxX: 1.75, minZ: -1.5, maxZ: 1.5 }),
  belt: Object.freeze({ start: -1.75, end: 1.75, height: 0.9, width: 0.1, speed: 0.1, ramp: 0.2 }),
  ports: Object.freeze({
    input: Object.freeze({ at: [-0.1, 0.9, 0], edge: [-1.75, 0.9, 0] }),
    output: Object.freeze({ at: [0.1, 0.9, 0], edge: [1.75, 0.9, 0] }),
  }),
  work: [0, 0.9, 0],
  takes: 'drilled',
  gives: 'axled',
  stop: Object.freeze({ x: 0.056, z: 0.1, height: 0.015, tipZ: 0.02, travel: 0.07, move: 0.2 }),
  robot: Object.freeze({ position: [0, 0, -0.55], links: [0.55, 0.5], armHeight: 1.45, maxGap: 0.26, home: { x: 0.25, y: 1.15, z: -0.3, yaw: 0 } }),
  grip: Object.freeze({ gap: 0.04, open: 0.052 }),
  clearY: 1.0,
  table: Object.freeze({ position: [-0.55, 0, -0.45], length: 0.5, width: 0.3, height: 0.8 }),
  tray: Object.freeze({ position: [-0.55, 0.8, -0.45], size: [0.34, 0.2], floor: 0.015, rim: 0.012, rimWall: 0.006, axleX: [-0.105, -0.035, 0.035, 0.105], axleY: 0.03, chockX: 0.0185 }),
  // Plunger tip relative to the tool point: rest, and 5 mm lower while pressing.
  plunger: Object.freeze({ rest: 0.015, pressed: 0.01 }),
  axles: Object.freeze({
    AxleA: Object.freeze({ slot: 1, press: 'Pressing axle 1 into hole 1 · force OK', place: 'Axle assembly 1', end: [-0.03, 0.015, 0] }),
    AxleB: Object.freeze({ slot: 2, press: 'Pressing axle 2 into hole 2 · force OK', place: 'Axle assembly 2', end: [0.03, 0.015, 0] }),
  }),
  timing: Object.freeze({ clear: 0.2, approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2, press: 0.4, rise: 0.2, home: 0.2, wait: 0.5 }),
});

export const AXLE_STATES = Object.freeze({
  IDLE: 'IDLE',
  INFEED: 'INFEED',
  AXLE_INSERTION: 'AXLE_INSERTION',
  PRESSING: 'PRESSING',
  OUTPUT: 'OUTPUT',
  WAITING: 'WAITING',
  HOLDING: 'HOLDING',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516',
  INFEED: '#4fb3e8',
  AXLE_INSERTION: '#e3a52b',
  PRESSING: '#5d8de0',
  OUTPUT: '#39c46a',
  WAITING: '#f2a516',
  HOLDING: '#f2a516',
});
