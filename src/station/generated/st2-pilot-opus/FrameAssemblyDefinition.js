// src/station/generated/st2-pilot-opus/FrameAssemblyDefinition.js
/**
 * ST2 · Frame Assembly (pilot): built from spec.json in this folder.
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the conveyor centre line,
 * +Z is the operator (front) side, Y is up and the floor is y = 0.
 *
 * Each cycle a work carrier with a kitted desktop 3D printer rises from the return line, rides to
 * the work position and is located. An overhead gantry installs eight parts from the kit tray in
 * the real build order (Z motor, Y motor, bed, uprights, X axis, lead screw, top bar), its
 * automatic screwdriver drives the twelve screws, then the carrier leaves and is lowered.
 */
const DEG = Math.PI / 180;

export const FRAME_ASSEMBLY = {
  code: 'ST2',
  title: 'Frame Assembly',
  color: '#e0782a',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.5, maxZ: 1.6 },
  walkwayZ: 1.05,
  conveyor: { start: -2.2, end: 2.2, beltHeight: 0.85, strandZ: 0.24, strandWidth: 0.06, carrierLength: 1.2, stopX: 0, speed: 0.45, ramp: 0.35 },
  ports: { inX: -1.6, outX: 1.6, returnDrop: 0.5 },
  lifts: { inX: -1.6, outX: 1.6 },
  carrier: { size: [1.2, 0.03, 0.62], buildX: -0.31 },
  // Printer frame origin when the carrier is located at the work position.
  printerOrigin: [-0.31, 0.888, 0],
  tray: { at: [0.6, 0, 0], size: [0.6, 0.045, 0.6], floor: 0.012, wall: 0.006, foam: 0.008 },
  gantry: { x: [-0.75, 0.75], z: [-0.45, 0.45], beamY: 2.3, maxGap: 0.26, openGap: 0.26, home: { x: 0, y: 1.75, z: 0, yaw: 0 } },
  presenter: { tableAt: [1.72, -1.05], table: { length: 1.1, width: 0.36, height: 0.8 }, bowlPitch: 0.38, bowl: { top: 0.13, bottom: 0.09, height: 0.1, driveHeight: 0.03 }, sizes: ['M3', 'M4', 'M5'] },
  controlPanel: { at: [-1.55, 0.95], yaw: 17.2 * DEG },
  stackLight: { at: [1.95, -0.55] },
  timing: {
    rise: 0.9, stop: 0.3, locate: 0.4, rfid: 0.3, release: 0.35, lower: 0.9, home: 0.7,
    pickPlace: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 },
    belt: 0.6, eccentrics: 0.5, coupler: 0.4, squareness: 0.5,
  },
  leadScrewTurns: 5,
  // Parts the gantry installs, in build order. Positions in printer space (spec), angles radians.
  parts: [
    { id: 'Motor_Z', name: 'Z motor assy', label: 'Z motor assy', size: [0.066, 0.068, 0.05], start: { at: [0.69, 0.037, -0.025], yaw: 0, swing: 0 }, end: [-0.135, 0.077, 0.03], grasp: [0, 0.021, 0], gap: 0.047, travel: 0.22, screws: [['M4', [-0.035, -0.021, -0.018]], ['M4', [-0.035, -0.021, 0.018]]] },
    { id: 'Motor_Y', name: 'Y motor assy', label: 'Y motor assy', size: [0.087, 0.05, 0.042], start: { at: [0.77, 0.037, -0.025], yaw: 0, swing: 0 }, end: [-0.045, 0.077, -0.19], grasp: [0, 0.021, 0], gap: 0.047, travel: 0.22, screws: [['M4', [-0.03, -0.021, 0]], ['M4', [0.033, -0.021, 0]]], after: 'belt' },
    { id: 'Bed', name: 'Bed assy', label: 'bed assy', size: [0.235, 0.083, 0.247], start: { at: [0.7725, 0.081, -0.1775], yaw: 0, swing: 0 }, end: [0, 0.09, 0], grasp: [0.07, 0.017, 0], gap: 0.24, travel: 0.3, screws: [['M3', [-0.018, 0.002, 0.12]], ['M3', [0.018, 0.002, 0.12]]] },
    { id: 'Upright_L', name: 'Left upright', label: 'left upright', size: [0.04, 0.404, 0.08], start: { at: [0.34, 0.032, 0], yaw: 90 * DEG, swing: 90 * DEG }, end: [-0.16, 0.256, -0.035], grasp: [0, 0.17, 0], gap: 0.045, travel: 0.53, screws: [['M5', [0, -0.2, -0.03]], ['M5', [0, -0.2, 0.03]]] },
    { id: 'Upright_R', name: 'Right upright', label: 'right upright', size: [0.04, 0.404, 0.08], start: { at: [0.43, 0.032, 0], yaw: 90 * DEG, swing: 90 * DEG }, end: [0.16, 0.256, -0.035], grasp: [0, 0.17, 0], gap: 0.045, travel: 0.53, screws: [['M5', [0, -0.2, -0.03]], ['M5', [0, -0.2, 0.03]]] },
    { id: 'XGantry', name: 'X-axis assy', label: 'X-axis assy', size: [0.423, 0.08, 0.12], start: { at: [0.605, 0.052, 0], yaw: 90 * DEG, swing: 0 }, end: [0, 0.245, 0.001], grasp: [0.09, 0.015, 0], gap: 0.025, travel: 0.56, screws: [], after: 'eccentrics' },
    { id: 'LeadScrew', name: 'Z lead screw', label: 'Z lead screw', size: [0.008, 0.33, 0.008], start: { at: [0.525, 0.016, 0], yaw: 90 * DEG, swing: 90 * DEG }, end: [-0.135, 0.275, 0.03], grasp: [0, 0.13, 0], gap: 0.012, travel: 0.62, screws: [], after: 'coupler', turns: true },
    { id: 'TopBar', name: 'Top bar', label: 'top bar', size: [0.36, 0.092, 0.1], start: { at: [0.49, 0.022, 0], yaw: 90 * DEG, swing: 0 }, end: [0, 0.466, -0.035], grasp: [0.09, 0, 0], gap: 0.025, travel: 0.55, screws: [['M5', [-0.16, 0.01, 0]], ['M5', [0.16, 0.01, 0]]] },
  ],
  // Parts that only ride along in the tray (fitted at ST3).
  passengers: [
    { id: 'ElectronicsBox', at: [0.775, 0.032, 0.05], yaw: 90 * DEG },
    { id: 'PSU', at: [0.775, 0.032, 0.155], yaw: 90 * DEG },
    { id: 'PrintHead', at: [0.85, 0.058, -0.025], yaw: 0 },
    { id: 'Display', at: [0.72, 0.0395, 0.255], yaw: 0 },
    { id: 'Harness', at: [0.84, 0.015, 0.255], yaw: 0 },
  ],
  baseFrameAt: [0, 0.032, 0],
  adjust: {
    belt: { label: 'Y belt looped on motor pulley · tensioned', fastening: 'BELT' },
    eccentrics: { label: 'Setting V-wheel eccentric nuts', fastening: 'ECCENTRICS' },
    coupler: { label: 'Tightening Z coupler set screws', fastening: 'COUPLER' },
  },
};

export const FRAME_STATES = Object.freeze({
  IDLE: 'IDLE',
  INFEED: 'INFEED',
  FRAME_ASSEMBLY: 'FRAME_ASSEMBLY',
  FASTENING: 'FASTENING',
  ADJUSTING: 'ADJUSTING',
  OUTPUT: 'OUTPUT',
});

export const FRAME_STATE_COLORS = {
  IDLE: '#f2a516', INFEED: '#4fb3e8', FRAME_ASSEMBLY: '#e3a52b', FASTENING: '#5d8de0', ADJUSTING: '#d6e4ec', OUTPUT: '#39c46a',
};
