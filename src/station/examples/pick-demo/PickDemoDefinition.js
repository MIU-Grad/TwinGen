/**
 * EX1 · Pick & Place Demo: the handbook's example station (src/station/kit/HANDBOOK.md).
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the conveyor centre line,
 * +Z is the operator (front) side, Y is up and the floor is y = 0.
 *
 * Each cycle a part rides the conveyor to the pick point, the SCARA places it in the next slot
 * of a 2 × 2 tote, and a full tote is swapped for an empty one.
 */
export const PICK_DEMO = {
  code: 'EX1',
  title: 'Pick & Place Demo',
  bounds: { minX: -2.2, maxX: 2.2, minZ: -1.6, maxZ: 1.5 },
  conveyor: { start: -2.0, end: 0.6, beltHeight: 0.9, strandZ: 0.09, strandWidth: 0.035, carrierLength: 0.3, speed: 0.4, ramp: 0.4 },
  part: { size: [0.12, 0.08, 0.12], spawnX: -1.8, pickX: 0.3 },
  scara: { position: [0.55, 0, -0.75], links: [0.55, 0.5], maxGap: 0.2, home: { x: 0.55, y: 1.15, z: -0.1, yaw: 0 } },
  tote: { center: [1.25, -0.35], tableHeight: 0.75, columns: 2, rows: 2, pitch: 0.16, swapZ: 0.5 },
  grip: { gap: 0.12, open: 0.18 },
  clearY: 1.15,
  timing: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.45, release: 0.2, home: 0.6, toteSwap: 1.6 },
};

export const PICK_STATES = Object.freeze({ IDLE: 'IDLE', INFEED: 'INFEED', PICKING: 'PICKING', TOTE_SWAP: 'TOTE_SWAP' });
