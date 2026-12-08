import * as THREE from 'three';
import { box, cylinder, group, roundedBox } from './Geometry.js';
import { createLampMaterial, setLamp } from './Materials.js';

/*
 * Procedural robots: a SCARA arm and a Cartesian gantry, built from the Geometry helpers.
 *
 * Both expose the same tool interface, so a station cycle can move either one the same way:
 *   setTool({ x, y, z, yaw })  tool point in the robot's parent space (the station frame)
 *   setGrip(gap)               finger gap in metres (clamping across the tool's local Z)
 *   tool                       the tool group (things held are attached to it)
 * The tool point is the centre between the fingertips.
 * state.reachable turns false when the last setTool target was out of the robot's reach.
 */

// Robot interface by its root group, so checks can find the robots in a station (robotOf).
const ROBOTS = new WeakMap();

/** The robot interface built on this group (a robot's `root`), or null. */
export function robotOf(object) {
  return ROBOTS.get(object) ?? null;
}

function createFingerGripper(parent, materials, { fingerLength = 0.12, maxGap = 0.2, name = 'Gripper' } = {}) {
  const root = group(parent, name);
  roundedBox(root, [0.09, 0.05, Math.max(0.12, maxGap * 0.6)], [0, fingerLength + 0.025, 0], materials.machineGrey, 'Gripper body', 0.006);
  box(root, [0.05, 0.012, maxGap + 0.05], [0, fingerLength + 0.004, 0], materials.aluminium, 'Finger rail');
  const fingers = [-1, 1].map((side) => {
    const finger = group(root, `Finger ${side > 0 ? 'front' : 'rear'}`);
    roundedBox(finger, [0.04, fingerLength, 0.012], [0, fingerLength / 2, 0], materials.frameDark, 'Finger', 0.003);
    box(finger, [0.04, 0.03, 0.004], [0, 0.015, -side * 0.008], materials.rubber, 'Finger pad');
    return { finger, side };
  });
  // Grip-state LED.
  const led = createLampMaterial(0x39d353);
  cylinder(root, 0.008, 0.006, [0.046, fingerLength + 0.03, 0], led, 'Grip LED', { axis: 'x', segments: 12 });
  const api = {
    root,
    setGap(gap) {
      fingers.forEach(({ finger, side }) => { finger.position.z = side * (gap / 2 + 0.006); });
    },
    setHolding(holding) { setLamp(led, holding, 1.8); },
  };
  api.setGap(maxGap);
  api.setHolding(false);
  return api;
}

/**
 * Automatic screwdriver on the gripper's side (as on screwdriving gantries): a servo spindle with
 * a screw-feed tube; the bit rides on a pneumatic slide. The fed screw sits on the bit tip until
 * it is driven. Tool-local offset of the bit: `offset`; bit tip height `tipY(extend)`.
 */
function addToolScrewdriver(tool, materials, { fingerLength, offsetX = 0.13 }) {
  const root = group(tool, 'Screwdriver', [offsetX, 0, 0]);
  const bodyY = fingerLength + 0.02;
  box(root, [offsetX - 0.03, 0.02, 0.03], [-(offsetX - 0.03) / 2 - 0.02, bodyY + 0.01, 0], materials.aluminium, 'Screwdriver bracket');
  cylinder(root, 0.022, 0.12, [0, bodyY + 0.06, 0], materials.machineBlue, 'Spindle motor', { segments: 18 });
  cylinder(root, 0.016, 0.05, [0, bodyY - 0.025, 0], materials.machineGrey, 'Slide cylinder', { segments: 16 });
  cylinder(root, 0.004, 0.22, [0.03, bodyY + 0.09, 0], materials.guide, 'Screw feed tube', { segments: 8 });
  const bit = group(root, 'Bit');
  cylinder(bit, 0.009, 0.03, [0, 0.055, 0], materials.chrome, 'Bit holder', { segments: 14 });
  cylinder(bit, 0.0025, 0.04, [0, 0.02, 0], materials.stainless, 'Hex bit', { segments: 6 });
  const screw = group(bit, 'Fed screw');
  cylinder(screw, 0.0035, 0.003, [0, -0.0015, 0], materials.chrome, 'Screw head', { segments: 12 });
  cylinder(screw, 0.0015, 0.012, [0, -0.009, 0], materials.stainless, 'Screw shank', { segments: 8 });
  screw.visible = false;
  const RETRACTED = 0.02;
  const STROKE = 0.05;
  return {
    offset: new THREE.Vector3(offsetX, 0, 0),
    /** Bit tip height in tool space (0 = retracted, 1 = extended). */
    tipY: (extend) => RETRACTED - STROKE * extend,
    set(extend, spin = 0) {
      bit.position.y = RETRACTED - STROKE * extend;
      bit.rotation.y = spin;
    },
    showScrew(visible) { screw.visible = visible; },
  };
}

/**
 * SCARA robot: column, shoulder link (J1), elbow link (J2), vertical quill (J3) and tool roll
 * (J4). Positions are reached with analytic two-link inverse kinematics in the XZ plane.
 */
export function createScaraRobot({ materials, position, links = [0.55, 0.5], armHeight = 1.45, maxGap = 0.26, name = 'ScaraRobot' }) {
  const [l1, l2] = links;
  const root = group(null, name, position);
  roundedBox(root, [0.32, 0.03, 0.32], [0, 0.015, 0], materials.frameDark, 'Base plate', 0.006);
  cylinder(root, 0.12, armHeight - 0.18, [0, (armHeight - 0.18) / 2 + 0.03, 0], materials.machineWhite, 'Column', { segments: 28 });
  cylinder(root, 0.13, 0.06, [0, armHeight - 0.12, 0], materials.machineBlue, 'J1 housing', { segments: 28 });

  const shoulder = group(root, 'J1', [0, armHeight - 0.08, 0]);
  roundedBox(shoulder, [l1 + 0.16, 0.12, 0.17], [l1 / 2, 0, 0], materials.machineWhite, 'Link 1', 0.04);
  cylinder(shoulder, 0.09, 0.13, [0, 0, 0], materials.machineBlue, 'J1 cap', { segments: 24 });
  const elbow = group(shoulder, 'J2', [l1, 0.1, 0]);
  cylinder(elbow, 0.08, 0.1, [0, 0, 0], materials.machineBlue, 'J2 cap', { segments: 24 });
  roundedBox(elbow, [l2 + 0.13, 0.09, 0.14], [l2 / 2, 0, 0], materials.machineWhite, 'Link 2', 0.035);
  roundedBox(elbow, [0.1, 0.16, 0.12], [l2, 0.06, 0], materials.machineWhite, 'Quill head', 0.02);
  const quill = group(elbow, 'J3', [l2, 0, 0]);
  const QUILL_LENGTH = 0.7;
  cylinder(quill, 0.02, QUILL_LENGTH, [0, -QUILL_LENGTH / 2 + 0.2, 0], materials.chrome, 'Ball screw spline', { segments: 16 });
  const roll = group(quill, 'J4', [0, -QUILL_LENGTH + 0.2, 0]);
  cylinder(roll, 0.04, 0.03, [0, -0.015, 0], materials.machineBlue, 'Tool flange', { segments: 20 });
  // The tool group's origin is the tool point (fingertip centre); the gripper body hangs from
  // the flange above it.
  const FINGER_LENGTH = 0.1;
  const tool = group(roll, 'Tool', [0, -0.03 - (FINGER_LENGTH + 0.05), 0]);
  const gripper = createFingerGripper(tool, materials, { fingerLength: FINGER_LENGTH, maxGap });
  // Quill origin → tool point: down the spline, the flange and the gripper.
  const TOOL_DROP = QUILL_LENGTH - 0.2 + 0.03 + FINGER_LENGTH + 0.05;
  const elbowY = position[1] + armHeight - 0.08 + 0.1;

  const state = { x: position[0] + l1 + l2 * 0.5, y: 1.1, z: position[2], yaw: 0, reachable: true };
  const robot = {
    root,
    tool,
    gripper,
    state,
    /** Tool point in the robot's parent space; yaw is the tool's heading. Elbow right-handed. */
    setTool({ x = state.x, y = state.y, z = state.z, yaw = state.yaw }) {
      Object.assign(state, { x, y, z, yaw });
      const dx = x - position[0];
      const dz = z - position[2];
      let distance = Math.hypot(dx, dz);
      const maxReach = l1 + l2 - 1e-4;
      const minReach = Math.abs(l1 - l2) + 1e-4;
      state.reachable = distance <= maxReach && distance >= minReach;
      distance = THREE.MathUtils.clamp(distance, minReach, maxReach);
      // Rotation about +Y turns +X towards −Z, so a heading angle is atan2(−dz, dx).
      const heading = Math.atan2(-dz, dx);
      const cosElbow = THREE.MathUtils.clamp((distance * distance - l1 * l1 - l2 * l2) / (2 * l1 * l2), -1, 1);
      const q2 = Math.acos(cosElbow);
      const q1 = heading - Math.atan2(l2 * Math.sin(q2), l1 + l2 * Math.cos(q2));
      shoulder.rotation.y = q1;
      elbow.rotation.y = q2;
      roll.rotation.y = yaw - q1 - q2;
      quill.position.y = y + TOOL_DROP - elbowY;
    },
    setGrip(gap) { gripper.setGap(gap); },
    /** Where the tool point is now, in the parent space. */
    toolPoint() {
      return new THREE.Vector3(state.x, state.y, state.z);
    },
  };
  robot.setTool(state);
  ROBOTS.set(root, robot);
  return robot;
}

/**
 * Overhead Cartesian gantry: two rails along X on four posts, a bridge (X axis) along Z, a
 * carriage (Z axis), a vertical ram (Y axis) and a rotary wrist (C axis) carrying a parallel
 * gripper. `x` and `z` are the tool's travel ranges; the frame is built around them.
 */
export function createCartesianGantry({ materials, x: [x0, x1], z: [z0, z1], beamY = 2.4, maxGap = 0.2, fingerLength = 0.12, minToolY = 0.85, name = 'CartesianGantry', frameMaterial = materials.gantryOrange, extras = null, screwdriver = false }) {
  const root = group(null, name);
  const postX = [x0 - 0.3, x1 + 0.3];
  const railZ = [z0 - 0.32, z1 + 0.32];
  const railLength = postX[1] - postX[0] + 0.12;
  postX.forEach((px) => railZ.forEach((pz) => {
    roundedBox(root, [0.12, beamY, 0.12], [px, beamY / 2, pz], materials.frame, 'Gantry post', 0.01);
    roundedBox(root, [0.24, 0.02, 0.24], [px, 0.01, pz], materials.frameDark, 'Post foot', 0.005);
  }));
  railZ.forEach((pz) => {
    roundedBox(root, [railLength, 0.14, 0.12], [(postX[0] + postX[1]) / 2, beamY + 0.07, pz], frameMaterial, 'X rail beam', 0.01);
    box(root, [railLength - 0.1, 0.02, 0.03], [(postX[0] + postX[1]) / 2, beamY + 0.15, pz], materials.chrome, 'Linear guide');
  });
  postX.forEach((px) => box(root, [0.1, 0.1, railZ[1] - railZ[0]], [px, beamY + 0.05, (railZ[0] + railZ[1]) / 2], materials.frame, 'End tie'));

  const bridge = group(root, 'XAxis');
  const bridgeLength = railZ[1] - railZ[0] + 0.16;
  roundedBox(bridge, [0.16, 0.18, bridgeLength], [0, beamY + 0.25, (railZ[0] + railZ[1]) / 2], frameMaterial, 'Bridge beam', 0.012);
  railZ.forEach((pz) => roundedBox(bridge, [0.22, 0.08, 0.16], [0, beamY + 0.18, pz], materials.machineGrey, 'Bridge truck', 0.01));
  cylinder(bridge, 0.05, 0.16, [0, beamY + 0.25, railZ[1] + 0.12], materials.motor, 'X servo', { axis: 'z', segments: 18 });

  const carriage = group(bridge, 'ZAxis');
  roundedBox(carriage, [0.26, 0.26, 0.22], [0, beamY + 0.25, 0], materials.machineGrey, 'Carriage', 0.02);
  cylinder(carriage, 0.045, 0.14, [0, beamY + 0.42, 0], materials.motor, 'Z servo', { segments: 18 });

  const ram = group(carriage, 'YAxis');
  // Long enough to stay in the carriage at the lowest tool position.
  const ramLength = beamY + 0.45 - (minToolY + 0.04 + fingerLength + 0.05);
  roundedBox(ram, [0.1, ramLength, 0.1], [0, ramLength / 2, 0], materials.aluminium, 'Ram', 0.01);
  cylinder(ram, 0.06, 0.04, [0, -0.02, 0], materials.machineBlue, 'Wrist motor', { segments: 20 });
  const wrist = group(ram, 'Wrist', [0, -0.04, 0]);
  const tool = group(wrist, 'Tool', [0, -(fingerLength + 0.05), 0]);
  const gripper = createFingerGripper(tool, materials, { fingerLength, maxGap });
  // Ram bottom → tool point.
  const toolDrop = 0.04 + fingerLength + 0.05;
  extras?.(tool);
  const driver = screwdriver ? addToolScrewdriver(tool, materials, { fingerLength }) : null;
  driver?.set(0);

  // Energy chain along the bridge.
  box(bridge, [0.08, 0.04, bridgeLength * 0.8], [0.11, beamY + 0.36, (railZ[0] + railZ[1]) / 2], materials.plasticBlack, 'Energy chain');

  const state = { x: (x0 + x1) / 2, y: beamY - 0.8, z: (z0 + z1) / 2, yaw: 0, reachable: true };
  const within = (value, low, high) => value >= low - 1e-6 && value <= high + 1e-6;
  const gantry = {
    root,
    tool,
    gripper,
    screwdriver: driver,
    state,
    range: { x: [x0, x1], z: [z0, z1], y: [0.2, beamY - 0.1] },
    setTool({ x = state.x, y = state.y, z = state.z, yaw = state.yaw }) {
      Object.assign(state, { x, y, z, yaw });
      // Out of travel: the axes stop at their ends (5 cm past the range), the target is missed.
      state.reachable = within(x, x0 - 0.05, x1 + 0.05) && within(z, z0 - 0.05, z1 + 0.05) && within(y, minToolY - 0.01, beamY - 0.1);
      bridge.position.x = THREE.MathUtils.clamp(x, x0 - 0.05, x1 + 0.05);
      carriage.position.z = THREE.MathUtils.clamp(z, z0 - 0.05, z1 + 0.05);
      ram.position.y = y + toolDrop;
      wrist.rotation.y = yaw;
    },
    setGrip(gap) { gripper.setGap(gap); },
    toolPoint() {
      return new THREE.Vector3(state.x, state.y, state.z);
    },
  };
  gantry.setTool(state);
  ROBOTS.set(root, gantry);
  return gantry;
}
