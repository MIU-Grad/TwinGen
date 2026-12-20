// ST2 · Paint booth (car-paint-line-sonnet-3-st2).
// A skid with a treated body moves 1.0 m into the booth, two six-axis arms spray primer, base coat
// and clear coat (three sweeps each, the body's colour blending with each pass), then the skid
// moves 1.0 m out. Numbers only; station frame in metres and seconds, +X flow, +Z operator side.
export const BOOTH = {
  code: 'ST2',
  title: 'Paint booth',
  bounds: { minX: -4.2, maxX: 4.2, minZ: -2.9, maxZ: 3.2 },
  walkwayZ: 3,
  beltHeight: 0.9,
  skidTopHeight: 1.05,
  inputX: -1,
  workX: 0,
  outputX: 1,
  conveyor: { start: -4.2, end: 4.2, width: 2, speed: 0.15, ramp: 0.3 },
  walls: { halfLength: 2.75, rearZ: -2.25, frontZ: 2.25, thickness: 0.1, height: 2.85, endThickness: 0.15, openingWidth: 2.4, openingHeight: 2.6 },
  roof: { size: [5.8, 0.15, 4.6], y: 2.85 },
  platform: { size: [0.5, 0.9, 0.5], plate: [0.6, 0.04, 0.6] },
  arms: {
    front: { id: 'FrontArm', gun: 'FrontSprayGun', base: [0, 0.9, 1.9], heading: Math.PI / 2, home: { x: 0, y: 1.9, z: 1.3, yaw: 0 }, side: 1 },
    rear: { id: 'RearArm', gun: 'RearSprayGun', base: [0, 0.9, -1.9], heading: -Math.PI / 2, home: { x: 0, y: 1.9, z: -1.3, yaw: Math.PI }, side: -1 },
  },
  spray: { xMin: -0.8, xMax: 0.8, rows: [2.2, 1.85, 1.5], coneLength: 0.25, coneR0: 0.06, coneR1: 0.2, nozzleReach: 0.15 },
  coats: {
    primer: { name: 'PRIMER', state: 'PRIMING', coat: 'primer', from: 'treated', cone: 0x1f7a4a, label: 'Spraying primer', move: 'Arms moving to primer start' },
    base: { name: 'BASE COAT', state: 'BASE_COATING', coat: 'base', from: 'primer', cone: 0xd93a2f, label: 'Spraying base coat', move: 'Arms moving to base coat start' },
    clear: { name: 'CLEAR COAT', state: 'CLEAR_COATING', coat: 'clear', from: 'base', cone: 0x7cc4ee, label: 'Spraying clear coat', move: 'Arms moving to clear coat start' },
  },
  timing: { skid: 7, move: 2, spray: 13, home: 1, wait: 0.5, hold: 0.25 },
};

export const BOOTH_STATES = Object.freeze({
  IDLE: 'IDLE',
  INFEED: 'INFEED',
  PRIMING: 'PRIMING',
  BASE_COATING: 'BASE_COATING',
  CLEAR_COATING: 'CLEAR_COATING',
  OUTPUT: 'OUTPUT',
  WAITING: 'WAITING',
  HOLDING: 'HOLDING',
});
