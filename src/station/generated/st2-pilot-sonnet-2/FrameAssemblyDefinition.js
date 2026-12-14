// src/station/generated/st2-pilot-sonnet-2/FrameAssemblyDefinition.js
/**
 * ST2 · Frame Assembly (st2-pilot-sonnet-2): the numbers of the station, from its spec.
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the conveyor centre line,
 * +Z is the operator side. A carrier with a kitted 3D printer is brought to x = 0 and located; an
 * overhead gantry installs eight parts in the real build order (gripper), screws six of them down
 * (screwdriver), with four adjustments in between; then the carrier leaves. Alone, each carrier
 * rises from the return line at the input lift and is lowered again at the output lift.
 *
 * Part poses are in the product frame (origin at the bottom centre of the printer, on the carrier);
 * yaw / swing are in degrees as in the spec.
 */
export const FRAME_ASSEMBLY = {
  code: 'ST2',
  title: 'Frame Assembly',
  color: '#e0782a',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.5, maxZ: 1.6 },
  walkwayZ: 1.05,
  conveyor: { start: -2.2, end: 2.2, beltHeight: 0.85, strandZ: 0.24, strandWidth: 0.06, carrierLength: 1.2, stopX: 0, speed: 0.45, ramp: 0.35 },
  lifts: { inputX: -1.6, outputX: 1.6, drop: 0.5 },
  carrier: { size: [1.2, 0.03, 0.62], buildX: -0.31, trayX: 0.29, stripZ: 0.24 },
  product: { originAtWork: [-0.31, 0.888, 0], tray: { size: [0.6, 0.045, 0.6], at: [0.6, 0, 0], floor: 0.012, wall: 0.006 } },
  gantry: { x: [-0.75, 0.75], z: [-0.45, 0.45], beamY: 2.3, maxGap: 0.26, home: { x: 0, y: 1.75, z: 0, yaw: 0 }, openGap: 0.26 },
  presenter: { position: [1.72, 0, -1.05], table: [1.1, 0.36, 0.75], bowlSpacing: 0.38, bowlY: 0.85 },
  panel: { position: [-1.55, 0, 0.95], yaw: 0.3 },
  stackLight: { position: [1.95, 0, -0.55] },
  signZ: -1.05,
  timing: { rfid: 0.3, stopRaise: 0.3, rise: 0.9, locate: 0.4, release: 0.35, lower: 0.9, home: 0.7, belt: 0.6, eccentrics: 0.5, coupler: 0.4, squareness: 0.5 },
  pickPlace: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 },
  screw: { travel: 0.35, lower: 0.18, drive: 0.4, retract: 0.15 },
  headSize: { M3: [0.0028, 0.003], M4: [0.0035, 0.004], M5: [0.0043, 0.005] },
  screwTotal: 12,
  /** The build order. `placeName` is what the step labels call the part ("Placing <placeName>"). */
  parts: [
    {
      id: 'Motor_Z', name: 'Z motor assy', placeName: 'Z motor assy', pn: 'P1-210', size: [0.066, 0.068, 0.05],
      start: { at: [0.69, 0.037, -0.025], yaw: 0, swing: 0 }, end: { at: [-0.135, 0.077, 0.03] },
      grasp: [0, 0.021, 0], gripWidth: 0.047, travelHeight: 0.22,
      screws: [{ size: 'M4', at: [-0.035, -0.021, -0.018] }, { size: 'M4', at: [-0.035, -0.021, 0.018] }],
    },
    {
      id: 'Motor_Y', name: 'Y motor assy', placeName: 'Y motor assy', pn: 'P1-220', size: [0.087, 0.05, 0.042],
      start: { at: [0.77, 0.037, -0.025], yaw: 0, swing: 0 }, end: { at: [-0.045, 0.077, -0.19] },
      grasp: [0, 0.021, 0], gripWidth: 0.047, travelHeight: 0.22,
      screws: [{ size: 'M4', at: [-0.03, -0.021, 0] }, { size: 'M4', at: [0.033, -0.021, 0] }],
      adjust: { label: 'Y belt looped on motor pulley · tensioned', fastening: 'BELT', duration: 0.6 },
    },
    {
      id: 'Bed', name: 'Bed assy', placeName: 'bed assy', pn: 'P1-400', size: [0.235, 0.083, 0.247],
      start: { at: [0.7725, 0.081, -0.1775], yaw: 0, swing: 0 }, end: { at: [0, 0.09, 0] },
      grasp: [0.07, 0.017, 0], gripWidth: 0.24, travelHeight: 0.3,
      screws: [{ size: 'M3', at: [-0.018, 0.002, 0.12] }, { size: 'M3', at: [0.018, 0.002, 0.12] }],
    },
    {
      id: 'Upright_L', name: 'Left upright', placeName: 'left upright', pn: 'P1-110', size: [0.04, 0.404, 0.08],
      start: { at: [0.34, 0.032, 0], yaw: 90, swing: 90 }, end: { at: [-0.16, 0.256, -0.035] },
      grasp: [0, 0.17, 0], gripWidth: 0.045, travelHeight: 0.53,
      screws: [{ size: 'M5', at: [0, -0.2, -0.034] }, { size: 'M5', at: [0, -0.2, 0.034] }],
    },
    {
      id: 'Upright_R', name: 'Right upright', placeName: 'right upright', pn: 'P1-111', size: [0.04, 0.404, 0.08],
      start: { at: [0.43, 0.032, 0], yaw: 90, swing: 90 }, end: { at: [0.16, 0.256, -0.035] },
      grasp: [0, 0.17, 0], gripWidth: 0.045, travelHeight: 0.53,
      screws: [{ size: 'M5', at: [0, -0.2, -0.034] }, { size: 'M5', at: [0, -0.2, 0.034] }],
    },
    {
      id: 'XGantry', name: 'X-axis assy', placeName: 'X-axis assy', pn: 'P1-300', size: [0.423, 0.08, 0.12],
      start: { at: [0.605, 0.052, 0], yaw: 90, swing: 0 }, end: { at: [0, 0.245, 0.001] },
      grasp: [0.09, 0.015, 0], gripWidth: 0.025, travelHeight: 0.56, screws: [],
      adjust: { label: 'Setting V-wheel eccentric nuts', fastening: 'ECCENTRICS', duration: 0.5 },
    },
    {
      id: 'LeadScrew', name: 'Z lead screw', placeName: 'Z lead screw', pn: 'P1-230', size: [0.008, 0.33, 0.008],
      start: { at: [0.525, 0.016, 0], yaw: 90, swing: 90 }, end: { at: [-0.135, 0.275, 0.03] },
      grasp: [0, 0.13, 0], gripWidth: 0.012, travelHeight: 0.62, screws: [], turns: 5, turnDepth: 0.04,
      adjust: { label: 'Tightening Z coupler set screws', fastening: 'COUPLER', duration: 0.4 },
    },
    {
      id: 'TopBar', name: 'Top bar', placeName: 'top bar', pn: 'P1-120', size: [0.36, 0.092, 0.1],
      start: { at: [0.49, 0.022, 0], yaw: 90, swing: 0 }, end: { at: [0, 0.466, -0.035] },
      grasp: [0.09, 0, 0], gripWidth: 0.025, travelHeight: 0.55,
      screws: [{ size: 'M5', at: [-0.16, 0.01, 0] }, { size: 'M5', at: [0.16, 0.01, 0] }],
    },
  ],
  /** Parts that only ride along in the kit tray (fitted at ST3), with their tray poses. */
  riders: [
    { id: 'ElectronicsBox', name: 'Mainboard enclosure', pn: 'P1-500', at: [0.775, 0.032, 0.05], yaw: 90 },
    { id: 'PSU', name: 'Power supply', pn: 'P1-510', at: [0.775, 0.032, 0.155], yaw: 90 },
    { id: 'PrintHead', name: 'Hotend assy', pn: 'P1-600', at: [0.85, 0.058, -0.025], yaw: 0 },
    { id: 'Display', name: 'LCD module', pn: 'P1-520', at: [0.72, 0.0395, 0.255], yaw: 0 },
    { id: 'Harness', name: 'Cable harness', pn: 'P1-530', at: [0.84, 0.015, 0.255], yaw: 0 },
  ],
  baseFrameAt: [0, 0.032, 0],
};

export const FRAME_STATES = Object.freeze({
  IDLE: 'IDLE',
  INFEED: 'INFEED',
  FRAME_ASSEMBLY: 'FRAME_ASSEMBLY',
  FASTENING: 'FASTENING',
  ADJUSTING: 'ADJUSTING',
  OUTPUT: 'OUTPUT',
});

export const STATE_COLORS = {
  IDLE: '#f2a516',
  INFEED: '#4fb3e8',
  FRAME_ASSEMBLY: '#e3a52b',
  FASTENING: '#5d8de0',
  ADJUSTING: '#d6e4ec',
  OUTPUT: '#39c46a',
};
