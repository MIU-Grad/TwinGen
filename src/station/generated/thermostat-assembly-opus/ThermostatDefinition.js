/**
 * ST1 · Thermostat Assembly (built from spec.json in this folder).
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the conveyor centre line,
 * +Z is the operator (front) side, Y is up and the floor is y = 0.
 *
 * Carriers with an empty round housing index along a twin-strand pallet conveyor. At stop 1
 * (x = -0.4) a SCARA places a circuit board and a lid from two trays on the parts table behind
 * the conveyor. At stop 2 (x = +0.4) a gantry screwdriver drives the 4 lid screws, a laser below
 * the conveyor marks the serial through the carrier window, and a camera checks the unit. The 3D
 * cycle plays the two stops one after the other: one unit leaves every 30 s.
 */
export const THERMOSTAT = {
  code: 'ST1',
  title: 'Thermostat Assembly',
  color: '#2c8f6a',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.7, maxZ: 1.8 },
  walkwayZ: 1.05,
  conveyor: { start: -2.3, end: 2.3, beltHeight: 0.9, strandZ: 0.11, strandWidth: 0.04, carrierLength: 0.3, stopX: 0.4, speed: 0.5, ramp: 0.4 },
  stops: { stop1: -0.4, stop2: 0.4, inputX: -1.6, outputX: 1.6, pitch: 0.8, lift: 0.008 },
  carrier: { size: [0.3, 0.03, 0.3], window: 0.07, wearStripZ: 0.11 },
  // Product frame: origin at the bottom centre of the housing, on the carrier's top.
  product: {
    housing: { radius: 0.045, height: 0.03, wall: 0.003, floor: 0.003, notch: 0.05, postHeight: 0.004, postRadius: 0.003, postCircle: 0.03 },
    board: { radius: 0.04, thickness: 0.0016, end: [0, 0.008, 0] },
    lid: { radius: 0.045, thickness: 0.01, end: [0, 0.035, 0] },
    screws: [[0.0255, 0.005, 0.0255], [0.0255, 0.005, -0.0255], [-0.0255, 0.005, -0.0255], [-0.0255, 0.005, 0.0255]],
  },
  stop1Locator: { pinX: -0.235, pin: [0.02, 0.04, 0.03], plate: [0.2, 0.01, 0.12], indexPinOffset: 0.07, indexPinRadius: 0.006 },
  table: { position: [-0.28, -0.97], length: 1.04, width: 0.36, height: 0.75 },
  boardTray: { position: [-0.6, 0.75, -0.97], size: [0.4, 0.03, 0.3], wall: 0.006, floor: 0.006, foamTop: 0.012, nest: 0.085, columns: [-0.715, -0.6, -0.485], rows: [-1.03, -0.91], pick: [-0.6, 0.7628, -1.03] },
  lidTray: { position: [-0.15, 0.75, -0.97], size: [0.4, 0.03, 0.3], wall: 0.006, floor: 0.006, foamTop: 0.012, nest: 0.095, columns: [-0.27, -0.15, -0.03], rows: [-1.03, -0.91], pick: [-0.15, 0.767, -1.03] },
  scara: { position: [-0.45, 0, -0.5], links: [0.55, 0.5], armHeight: 1.45, maxGap: 0.26, home: { x: -0.7, y: 1.15, z: -0.5, yaw: 0 } },
  grip: { board: 0.08, lid: 0.09, open: 0.1 },
  travelHeight: 0.2,
  gantry: { x: [0.2, 0.6], z: [-0.2, 0.2], beamY: 2.3, maxGap: 0.2, home: { x: 0.55, y: 1.7, z: -0.2, yaw: 0 }, readyY: 1.1, clearY: 1.2 },
  presenter: { position: [1.1, 1.45, -0.52], housing: [0.2, 0.15, 0.2], postFaceX: 0.985, junction: [0.985, 1.6, -0.52] },
  laser: { cabinet: [0.4, 0.275, -0.38], cabinetSize: [0.2, 0.55, 0.2], armY: 0.64, head: [0.4, 0, 0], headRadius: 0.04, headBottom: 0.64, headTop: 0.82, beamRadius: 0.003 },
  camera: { base: [0.4, 0, 0.32], poleRadius: 0.02, poleTop: 1.3, body: [0.4, 1.38, 0.3], bodySize: [0.07, 0.07, 0.12], target: [0.4, 0.97, 0], ringRadius: 0.045, ringDepth: 0.02 },
  controlPanel: { position: [-1.6, 0, 0.95], yaw: 0.3 },
  stackLight: [1.95, 0, -0.55],
  sign: { z: -1.25 },
  // Every reject is deterministic: unit numbers divisible by 50 (2 %) fail the camera check.
  rejectEvery: 50,
  timing: {
    pickPlace: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 },
    screw: { travel: 0.35, lower: 0.18, drive: 0.4, retract: 0.15 },
    stopRaise: 0.4, index: 2, locate: 0.5,
    scaraRise: 0.5, scaraHome: 1.0, seatCheck: 1.6,
    gantryRise: 0.4, gantryHome: 1.0,
    laser: 6, camera: 2, result: 1.2, release: 0.7,
  },
};

export const THERMOSTAT_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', PLACING: 'PLACING', FASTENING: 'FASTENING', MARKING: 'MARKING', INSPECTING: 'INSPECTING', OUTPUT: 'OUTPUT',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516', INFEED: '#4fb3e8', PLACING: '#e3a52b', FASTENING: '#5d8de0', MARKING: '#c04bd6', INSPECTING: '#d6e4ec', OUTPUT: '#39c46a',
});
