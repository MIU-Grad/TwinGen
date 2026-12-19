// ST2 · Foil lid sealing. Numbers only (from spec.json).
// A filled capsule in its pocket carrier is indexed to a stop finger at x = 0; a SCARA places a foil
// lid from the magazine on the capsule mouth, goes home; a heated seal head presses the rim 0.9 s;
// the carrier is released to the belt at the output port.
export const ST2 = {
  code: 'ST2',
  title: 'Foil lid sealing',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.5, maxZ: 1.6 },
  walkwayZ: 1.05,
  beltHeight: 0.9,
  beltWidth: 0.18,
  carrier: { size: [0.12, 0.03, 0.12], ringInner: 0.023, ringOuter: 0.028, ringHeight: 0.003 },
  workY: 0.93,
  ports: { input: { at: [-0.3, 0.9, 0], edge: [-2.35, 0.9, 0] }, output: { at: [0.3, 0.9, 0], edge: [2.35, 0.9, 0] } },
  stop: { x: 0.0675, z: 0.085, lowerBy: 0.045 },
  magazine: { x: -0.6, z: -0.3, topLidY: 0.9515 },
  lid: { size: [0.044, 0.003, 0.044], grip: [0, 0.0015, 0], gripWidth: 0.012, openGap: 0.04, travelHeight: 0.18, endAt: [0, 0.0515, 0] },
  scara: { position: [-0.3, 0, -0.45], links: [0.35, 0.3], armHeight: 1.3, maxGap: 0.1, home: { x: -0.3, y: 1.1, z: -0.2, yaw: 0 } },
  press: { column: [0.36, -0.24], headUp: 1.45, drop: 0.467, cylinderBottom: 1.52 },
  panel: { position: [-1.55, 0, 0.95], yaw: 0.3 },
  stackLight: { position: [1.95, 0, -0.55] },
  timing: {
    locate: 0.4, release: 0.5, retractRise: 0.1, retractHome: 0.2, lower: 0.3, press: 0.9, raise: 0.3, wait: 0.5,
    pick: { approach: 0.2, descend: 0.1, grip: 0.1, lift: 0.1, transfer: 0.35, place: 0.15, release: 0.1 },
  },
  sealTemp: 150,
};

export const ST2_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', LID_PLACING: 'LID_PLACING', SEALING: 'SEALING', OUTPUT: 'OUTPUT',
  FAULT: 'FAULT', WAITING: 'WAITING', HOLDING: 'HOLDING',
});
