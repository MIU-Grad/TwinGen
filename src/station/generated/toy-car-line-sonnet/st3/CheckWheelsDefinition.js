// ST3 · Check wheels. Numbers only (station frame: +X flow, z = 0 belt centre line, +Z operator).
// Process: a car rides in 0.45 m to stop under the camera, the camera counts its four wheels
// (3 s imaging + 2 s deciding), then a good car rides 0.45 m out; a car with a missing wheel is
// pushed by the paddle off the back of the belt down a chute into a bin.
export const CHECK = {
  code: 'ST3',
  title: 'Check wheels',
  color: '#2c8f6a',
  bounds: { minX: -1.75, maxX: 1.75, minZ: -1.45, maxZ: 1.55 },
  walkwayZ: 1.05,
  beltHeight: 0.9,
  beltWidth: 0.1,
  beltSpeed: 0.1,
  beltRamp: 0.2,
  ports: { input: { at: [-0.45, 0.9, 0], edge: [-1.75, 0.9, 0] }, output: { at: [0.45, 0.9, 0], edge: [1.75, 0.9, 0] } },
  railGap: 0.1, // half-length of the gap in both rails around x = 0
  car: { halfWidth: 0.023, rejectSerials: [2], rejectEvery: 20 },
  camera: {
    post: { x: -0.5, z: 0.3, size: 0.08, height: 1.25 },
    armY: 1.42,
    body: { size: [0.06, 0.12, 0.06], y0: 1.28 },
    lens: { radius: 0.015, length: 0.02 },
    ring: { outer: 0.045, inner: 0.016, thick: 0.012, y: 1.268 },
  },
  paddle: { restZ: 0.09, pushZ: -0.095, plate: [0.1, 0.04, 0.01], plateY: 0.925, capFrontZ: 0.25, capRearZ: 0.6 },
  chute: [[-0.052, 0.895], [-0.12, 0.88], [-0.3, 0.5]], // [z, top y] points of the chute surface
  bin: { center: [0, -0.48], size: [0.5, 0.45, 0.4], wall: 0.015 },
  timing: { carIn: 4.7, stop: 0.3, imaging: 3, decide: 2, release: 0.3, carOut: 4.7, push: 1.5, pushStroke: 1.0, return: 3.5, returnStroke: 1.0, wait: 0.5 },
  wheels: ['WheelFrontNear', 'WheelFrontFar', 'WheelRearNear', 'WheelRearFar'],
};

export const CHECK_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', CHECKING: 'CHECKING', REJECTING: 'REJECTING', OUTPUT: 'OUTPUT', WAITING: 'WAITING', HOLDING: 'HOLDING',
});
