// ST2 · Frame Assembly (pilot): the numbers only.
// A carrier with a kitted printer is lifted onto the conveyor, indexed at the work position and
// located. One overhead gantry installs eight parts in the real build order, screwing each down
// (12 screws in all) with four adjustments between, then the carrier leaves and is lowered.
// Frames: station space has the origin at the floor on the conveyor centre line; the printer frame
// has its origin at the bottom centre of the printer on the carrier top, at the build zone.
const D = Math.PI / 180;

export const ST2 = {
  code: 'ST2',
  title: 'Frame Assembly',
  color: '#e0782a',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.5, maxZ: 1.6 },
  walkwayZ: 1.05,
  conveyor: { start: -2.2, end: 2.2, beltHeight: 0.85, strandZ: 0.24, strandWidth: 0.06, carrierLength: 1.2, stopX: 0, speed: 0.45, ramp: 0.35, travel: 1.6 },
  carrier: { size: [1.2, 0.03, 0.62], buildX: -0.31, trayX: 0.29, lift: 0.008, riseDepth: 0.5 },
  // Printer origin in station space at the work position (carrier lifted 8 mm).
  workOrigin: [-0.31, 0.888, 0],
  tray: { size: [0.6, 0.045, 0.6], floor: 0.012, wall: 0.006, foam: 0.006, printerX: 0.6 },
  gantry: { x: [-0.75, 0.75], z: [-0.45, 0.45], beamY: 2.3, maxGap: 0.26, home: { x: 0, y: 1.75, z: 0, yaw: 0 } },
  presenter: { position: [1.72, 0, -1.05], table: [1.1, 0.36, 0.75], bowlX: [-0.38, 0, 0.38], bowlY: 0.85, sizes: ['M3', 'M4', 'M5'] },
  controlPanel: { position: [-1.55, 0, 0.95], yaw: 17.2 * D },
  stackLight: { position: [1.95, 0, -0.55] },
  sign: { z: -1.05 },
  units: { prefix: 'P1-', parts: 8, screws: 12 },
  pickPlace: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 },
  screwTiming: { travel: 0.35, lower: 0.18, drive: 0.4, retract: 0.15 },
  timing: { rfid: 0.3, stop: 0.3, locate: 0.4, release: 0.35, rise: 0.9, lower: 0.9, home: 0.7, belt: 0.6, eccentrics: 0.5, coupler: 0.4, squareness: 0.5 },
  // Parts in build order. Positions in printer space (origin of the part, see St2Printer.js);
  // `grasp` is the tool point relative to the part origin; yaw/swing in radians.
  // `step` is the name used in the step labels ("Placing <step>").
  parts: [
    { id: 'Motor_Z', name: 'Z motor assy', step: 'Z motor assy', start: [0.69, 0.037, -0.025], end: [-0.135, 0.077, 0.03], yaw: 0, swing: 0, grasp: [0, 0.021, 0], grip: 0.047, travel: 0.22, screws: [[-0.035, -0.021, -0.018], [-0.035, -0.021, 0.018]], screwSize: 'M4' },
    { id: 'Motor_Y', name: 'Y motor assy', step: 'Y motor assy', start: [0.77, 0.037, -0.025], end: [-0.045, 0.077, -0.19], yaw: 0, swing: 0, grasp: [0, 0.021, 0], grip: 0.047, travel: 0.22, screws: [[-0.03, -0.021, 0], [0.033, -0.021, 0]], screwSize: 'M4', after: 'belt' },
    { id: 'Bed', name: 'Bed assy', step: 'bed assy', start: [0.7725, 0.081, -0.1775], end: [0, 0.09, 0], yaw: 0, swing: 0, grasp: [0.07, 0.017, 0], grip: 0.24, travel: 0.3, screws: [[-0.018, 0.002, 0.12], [0.018, 0.002, 0.12]], screwSize: 'M3' },
    { id: 'Upright_L', name: 'Left upright', step: 'left upright', start: [0.34, 0.032, 0], end: [-0.16, 0.256, -0.035], yaw: 90 * D, swing: 90 * D, grasp: [0, 0.17, 0], grip: 0.045, travel: 0.53, screws: [[0, -0.2, -0.03], [0, -0.2, 0.03]], screwSize: 'M5' },
    { id: 'Upright_R', name: 'Right upright', step: 'right upright', start: [0.43, 0.032, 0], end: [0.16, 0.256, -0.035], yaw: 90 * D, swing: 90 * D, grasp: [0, 0.17, 0], grip: 0.045, travel: 0.53, screws: [[0, -0.2, -0.03], [0, -0.2, 0.03]], screwSize: 'M5' },
    { id: 'XGantry', name: 'X-axis assy', step: 'X-axis assy', start: [0.605, 0.052, 0], end: [0, 0.245, 0.001], yaw: 90 * D, swing: 0, grasp: [0.09, 0.015, 0], grip: 0.025, travel: 0.56, screws: [], after: 'eccentrics' },
    { id: 'LeadScrew', name: 'Z lead screw', step: 'Z lead screw', start: [0.525, 0.016, 0], end: [-0.135, 0.275, 0.03], yaw: 90 * D, swing: 90 * D, grasp: [0, 0.13, 0], grip: 0.012, travel: 0.62, screws: [], turns: 5, after: 'coupler' },
    { id: 'TopBar', name: 'Top bar', step: 'top bar', start: [0.49, 0.022, 0], end: [0, 0.466, -0.035], yaw: 90 * D, swing: 0, grasp: [0.09, 0, 0], grip: 0.025, travel: 0.55, screws: [[-0.16, 0.01, 0], [0.16, 0.01, 0]], screwSize: 'M5' },
  ],
  // Fixed (not handled) kit parts: lie in the tray, only ride along.
  kitParts: [
    { id: 'ElectronicsBox', name: 'Mainboard enclosure', at: [0.775, 0.032, 0.05], yaw: 90 * D, size: [0.118, 0.047, 0.162] },
    { id: 'PSU', name: 'Power supply', at: [0.775, 0.032, 0.155], yaw: 90 * D, size: [0.136, 0.047, 0.206] },
    { id: 'PrintHead', name: 'Hotend assy', at: [0.85, 0.058, -0.025], yaw: 0, size: [0.059, 0.081, 0.038] },
    { id: 'Display', name: 'LCD module', at: [0.72, 0.0395, 0.255], yaw: 0, size: [0.122, 0.058, 0.03] },
    { id: 'Harness', name: 'Cable harness', at: [0.84, 0.015, 0.255], yaw: 0, size: [0.06, 0.03, 0.055] },
  ],
  adjust: [
    { id: 'y-belt', label: 'Y belt looped on motor pulley · tensioned', fastening: 'BELT', key: 'belt' },
    { id: 'eccentrics', label: 'Setting V-wheel eccentric nuts', fastening: 'ECCENTRICS', key: 'eccentrics' },
    { id: 'coupler', label: 'Tightening Z coupler set screws', fastening: 'COUPLER', key: 'coupler' },
  ],
};

export const ST2_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', FRAME_ASSEMBLY: 'FRAME_ASSEMBLY', FASTENING: 'FASTENING', ADJUSTING: 'ADJUSTING', OUTPUT: 'OUTPUT',
});
