/**
 * BP · Bearing Press Station: the numbers (from spec.json).
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the conveyor centre line,
 * +Z is the operator side, Y is up.
 *
 * Each cycle a pallet with an upright shaft is indexed to x = 0 and located; the six-axis arm
 * places a bearing on the shaft tip and parks; the hydraulic press pushes the bearing 40 mm
 * down onto the shaft collar, holds and retracts; the pallet leaves. One unit every 20 s.
 */
const BELT = 0.85;
const LIFT = 0.008;
const PALLET_THICKNESS = 0.03;
const FIXTURE_HEIGHT = 0.06;
const BORE_DEPTH = 0.03;
// Product origin (shaft bottom end) in the pallet frame (origin: pallet underside centre).
const PRODUCT_Y = FIXTURE_HEIGHT;

export const BP = {
  code: 'BP',
  title: 'Bearing Press',
  color: '#4a6a85',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.65, maxZ: 1.95 },
  walkwayZ: 1.05,
  conveyor: { start: -2.2, end: 2.2, beltHeight: BELT, strandZ: 0.2, strandWidth: 0.06, carrierLength: 0.5, stopX: 0, speed: 0.8, ramp: 0.3, inX: -1.6, outX: 1.6, travel: 1.6, lift: LIFT },
  pallet: { size: [0.5, PALLET_THICKNESS, 0.5], stripWidth: 0.06, stripHeight: 0.004, fixture: { radius: 0.04, height: FIXTURE_HEIGHT, bore: 0.0225, boreDepth: BORE_DEPTH }, productY: PRODUCT_Y },
  shaft: { radius: 0.0175, length: 0.3, chamfer: 0.004, collarRadius: 0.0225, collarFrom: 0.236, collarTo: 0.244 },
  bearing: { outerRadius: 0.031, boreRadius: 0.0175, thickness: 0.016, balls: 10, seat: 0.252, release: 0.292, travel: 0.04, gripWidth: 0.062, travelHeight: 0.385 },
  // Product origin at the work position (station frame).
  workY: BELT + LIFT + PRODUCT_Y,
  arm: { position: [-0.5, 0, -0.9], heading: -1.064, maxGap: 0.12, home: { x: -0.9, y: 1.25, z: -0.45, yaw: 0 }, openGap: 0.09 },
  tray: { center: [-1.2, -0.55], plateTop: 0.8, pick: [-1.09, 0.808, -0.605], pitch: 0.11 },
  press: {
    axis: [0, 0],
    sleeveRetractedY: 1.75,
    descend: 0.532,
    stroke: 0.572,
    sleeveLength: 0.1,
  },
  panel: { position: [-1.55, 0, 0.95], yaw: 17.2 },
  stackLight: { position: [1.95, 0, -0.55] },
  sign: { z: -1.2 },
  timing: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 },
  steps: {
    stopRaise: 0.3, palletIn: 2.3, locate: 0.4, rfid: 0.3, armHome: 1, pressDown: 1.8, pressing: 4,
    hold: 1.35, retract: 2.2, seatCheck: 0.5, release: 0.35, palletOut: 2.3,
  },
};

export const BP_STATES = Object.freeze({ IDLE: 'IDLE', INFEED: 'INFEED', PLACING: 'PLACING', PRESSING: 'PRESSING', OUTPUT: 'OUTPUT' });
