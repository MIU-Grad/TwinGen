// src/station/generated/bluetooth-speaker-line-opus/st2/CapScrewingDefinition.js
/**
 * ST2 · Cap screwing, station 2 of the Bluetooth speaker line (spec.json in this folder).
 *
 * Station frame, metres / seconds: product flows along +X, z = 0 is the belt's centre line, +Z is
 * the operator (front) side, Y is up and the floor is y = 0.
 *
 * A tray with a loaded speaker rides in from the input port, a stop pin stops it at x = 0 and two
 * side jaws clamp it. An overhead gantry picks an end cap from the cap tray behind the belt and
 * sets it on the housing, then its screwdriver drives 4 screws round the cap's edge, each after
 * the screw feeder (behind the output end) has presented it. After a flush check the gantry goes
 * home, the clamp opens and the tray rides to the output port. About 30 s per speaker.
 */
export const CAP_SCREWING = Object.freeze({
  code: 'ST2',
  title: 'Cap screwing',
  color: '#2c8f6a',
  takes: 'loaded',
  gives: 'capped',
  bounds: { minX: -2.25, maxX: 2.25, minZ: -1.6, maxZ: 1.6 },
  walkwayZ: 1.05,
  ports: {
    input: { at: [-0.6, 0.9, 0], edge: [-2.25, 0.9, 0] },
    output: { at: [0.6, 0.9, 0], edge: [2.25, 0.9, 0] },
  },
  belt: { start: -2.25, end: 2.25, height: 0.9, width: 0.22, speed: 0.2, ramp: 0.3 },
  workX: 0,

  locator: {
    pin: { x: 0.078, radius: 0.008, height: 0.055, up: 0.025, down: -0.008 },
    pad: { size: [0.05, 0.025, 0.02], y: 0.0225, openZ: 0.1, closedZ: 0.08 },
    cylinder: { size: [0.03, 0.03, 0.06], z: 0.155, y: 0.015 },
  },

  gantry: {
    x: [-0.35, 0.65],
    z: [-0.55, 0.25],
    beamY: 2.3,
    maxGap: 0.2,
    minToolY: 0.78,
    home: { x: 0.15, y: 1.75, z: -0.15, yaw: 0 },
  },
  grip: { gap: 0.08, open: 0.1 },
  cap: { pick: [0.45, 0.8375, -0.4], travelHeight: 0.395 },

  capTable: { position: [0.45, 0, -0.4], length: 0.4, width: 0.34, height: 0.8 },
  capTray: {
    position: [0.45, 0.8, -0.4],
    size: [0.34, 0.03, 0.28],
    ringX: [0.34, 0.45, 0.56],
    ring: { inner: 0.044, outer: 0.048, height: 0.003 },
    pickSlot: 1,
  },

  feeder: {
    table: { x: [1.25, 1.75], z: [-1.13, -0.77], height: 0.75 },
    drive: { size: [0.16, 0.05, 0.14], y: 0.75 },
    bowl: { x: 1.5, z: -0.95, y: 0.8, height: 0.1, top: 0.13, bottom: 0.09 },
    junction: [1.035, 1.9, -0.87],
  },

  sign: { position: [0, 0, -1.15], height: 2.9 },
  controlPanel: { position: [-1.55, 0, 0.95], yaw: 0.3 },
  stackLight: { position: [2, 0, -0.55] },

  screwTotal: 4,
  timing: {
    stopRaise: 0.4,
    clamp: 0.6,
    trayCheck: 1.0,
    pickPlace: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 },
    rise: 0.5,
    feed: 2.3,
    screw: { travel: 0.35, lower: 0.18, drive: 0.4, retract: 0.15 },
    flushCheck: 2.0,
    homeRise: 0.4,
    home: 0.8,
    release: 0.5,
    wait: 0.5,
  },
});

export const CAP_STATES = Object.freeze({
  IDLE: 'IDLE',
  INFEED: 'INFEED',
  CAP_PLACING: 'CAP_PLACING',
  SCREWING: 'SCREWING',
  CHECKING: 'CHECKING',
  OUTPUT: 'OUTPUT',
  JAM: 'JAM',
  WAITING: 'WAITING',
  HOLDING: 'HOLDING',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516',
  INFEED: '#4fb3e8',
  CAP_PLACING: '#e3a52b',
  SCREWING: '#5d8de0',
  CHECKING: '#d6e4ec',
  OUTPUT: '#39c46a',
  JAM: '#f2a516',
  WAITING: '#f2a516',
  HOLDING: '#f2a516',
});
