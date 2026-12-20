// src/station/generated/pizza-topping-opus/PizzaToppingDefinition.js
/**
 * PZ1 · Topping: built from spec.json in this folder.
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the belt centre line,
 * +Z is the operator (front) side, Y is up and the floor is y = 0.
 *
 * A bare 30 cm pizza base rides a white modular belt to the sauce head (x = 0), where a
 * 2-axis head spirals sauce outward in 5 turns. The belt then carries it through a waterfall
 * cheese curtain (x = 0.65) to a camera hood (x = 1.12), which checks the coverage. A passed
 * pizza leaves on the right; a failed one is carried to the pusher (x = 1.55) and swept
 * forward off the belt into the reject bin.
 */
export const PIZZA_TOPPING = {
  code: 'PZ1',
  title: 'Topping',
  color: '#c8452c',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.5, maxZ: 1.6 },
  walkwayZ: 1.05,

  belt: {
    start: -2.2, end: 2.2, top: 0.9, thickness: 0.03, width: 0.5,
    sidePlateZ: 0.285, sidePlateThickness: 0.03, sidePlateHeight: 0.08, sidePlateTop: 0.897,
    legX: [-2.0, -1.0, 0, 1.0, 2.0], legSize: 0.05, braceY: 0.3,
    rollerX: 2.15, rollerRadius: 0.05, returnY: 0.82,
    // Moved 5 cm to +X from the spec's 2.05 so it clears the leg at x = 2.0 (see NOTES.md).
    motor: { position: [2.1, 0.6, -0.2], radius: 0.07, length: 0.2 },
    tile: 0.2, speed: 0.8, ramp: 0.3,
  },

  pizza: {
    diameter: 0.3, baseThickness: 0.01,
    inputX: -1.76, workX: 0, curtainX: 0.65, cameraX: 1.12, pusherX: 1.55, outputX: 1.92,
    sauce: { radius: 0.13, thickness: 0.004, y: 0.012, turns: 5, grams: 80 },
    cheese: { radius: 0.13, thickness: 0.008, y: 0.018, strips: 26, shreds: 250, shredSize: [0.006, 0.002, 0.002], grams: 100 },
  },

  tank: { position: [-1.5, 0, -0.75], radius: 0.25, bodyBottom: 0.1, bodyTop: 0.8, pump: [-1.4, 0.85, -0.75], outlet: [-1.4, 0.9, -0.75] },

  head: {
    posts: [[-0.3, -0.4], [0.3, -0.4], [-0.3, 0.4], [0.3, 0.4]], postSize: 0.05, postHeight: 1.55,
    railY: 1.56, railSize: 0.04, bridgeY: 1.5, bridgeSize: 0.05, carriageY: 1.45, carriageSize: [0.1, 0.08, 0.1],
    tubeTop: 1.41, tubeBottom: 1.1, tubeRadius: 0.012, nozzleTip: 1.0,
    junction: [-0.325, 1.0, -0.4], hoseRadius: 0.02, headHoseRadius: 0.012,
  },

  dispenser: {
    x: 0.65, posts: [[0.43, -0.4], [0.43, 0.4], [0.87, -0.4], [0.87, 0.4]], postHeight: 1.65,
    hopper: { size: [0.4, 0.26, 0.46], center: [0.65, 1.78, 0], taperBottom: 1.43, taperWidth: 0.1 },
    drum: { radius: 0.05, length: 0.4, y: 1.38, ribs: 8 },
    curtain: { width: 0.4, top: 1.32, bottom: 0.925, shreds: 120, fallTime: 0.35 },
    tray: { size: [0.4, 0.04, 0.62], center: [0.65, 0.6, 0] },
  },

  camera: { x: 1.12, postZ: 0.33, postHeight: 1.34, hood: { size: [0.36, 0.5], topY: 1.34, bottomY: 1.12 }, ringY: 1.26, lampStrip: [1.12, 1.2, 0.26] },

  pusher: { x: 1.55, cylinderY: 0.95, restZ: -0.32, outZ: 0.22, paddle: [0.3, 0.1, 0.02] },

  bin: { center: [1.6, 0.52], size: [0.5, 0.45, 0.4], feet: 0.1, wall: 0.01, maxShown: 3 },

  sign: { z: -1.05 },
  controlPanel: { position: [-1.55, 0, 0.95], yaw: 17.2 * Math.PI / 180 },
  stackLight: [2.0, 0, -0.7],
  monitor: { position: [0.9, 0, 0.95], size: [0.7, 0.42], height: 1.45 },

  timing: {
    baseIn: 2.5, spiral: 3.5, sauceReturn: 0.5, cheese: 1.7, inspect: 0.5, out: 1.3,
    reject: { belt: 0.5, out: 0.5, back: 0.3, fall: 0.25 },
  },
  quality: { passLimit: 90, failCoverage: 84 },
};

export const PIZZA_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', SAUCING: 'SAUCING', CHEESING: 'CHEESING', INSPECTING: 'INSPECTING', OUTPUT: 'OUTPUT',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516', INFEED: '#4fb3e8', SAUCING: '#d23c3c', CHEESING: '#e8d36a', INSPECTING: '#8f6fe0', OUTPUT: '#39c46a',
});
