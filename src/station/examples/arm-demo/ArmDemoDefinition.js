/**
 * EX2 · Six-Axis Arm Demo: the kit's six-axis arm (createSixAxisArm) at work.
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the conveyor centre line,
 * +Z is the operator (front) side, Y is up and the floor is y = 0.
 *
 * Each cycle a part rides the conveyor to the pick point, the arm swings it round to the table
 * beside the conveyor and sets it into the next slot of a 2 × 3 tray, turned a quarter turn. A
 * full tray is swapped for an empty one.
 */
export const ARM_DEMO = {
  code: 'EX2',
  title: 'Six-Axis Arm Demo',
  bounds: { minX: -2.4, maxX: 2.6, minZ: -1.7, maxZ: 1.6 },
  conveyor: { start: -2.2, end: 0.5, beltHeight: 0.9, strandZ: 0.09, strandWidth: 0.035, carrierLength: 0.3, speed: 0.45, ramp: 0.4 },
  // Length along X, height, width along Z: gripped across its width, placed turned 90°.
  part: { size: [0.16, 0.07, 0.1], spawnX: -2.0, pickX: 0.25 },
  // The arm faces the front (heading −π/2 turns its +X to +Z). Its tool-down reach at clearY is
  // about 0.5–1.3 m from the base axis: the pick point is 1.0 m away, the tray slots 0.8–1.2 m.
  arm: { position: [0.95, 0, -0.75], heading: -Math.PI / 2, maxGap: 0.18, home: { x: 0.95, y: 1.25, z: 0.05, yaw: 0 } },
  tray: { center: [1.65, 0], tableHeight: 0.72, columns: 2, rows: 3, pitchX: 0.14, pitchZ: 0.2, swapZ: 0.55 },
  grip: { gap: 0.1, open: 0.16 },
  placeYaw: Math.PI / 2,
  clearY: 1.1,
  timing: { approach: 0.7, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 1.0, place: 0.45, release: 0.2, home: 0.7, traySwap: 1.8 },
};

export const ARM_STATES = Object.freeze({ IDLE: 'IDLE', INFEED: 'INFEED', PICKING: 'PICKING', TRAY_SWAP: 'TRAY_SWAP' });
