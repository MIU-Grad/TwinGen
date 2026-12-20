// src/station/generated/bluetooth-speaker-line-opus/st3/SoundTestDefinition.js
/**
 * ST3 · Sound test & sorting (last station of the Bluetooth speaker line).
 *
 * Station frame, metres / seconds: product flows along +X, z = 0 is the belt centre line, +Z is
 * the operator side, y is up, the floor is y = 0.
 *
 * A tray with a capped speaker comes in on the belt, is stopped by a blade at x = 0 and centred
 * by two side pads. A six-axis arm behind the belt lifts the speaker (SpeakerHousing, with its cap)
 * into the sound test box on its left; the lid closes, the 12 s test runs and a green or red lamp
 * shows the result. A good speaker goes back into its tray and leaves on the output belt; a failed
 * one is laid on the red chute on the arm's right, slides down and drops into the reject bin, and
 * its empty tray leaves alone.
 *
 * Heights follow the line's product (PRODUCT.md): the product origin is on the belt (0.9 m) and
 * the housing centre is 0.09 m above it, so the tool points are 0.01 m off the spec's (see NOTES.md).
 */
const BELT_Y = 0.9;
const HOUSING_CENTRE = 0.09; // product frame, partPoint('SpeakerHousing').y

export const SOUND_TEST = Object.freeze({
  code: 'ST3',
  title: 'Sound test & sorting',
  color: '#8e5bd6',
  bounds: { minX: -2.25, maxX: 2.25, minZ: -1.6, maxZ: 1.6 },
  walkwayZ: 0.9,
  takes: 'capped',
  gives: 'tested',
  ports: {
    input: { at: [-0.3, BELT_Y, 0], edge: [-2.25, BELT_Y, 0] },
    output: { at: [0.3, BELT_Y, 0], edge: [2.25, BELT_Y, 0] },
  },
  belt: { height: BELT_Y, width: 0.22, from: -2.25, to: 2.25, speed: 0.2, ramp: 0.3 },
  workX: 0,
  housingCentre: HOUSING_CENTRE,
  trayStop: {
    blade: { size: [0.012, 0.05, 0.12], x: 0.076, raisedTop: 0.95 },
    pad: { size: [0.06, 0.03, 0.015], openZ: 0.1025, closedZ: 0.0775, y: 0.915 },
    cylinder: { radius: 0.012, length: 0.05 },
  },
  testBox: {
    position: [-0.8, 0, -0.4],
    leg: { size: [0.04, 0.52, 0.04], at: 0.17 },
    top: { size: [0.42, 0.03, 0.42], y: 0.535 },
    floor: { size: [0.35, 0.03, 0.35], y: 0.565, seatY: 0.58 },
    wall: { height: 0.4, y: 0.75, sideX: 0.165, thickness: 0.02, rearZ: -0.165, frontZ: 0.165 },
    window: { size: [0.31, 0.37, 0.02], y: 0.765 },
    lid: { size: [0.35, 0.02, 0.3], hingeX: -0.175, hingeY: 0.95, centreZ: -0.025, openAngle: (100 * Math.PI) / 180 },
    lightBar: { size: [0.35, 0.05, 0.05], y: 0.975, z: 0.15 },
    lamps: { radius: 0.022, height: 0.035, y: 1.0175, z: 0.15, greenX: -0.08, redX: 0.08 },
  },
  arm: {
    name: 'TestArm',
    tool: 'SpeakerGripper',
    position: [0, 0, -0.9],
    heading: -1.5708,
    maxGap: 0.2,
    home: { x: 0, y: 1.2, z: -0.3, yaw: 0 },
  },
  chute: {
    position: [0.99, 0, -0.4],
    topX: 0.7,
    lowX: 1.28,
    topY: 0.8,
    lowY: 0.45,
    plate: { thickness: 0.012, width: 0.2 },
    wall: { thickness: 0.015, height: 0.06, z: 0.1075 },
    endPlate: { size: [0.015, 0.08, 0.2], x: 0.695 },
    legs: [{ x: 0.8, height: 0.73 }, { x: 1.15, height: 0.52 }],
    color: '#c0392b',
  },
  bin: { position: [1.55, 0, -0.4], size: [0.5, 0.35, 0.4], wall: 0.015 },
  sign: { position: [0, 0, -1.15], height: 2.95 },
  controlPanel: { position: [-1.7, 0, 0.95], yaw: (17.2 * Math.PI) / 180 },
  stackLight: { position: [1.95, 0, -1.05] },
  // Tool points (housing centre), station frame.
  points: {
    tray: [0, BELT_Y + HOUSING_CENTRE, 0],
    box: [-0.8, 0.58 + HOUSING_CENTRE, -0.4],
    chute: [0.815, 0.84, -0.4], // spec 0.8: moved 15 mm so the cap end clears the end plate (NOTES.md)
  },
  clearY: 1.2,
  grip: { gap: 0.08, open: 0.12 },
  rejectSwing: Math.PI / 2,
  test: { length: 12, lidClose: 0.6 },
  timing: {
    stop: 0.3,
    locate: 0.4,
    pickPlace: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 },
    riseBox: 0.3,
    test: 12,
    result: 0.5,
    riseOut: 0.4,
    home: 0.8,
    release: 0.3,
    wait: 0.5,
  },
  // In the 3D run the 2nd speaker fails, then every 33rd after it.
  failsAt: { first: 2, every: 33 },
});

export const SOUND_TEST_STATES = Object.freeze({
  IDLE: 'IDLE',
  INFEED: 'INFEED',
  LOADING: 'LOADING',
  TESTING: 'TESTING',
  SORTING: 'SORTING',
  OUTPUT: 'OUTPUT',
  WAITING: 'WAITING',
  HOLDING: 'HOLDING',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516',
  INFEED: '#4fb3e8',
  LOADING: '#e3a52b',
  TESTING: '#8e5bd6',
  SORTING: '#5d8de0',
  OUTPUT: '#39c46a',
  WAITING: '#f2a516',
  HOLDING: '#f2a516',
});
