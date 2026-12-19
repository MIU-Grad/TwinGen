// src/station/generated/coffee-capsule-line-sonnet/st3/InspectionDefinition.js
/**
 * ST3 · Inspection and boxing. A sealed capsule on its pocket carrier moves 0.2 m under the
 * camera and stops; the camera checks it for 1 s; the gantry packs a good capsule into the next
 * slot of a box of ten, or puts a bad one on the reject chute pad, where a pusher sends it into
 * the bin; the empty carrier leaves; a full box is closed and a new one erected.
 * Station frame: metres, product flows along +X, z = 0 is the belt, +Z is the operator side.
 */
export const INSPECTION = {
  code: 'ST3',
  title: 'Inspection and boxing',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.5, maxZ: 1.6 },
  belt: { height: 0.9, width: 0.18, carrierTop: 0.93, carrierSize: [0.12, 0.03, 0.12] },
  ports: { inputX: -0.2, outputX: 0.2, workX: 0 },
  capsule: { height: 0.05, mid: 0.025, grip: 0.04, open: 0.05 },
  conveyor: { distance: 0.2, speed: 0.5, ramp: 0.1 },
  gantry: { x: [-0.1, 0.85], z: [-0.6, 0.7], beamY: 2.3, maxGap: 0.1, home: { x: 0, y: 1.5, z: 0, yaw: 0 } },
  clearY: 1.12,
  pick: [0, 0.955, 0],
  boxTable: { center: [0.6, 0.55], carriageTop: 0.83, place: [0.6, 0.55], toolY: 0.859 },
  magazine: { center: [1.5, 0.55], plateTop: 0.31, blanks: 40, blankThickness: 0.00325 },
  outfeed: { center: [0.6, 0.85], top: 0.78 },
  reject: { pad: [0.6, 0.875, -0.45], padEnd: -0.51, slideEnd: [-0.8, 0.55], binFloor: 0.41, headRetracted: -0.365, stroke: 0.1 },
  boxSize: 10,
  rejectSerial: 7, // used when the product carries no data.reject: serial 7, 107, ...
  timing: { approach: 0.3, descend: 0.15, grip: 0.1, lift: 0.15, transfer: 0.5, place: 0.1, release: 0.1, check: 1, rise: 0.15, home: 0.25, push: 0.6, boxChange: 10, wait: 0.5, hold: 0.25 },
};

export const INSPECTION_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', INSPECTING: 'INSPECTING', PACKING: 'PACKING', REJECTING: 'REJECTING',
  BOX_CHANGE: 'BOX_CHANGE', OUTPUT: 'OUTPUT', FAULT: 'FAULT', WAITING: 'WAITING', HOLDING: 'HOLDING',
});
