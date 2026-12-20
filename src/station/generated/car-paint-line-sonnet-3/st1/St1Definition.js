// ST1 · Pre-treatment. A skid with a bare car body stops at the pick position; an overhead bridge
// hoist hooks the skid's four lifting eyes, lifts it clear of the dip tank rim, travels over the
// tank, lowers the body fully into the purple phosphate solution, holds it 8 s, raises it, lets it
// drip 7 s, brings it back, sets the skid down on the belt and goes home. Numbers only.
export const ST1_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', HOISTING: 'HOISTING', DIPPING: 'DIPPING', DRIPPING: 'DRIPPING',
  OUTPUT: 'OUTPUT', WAITING: 'WAITING', HOLDING: 'HOLDING',
});

export const ST1 = Object.freeze({
  id: 'car-paint-line-sonnet-3-st1',
  code: 'ST1',
  bounds: { minX: -4, maxX: 4, minZ: -4.2, maxZ: 2.5 },
  walkwayZ: 1.9,
  takes: 'bare',
  gives: 'treated',
  ports: { input: { at: [-0.8, 0.9, 0], edge: [-4, 0.9, 0] }, output: { at: [0.8, 0.9, 0], edge: [4, 0.9, 0] } },
  workX: 0,
  belt: { height: 0.9, width: 2, speed: 0.15, ramp: 0.17, start: -4, end: 4 },
  skidThickness: 0.15,
  tank: { center: [0, -2.35], size: [5.5, 2.05, 2.4], floor: 0.15, wall: 0.1, rim: 0.05, solutionTop: 1.9, solutionBottom: 0.15, color: 0x7b3fa8, opacity: 0.6 },
  hoist: {
    postX: 3.1, postZ: [1.5, -3.3], postSize: [0.25, 5.4, 0.25], plate: [0.4, 0.02, 0.4],
    railY: [5.25, 5.4], railZ: [-3.3, 1.5], bridgeY: [5.4, 5.6],
    drumX: 2.3, drumY: 5.25, drumRadius: 0.12, drumLength: 0.3, cableTopY: 5.13,
    frameHome: 4.4, frameHooked: 3.1, frameBottom: 2.45, hookDrop: 2.0, rodLength: 1.9,
    tankZ: -2.35, skidOffset: 2.05, // product origin (skid top) is frame height − 2.05
  },
  drip: { rate: 18, life: 0.4, max: 30, radius: 0.015, from: 2.17 },
  timing: {
    skidIn: 5.5, skidStop: 0.5, lower: 3, engage: 1, lift: 3, toTank: 4, dipLower: 5.5, hold: 8,
    dipRaise: 5.5, drip: 7, fromTank: 4, lowerBack: 3, release: 1, home: 3, skidRelease: 0.5, skidOut: 5.5, wait: 0.5,
  },
  distance: 0.8,
  stateColors: { IDLE: '#f2a516', INFEED: '#4fb3e8', HOISTING: '#e3a52b', DIPPING: '#9b59d0', DRIPPING: '#c7a3e8', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' },
});
