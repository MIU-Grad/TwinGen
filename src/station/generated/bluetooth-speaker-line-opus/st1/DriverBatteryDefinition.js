// src/station/generated/bluetooth-speaker-line-opus/st1/DriverBatteryDefinition.js
/**
 * ST1 · Driver & battery placing (Bluetooth speaker line, station 1 of 3).
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the belt centre line, +Z is
 * the operator (front) side, Y is up and the floor is y = 0.
 *
 * A tray with an open speaker housing rides the belt to a pneumatic stop pin at x = 0. A SCARA
 * with a vacuum cup picks a driver from the left parts tray and drops it into the housing, then
 * a battery pack from the right tray and lays it on the driver. A camera checks the housing
 * and each placement; the stop pin retracts and the loaded speaker leaves for ST2.
 */
export const DRIVER_BATTERY = {
  code: 'ST1',
  title: 'Driver & battery placing',
  color: '#2c7fb8',
  bounds: { minX: -2.25, maxX: 2.25, minZ: -1.6, maxZ: 1.6 },
  walkwayZ: 1.05,
  belt: { start: -2.25, end: 2.25, height: 0.9, width: 0.22, speed: 0.2, ramp: 0.3 },
  ports: {
    input: { at: [-0.6, 0.9, 0], edge: [-2.25, 0.9, 0] },
    output: { at: [0.6, 0.9, 0], edge: [2.25, 0.9, 0] },
  },
  stopX: 0,
  trayStop: {
    position: [0.085, 0.9, -0.09],
    body: { center: [0.085, 0.92, -0.19], size: [0.04, 0.04, 0.08] },
    rod: { radius: 0.006, y: 0.92, x: 0.085, extendedZ: 0.02 },
  },
  camera: { foot: [0, 0, 0.45], postHeight: 1.25, armY: 1.25, armEndZ: 0.18, head: [0, 1.3, 0.2], headSize: [0.06, 0.04, 0.1] },
  sign: { z: -1.15, height: 2.9 },
  controlPanel: { position: [-1.55, 0, 0.95], yaw: 0.3 },
  stackLight: { position: [1.95, 0, -1] },
  tables: {
    DriverTable: { position: [-0.55, 0, -0.55], length: 0.4, width: 0.5, height: 0.85 },
    BatteryTable: { position: [0.55, 0, -0.55], length: 0.4, width: 0.5, height: 0.85 },
  },
  partTray: {
    size: [0.36, 0.03, 0.44],
    floor: 0.01,
    wall: 0.006,
    foam: 0.02,
    columns: 4,
    rows: 5,
    pitch: 0.08,
  },
  driverTray: { position: [-0.55, 0.85, -0.55], firstPocket: [-0.67, -0.71], pocketDiameter: 0.07, partY: 0.875 },
  batteryTray: { position: [0.55, 0.85, -0.55], firstPocket: [0.43, -0.71], pocketSize: [0.062, 0.042], partY: 0.87 },
  scara: { position: [0, 0, -0.8], links: [0.55, 0.5], armHeight: 1.45, home: { x: 0, y: 1.17, z: -0.45, yaw: 0 } },
  parts: {
    Driver: { name: 'Driver', end: [0, 0.02, 0], grasp: [0, 0.015, 0], travelHeight: 0.26 },
    Battery: { name: 'Battery pack', end: [0, 0.045, 0], grasp: [0, 0.01, 0], travelHeight: 0.25 },
  },
  insert: [0, 0.02, 0],
  // A vacuum cup has no fingers: the kit's grip gap is kept at 0 (nothing to draw).
  grip: { gap: 0, open: 0 },
  timing: {
    stopExtend: 0.3, locate: 0.4, rfid: 0.35, check: 1.2,
    pickPlace: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 },
    rise: 0.5, home: 1.0, release: 0.35, wait: 0.5,
  },
};

export const DRIVER_BATTERY_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', PLACING: 'PLACING', CHECKING: 'CHECKING', OUTPUT: 'OUTPUT', WAITING: 'WAITING', HOLDING: 'HOLDING',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516', INFEED: '#4fb3e8', PLACING: '#e3a52b', CHECKING: '#d6e4ec', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516',
});
