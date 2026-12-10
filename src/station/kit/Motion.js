import * as THREE from 'three';

// Motion helpers shared by every station cycle: easing, tool-pose blending, the conveyor
// motion profile and the standard robot tool move.

/** Quintic ease: zero velocity and acceleration at both ends (smooth start/stop). */
export function smoother(t) {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/**
 * Blend between two tool poses { x, y, z, yaw } at fraction `t` (yaw takes the short way round).
 * Linear in `t`: pass `smoother(progress)` for an eased move.
 */
export function lerpTool(from, to, t) {
  const yawDelta = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw));
  return {
    x: THREE.MathUtils.lerp(from.x, to.x, t),
    y: THREE.MathUtils.lerp(from.y, to.y, t),
    z: THREE.MathUtils.lerp(from.z, to.z, t),
    yaw: from.yaw + yawDelta * t,
  };
}

/**
 * Conveyor motion profile: accelerate over `ramp` seconds, cruise at `speed` (m/s), decelerate
 * over `ramp` seconds, covering exactly `distance` metres. Duration of that move in seconds.
 */
export function trapezoidDuration(distance, speed, ramp) {
  return Math.abs(distance) / speed + ramp;
}

/** Distance covered `t` seconds into the move of `trapezoidDuration` (signed like `distance`). */
export function trapezoidTravel(t, distance, speed, ramp) {
  const sign = Math.sign(distance);
  const d = Math.abs(distance);
  const total = d / speed + ramp;
  const a = speed / ramp;
  let s;
  if (t <= ramp) s = 0.5 * a * t * t;
  else if (t >= total - ramp) s = d - 0.5 * a * Math.max(total - t, 0) ** 2;
  else s = 0.5 * speed * ramp + speed * (t - ramp);
  return sign * Math.min(s, d);
}

/**
 * Queues a tool move of a robot (anything with the tool interface: `state`, `setTool`) on a
 * cycle (anything with `queue(state, label, duration, status, callbacks)`), with the quintic
 * ease. The move starts from wherever the tool is when the step begins; `to` may give only some
 * of x / y / z / yaw. `onUpdate(progress, pose)` runs every frame after the tool has moved.
 * The tool goes in a straight line, unless the robot has its own `blend(from, to, t)` (the SCARA
 * swings round its column).
 */
export function queueToolMove(cycle, robot, to, state, label, duration, status = {}, onUpdate = null) {
  let from = null;
  cycle.queue(state, label, duration, status, {
    onStart: () => { from = { ...robot.state }; },
    onUpdate: (progress) => {
      const target = { ...from, ...to };
      const t = smoother(progress);
      const pose = robot.blend ? robot.blend(from, target, t) : lerpTool(from, target, t);
      robot.setTool(pose);
      onUpdate?.(progress, pose);
    },
  });
}
