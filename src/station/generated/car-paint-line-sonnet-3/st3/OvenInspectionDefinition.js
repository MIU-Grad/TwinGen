// ST3 · Curing oven and inspection: the numbers (from spec.json). Station frame: metres, seconds,
// +X flow, z = 0 the conveyor centre line, +Z the operator side, floor y = 0.
// A painted body on its skid rides slowly through a 5.6 m heated tunnel, stops under a camera
// gantry, is scanned in two passes, a green or red light shows the result, and the skid is released.
export const OVEN = Object.freeze({
  code: 'ST3',
  title: 'Curing oven and inspection',
  color: '#d9622b',
  bounds: Object.freeze({ minX: -7.9, maxX: 2.5, minZ: -2.5, maxZ: 2.5 }), // to 2.5: the 4.7 m skid at the stop and the stop itself reach past the belt end (2.1)
  walkwayZ: 2.05,
  beltHeight: 0.9,
  ports: Object.freeze({
    input: Object.freeze({ at: [-5.3, 0.9, 0], edge: [-7.9, 0.9, 0] }),
    output: Object.freeze({ at: [0.2, 0.9, 0], edge: [2.1, 0.9, 0] }),
  }),
  takes: 'painted',
  gives: 'inspected',
  skidLift: 0.008,
  conveyor: Object.freeze({ start: -7.9, end: 2.1, strandZ: 0.7, strandWidth: 0.1, carrierLength: 4.7, stopX: 0 }),
  travel: Object.freeze({ distance: 5.3, speed: 0.17, ramp: 4.8 }),
  oven: Object.freeze({ x: -5.1, temperature: 180 }),
  gantry: Object.freeze({ x: [-1.4, 1.4], z: [-0.8, 0.8], beamY: 3.3, minToolY: 2.6, maxGap: 0.2, home: { x: 0, y: 3, z: 0 }, scanY: 3.0, passZ: [-0.45, 0.45] }),
  resultLight: Object.freeze({ position: [1.3, 0, 1.5] }),
  failEvery: 10,
  timing: Object.freeze({ detect: 2, oven: 36, locate: 0.4, scanStart: 1.5, pass: 4.5, across: 1, evaluate: 2, light: 1.5, home: 1.6, release: 1, handoff: 4, wait: 0.5 }),
});

export const OVEN_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', CURING: 'CURING', SCANNING: 'SCANNING', RESULT: 'RESULT', OUTPUT: 'OUTPUT', WAITING: 'WAITING', HOLDING: 'HOLDING',
});
