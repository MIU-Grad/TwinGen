// src/station/generated/bearing-press-sonnet/BearingPressDefinition.js
/**
 * BP · Bearing press station (built from spec.json).
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the conveyor centre line,
 * +Z is the operator (front) side, Y is up and the floor is y = 0.
 *
 * A pallet carrying an upright shaft rides in to the work position and is located. The six-axis
 * arm takes a bearing from the tray and sets it on the shaft's top end, then goes home. The
 * hydraulic press lowers its ram, pushes the bearing 40 mm down onto the shaft seat, holds and
 * retracts; the seating is checked and the pallet leaves. 20 s per shaft.
 */
export const BP = {
  code: 'BP',
  title: 'Bearing Press',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.75, maxZ: 1.85 },
  walkwayZ: 1.05,
  conveyor: { start: -2.2, end: 2.2, beltHeight: 0.85, strandZ: 0.24, strandWidth: 0.06, carrierLength: 0.5, stopX: 0, speed: 0.5, ramp: 0.4 },
  pallet: { size: [0.5, 0.03, 0.6], inX: -1.2, workX: 0, outX: 1.2, lift: 0.008 },
  // Product frame origin: the shaft's bottom centre, on the fixture top.
  shaft: { radius: 0.0175, length: 0.3, seatY: 0.244, fixtureTop: 0.08 },
  bearing: { outer: 0.031, bore: 0.0175, height: 0.016, placeY: 0.292, seatedY: 0.252, yaw: Math.PI / 2 },
  press: { x: 0.4, columnZ: 0.5, ramUp: 1.7, ramTouch: 1.238, ramEnd: 1.198, travel: 0.04 },
  arm: { position: [-0.65, 0, -0.65], heading: -0.785, maxGap: 0.12, fingerLength: 0.12, home: { x: -0.2, y: 1.3, z: -1, yaw: Math.PI / 2 } },
  // Tray frame: origin at the centre of the underside, on the table top.
  tray: { position: [0.1, 0.8, -1.07], size: [0.3, 0.03, 0.2], floor: 0.012, columns: 3, rows: 2, pitch: 0.08 },
  workY: 0.938,
  travelHeight: 0.36,
  grip: { gap: 0.062, open: 0.072 },
  // Steps of one unit, 20.0 s in all (spec process.steps).
  timing: {
    stopRaise: 0.3, palletIn: 2.8, locate: 0.3,
    approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2,
    retreatUp: 0.25, retreatHome: 0.55,
    ramDown: 2, press: 3, hold: 1, ramUp: 2.5, check: 1, releasePallet: 0.3, palletOut: 2.8,
  },
  pressDepthMm: 40,
};

export const BP_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', BEARING_LOAD: 'BEARING_LOAD', PRESSING: 'PRESSING', OUTPUT: 'OUTPUT',
});
