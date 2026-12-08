import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createKitMaterials } from './Materials.js';
import { createSixAxisArm, robotOf } from './Robots.js';

// The six-axis arm is built in code, described in the Rig format and moved by the project's IK
// solver (plan step 7). These tests hold it to the same tool interface as the SCARA and the
// gantry, inside a station that is moved and turned like one placed in a line.

// The gripper's LED and the materials draw on canvases; Node has none.
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => new Proxy({}, { get: () => () => ({ width: 1 }) }) }) };

const materials = createKitMaterials();
const DOWN = new THREE.Vector3(0, -1, 0);

/** A station root placed somewhere in a hall, turned, with an arm in it. */
function armInStation(options = {}) {
  const station = new THREE.Group();
  station.name = 'Station';
  station.position.set(4, 0, -3);
  station.rotation.y = 0.7;
  const arm = createSixAxisArm({ materials, position: [0.5, 0, -0.6], heading: 0.4, ...options });
  station.add(arm.root);
  return { station, arm };
}

/** Where the tool really is (station space): position, pointing direction, finger direction. */
function measuredTool(station, arm) {
  arm.tool.updateWorldMatrix(true, false);
  const inverse = station.matrixWorld.clone().invert();
  return {
    point: station.worldToLocal(arm.tool.getWorldPosition(new THREE.Vector3())),
    pointing: DOWN.clone().transformDirection(arm.tool.matrixWorld).transformDirection(inverse),
    fingers: new THREE.Vector3(0, 0, 1).transformDirection(arm.tool.matrixWorld).transformDirection(inverse),
  };
}

/** A station-space point at `distance` from the arm's base axis, `angle` (rad) off its heading. */
function around(arm, distance, angle, y) {
  const heading = arm.root.rotation.y + angle;
  return { x: arm.root.position.x + distance * Math.cos(heading), y, z: arm.root.position.z - distance * Math.sin(heading) };
}

describe('six-axis arm (createSixAxisArm)', () => {
  it('is described in the Rig format with every part found', () => {
    const { arm } = armInStation();
    expect(arm.rig.warnings).toEqual([]);
    expect(arm.rig.joints.map((joint) => joint.id)).toEqual(['a1', 'a2', 'a3', 'a4', 'a5', 'a6']);
    arm.rig.joints.forEach((joint) => expect(joint.parts.length, joint.id).toBe(1));
    expect(robotOf(arm.root)).toBe(arm);
    let unnamed = 0;
    arm.root.traverse((object) => { if (!object.name) unnamed += 1; });
    expect(unnamed).toBe(0);
  });

  it('reaches targets all round its working zone, tool straight down, fingers along yaw', () => {
    const { station, arm } = armInStation();
    let count = 0;
    [0.5, 0.8, 1.1, 1.3].forEach((distance) => [0.1, 0.5, 0.9, 1.1].forEach((y) => [-2.5, -1.2, 0, 1.2, 2.5].forEach((angle) => {
      const yaw = angle * 0.7 + distance;
      arm.setTool({ ...around(arm, distance, 0, 0.9), yaw: 0 });
      arm.setTool({ ...around(arm, distance, angle, y), yaw });
      const target = around(arm, distance, angle, y);
      const tool = measuredTool(station, arm);
      const label = `${distance} m, ${y} m high, ${angle} rad`;
      expect(arm.state.reachable, label).toBe(true);
      expect(tool.point.distanceTo(new THREE.Vector3(target.x, target.y, target.z)), label).toBeLessThan(0.001);
      expect(THREE.MathUtils.radToDeg(tool.pointing.angleTo(DOWN)), label).toBeLessThan(0.5);
      const wanted = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      expect(THREE.MathUtils.radToDeg(tool.fingers.angleTo(wanted)), label).toBeLessThan(0.5);
      count += 1;
    })));
    expect(count).toBe(80);
  });

  it('moves smoothly through a pick-and-place cycle: no jumps, no flips', () => {
    const { station, arm } = armInStation();
    const waypoints = [
      around(arm, 1.0, 0, 0.95), around(arm, 1.0, 0, 0.6), around(arm, 1.0, 0, 1.1),
      around(arm, 0.9, 1.5, 1.1), around(arm, 0.9, 1.5, 0.75), around(arm, 0.9, 1.5, 1.1),
      around(arm, 1.0, -0.6, 1.1), around(arm, 1.0, -0.6, 0.3), around(arm, 1.0, -0.6, 1.1),
      around(arm, 1.3, 0.2, 0.5), around(arm, 0.6, 0, 0.3), around(arm, 1.0, 0, 0.95),
    ];
    arm.setTool({ ...waypoints[0], yaw: 0 });
    let largestStep = 0;
    for (let index = 1; index < waypoints.length; index += 1) {
      const [from, to] = [waypoints[index - 1], waypoints[index]];
      for (let frame = 1; frame <= 30; frame += 1) {
        const t = frame / 30;
        const before = arm.joints();
        const pose = { x: THREE.MathUtils.lerp(from.x, to.x, t), y: THREE.MathUtils.lerp(from.y, to.y, t), z: THREE.MathUtils.lerp(from.z, to.z, t), yaw: (index - 1 + t) * 0.3 };
        arm.setTool(pose);
        expect(arm.state.reachable, `segment ${index}, frame ${frame}`).toBe(true);
        expect(measuredTool(station, arm).point.distanceTo(new THREE.Vector3(pose.x, pose.y, pose.z))).toBeLessThan(0.001);
        const after = arm.joints();
        Object.keys(after).forEach((id) => { largestStep = Math.max(largestStep, Math.abs(after[id] - before[id])); });
        expect(Math.abs(after.a4), 'the wrist never flips').toBeLessThan(90);
      }
    }
    expect(arm.state.jumps).toBe(0);
    expect(largestStep).toBeLessThan(20);
  });

  it('reports targets out of reach, and reaches again once they are back inside', () => {
    const { station, arm } = armInStation();
    arm.setTool(around(arm, 1.0, 0, 0.9));
    arm.setTool(around(arm, 1.0, 0, 0.9 + 0.02));
    expect(arm.state.reachable).toBe(true);
    // Too far: a straight run outwards until it is past the arm's reach.
    for (let distance = 1.0; distance <= 2.2; distance += 0.02) arm.setTool(around(arm, distance, 0, 0.9));
    expect(arm.state.reachable).toBe(false);
    const tool = measuredTool(station, arm).point;
    expect(Number.isFinite(tool.x + tool.y + tool.z)).toBe(true);
    // Back inside: reachable again.
    for (let distance = 2.2; distance >= 1.0; distance -= 0.02) arm.setTool(around(arm, distance, 0, 0.9));
    expect(arm.state.reachable).toBe(true);
    // Behind the base, past A1's ±170°.
    arm.setTool(around(arm, 1.0, Math.PI, 0.9));
    expect(arm.state.reachable).toBe(false);
  });

  it('gives the same pose for the same target, whatever it did before (placements)', () => {
    const { arm } = armInStation();
    const home = { ...around(arm, 0.9, 0.3, 1.0), yaw: 0.2 };
    arm.setTool(home);
    const first = arm.joints();
    for (let frame = 0; frame <= 60; frame += 1) arm.setTool({ ...around(arm, 1.2, -1.3 + frame * 0.04, 0.4), yaw: frame * 0.1 });
    arm.setTool(home);
    const again = arm.joints();
    Object.keys(first).forEach((id) => expect(again[id], id).toBeCloseTo(first[id], 1));
  });

  it('counts a jump when a joint turns much more than the tool moved', () => {
    const { arm } = armInStation();
    arm.setTool(around(arm, 1.0, 0, 0.9));
    expect(arm.state.jumps).toBe(0);
    // Force A4 to the far side behind the solver's back: the next small move has to swing it back.
    arm.rig.setValues({ a4: 170, a6: arm.rig.getValue('a6') + 180 });
    arm.setTool(around(arm, 1.0, 0, 0.91));
    expect(arm.state.jumps).toBe(1);
    expect(arm.state.lastJump.joint).toMatch(/a4|a6/);
  });

  it('is quick enough to solve every frame', () => {
    const { arm } = armInStation();
    arm.setTool(around(arm, 1.0, 0, 0.9));
    const started = performance.now();
    for (let frame = 0; frame < 300; frame += 1) arm.setTool({ ...around(arm, 1.0, frame * 0.005, 0.9 - 0.3 * Math.sin(frame / 20)), yaw: frame * 0.01 });
    const perCall = (performance.now() - started) / 300;
    expect(perCall).toBeLessThan(10);
  });
});
