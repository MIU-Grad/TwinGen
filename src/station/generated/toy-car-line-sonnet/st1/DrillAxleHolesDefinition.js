// ST1 · Drill axle holes. The numbers of the station, in metres and seconds, station frame:
// +X along the belt, +Y up, +Z to the operator. A plain car rolls in to the drill, the overhead
// clamp presses it on the belt, the drill feeds through it for hole 1, slides along and drills
// hole 2, the clamp releases and the car rolls on.
export const STATES = Object.freeze({
  IDLE: 'IDLE',
  INFEED: 'INFEED',
  CLAMPING: 'CLAMPING',
  DRILLING: 'DRILLING',
  OUTPUT: 'OUTPUT',
  WAITING: 'WAITING',
  HOLDING: 'HOLDING',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516',
  INFEED: '#4fb3e8',
  CLAMPING: '#d6e4ec',
  DRILLING: '#5d8de0',
  OUTPUT: '#39c46a',
  WAITING: '#f2a516',
  HOLDING: '#f2a516',
});

export const DRILL_STATION = Object.freeze({
  code: 'ST1',
  title: 'Drill axle holes',
  color: '#8a5a2b',
  bounds: Object.freeze({ minX: -1.75, maxX: 1.75, minZ: -1.5, maxZ: 1.5 }),
  walkwayZ: 0.9,
  takes: 'body',
  gives: 'drilled',
  holeTotal: 2,
  ports: Object.freeze({
    input: Object.freeze({ at: [-0.3, 0.9, 0], edge: [-1.75, 0.9, 0] }),
    output: Object.freeze({ at: [0.3, 0.9, 0], edge: [1.75, 0.9, 0] }),
  }),
  belt: Object.freeze({ height: 0.9, width: 0.1, start: -1.75, end: 1.75, speed: 0.1, ramp: 0.2, workX: 0 }),
  holeX: Object.freeze([-0.03, 0.03]),
  carHeight: 0.045,
  panel: Object.freeze({ position: [-1.3, 0, 1.05], yaw: 17.2 }),
  stackLight: Object.freeze({ position: [1.4, 0, -0.6] }),
  sign: Object.freeze({ position: [0, 0, -1.05], height: 3.1 }),
  drill: Object.freeze({
    cabinet: Object.freeze({ x: [-0.4, 0.4], y: [0, 0.75], z: [0.15, 0.55] }),
    park: -0.2,
    axisY: 0.915,
    stroke: 0.14, // the head shifts this far towards +Z when backed out
    spin: 60, // rad/s of the bit while it turns
  }),
  clamp: Object.freeze({ openY: 1.0, closedY: 0.945, padHeight: 0.012, armTopY: 1.1 }),
  timing: Object.freeze({ stop: 0.4, clamp: 0.6, feed: 1.2, retract: 0.6, slide: 0.5, release: 0.5, wait: 0.5 }),
});
