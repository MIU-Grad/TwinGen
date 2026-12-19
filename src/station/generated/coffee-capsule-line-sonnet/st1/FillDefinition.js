// ST1 · Capsule filling. Numbers only (metres, seconds).
// A pocket carrier with an empty capsule is indexed to the fill point and located by a finger,
// the hopper level is checked, the auger doses 6 g of coffee, the finger retracts and the carrier
// is indexed out to the output port.
export const FILL = Object.freeze({
  code: 'ST1',
  title: 'Capsule filling',
  color: '#8a5a2b',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.5, maxZ: 1.6 },
  walkwayZ: 1.05,
  belt: { start: -2.35, end: 2.35, height: 0.9, width: 0.18, speed: 0.8, ramp: 0.1 },
  ports: { input: { at: [-0.4, 0.9, 0], edge: [-2.35, 0.9, 0] }, output: { at: [0.4, 0.9, 0], edge: [2.35, 0.9, 0] } },
  fillX: 0,
  carrier: { size: [0.12, 0.03, 0.12], ringInner: 0.023, ringOuter: 0.028, ringHeight: 0.004 },
  locator: { x: 0.07, tipExtended: 0.04, tipRetracted: 0.10, fingerLength: 0.16, fingerY: 0.915 },
  column: { z: -0.62 },
  hopper: { baseY: 1.5, height: 0.2, radius: 0.11, perCapsule: 0.4, refillAt: 20 },
  nozzleTipY: 1.03,
  dose: { grams: 6, fillHeight: 0.025 },
  timing: { carrierIn: 0.6, locate: 0.3, check: 0.3, dose: 1.7, settle: 0.2, release: 0.3, carrierOut: 0.6, wait: 0.5, augerTurn: 0.5 },
  panel: { position: [-1.55, 0, 0.95], yaw: 0.3 },
  stackLight: [1.95, 0, -0.55],
  signZ: -1.05,
});

export const FILL_STATES = Object.freeze({ IDLE: 'IDLE', INFEED: 'INFEED', FILLING: 'FILLING', OUTPUT: 'OUTPUT', WAITING: 'WAITING', HOLDING: 'HOLDING' });
