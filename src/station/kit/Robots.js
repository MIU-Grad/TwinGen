import * as THREE from 'three';
import { Rig } from '../../motion/Rig.js';
import { resolveTool, solveReach } from '../../motion/InverseKinematics.js';
import { box, cylinder, cylinderBetween, group, hose, roundedBox } from './Geometry.js';
import { createLampMaterial, setLamp } from './Materials.js';
import { lerpTool } from './Motion.js';

/*
 * Procedural robots: a SCARA arm, a Cartesian gantry and a six-axis arm, built from the Geometry
 * helpers. The six-axis arm is described in the Rig format (src/motion/Rig.js) and moved by the
 * project's IK solver (solveReach in src/motion/InverseKinematics.js).
 *
 * All three expose the same tool interface, so a station cycle can move any of them the same way:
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
  // Slim (24 mm) so it can drive a screw 34 mm from a tall part's centre without touching it.
  cylinder(root, 0.012, 0.12, [0, bodyY + 0.06, 0], materials.machineBlue, 'Spindle motor', { segments: 18 });
  cylinder(root, 0.012, 0.05, [0, bodyY - 0.025, 0], materials.machineGrey, 'Slide cylinder', { segments: 16 });
  // Screw feed: screws are blown through a tube into an angled inlet on the nose. The tube rises
  // beside the spindle, over its top, and into the wrist's rotary union, 0.062 m from the wrist
  // axis and 0.07 m above the wrist (tool space), clear of the ram at every wrist angle; the
  // gantry carries it on up the ram (`createCartesianGantry`).
  const f = fingerLength;
  cylinderBetween(root, [0.008, f - 0.012, 0], [0.022, f + 0.002, 0], 0.006, materials.machineGrey, 'Feed inlet', 12);
  hose(root, [
    [0.02, f, 0], [0.032, f + 0.03, 0], [0.034, f + 0.1, 0], [0.026, f + 0.19, 0],
    [-0.02, f + 0.2, 0], [-0.045, f + 0.13, 0], [-0.05, f + 0.08, 0], [0.062 - offsetX, f + 0.07, 0],
  ], 0.004, materials.guide, 'Screw feed tube');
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
    /**
     * How queueToolMove blends two tool poses: around the column, the way a SCARA's joints turn,
     * not in a straight line. Distance from the column and turn angle change evenly, so a move
     * between two reachable points never passes over the robot's own axis (inside its minimum
     * reach).
     */
    blend(from, to, t) {
      const polar = ({ x, z }) => ({ radius: Math.hypot(x - position[0], z - position[2]), angle: Math.atan2(z - position[2], x - position[0]) });
      const start = polar(from);
      const end = polar(to);
      const turn = Math.atan2(Math.sin(end.angle - start.angle), Math.cos(end.angle - start.angle));
      const radius = THREE.MathUtils.lerp(start.radius, end.radius, t);
      const angle = start.angle + turn * t;
      return { ...lerpTool(from, to, t), x: position[0] + radius * Math.cos(angle), z: position[2] + radius * Math.sin(angle) };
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
  if (driver) {
    // The screw feed's run up the ram: from the rotary union on the wrist motor (where the tool's
    // feed tube enters) up the ram's +X face, clipped, into the carriage. The energy chain on the
    // bridge stands for the rest of the route, as it does for the cables.
    cylinder(ram, 0.064, 0.012, [0, -0.02, 0], materials.machineGrey, 'Rotary feed union', { segments: 20 });
    cylinderBetween(ram, [0.058, -0.014, 0], [0.058, ramLength - 0.02, 0], 0.004, materials.guide, 'Ram feed tube', 8);
    for (let y = 0.15; y < ramLength - 0.05; y += 0.35) box(ram, [0.012, 0.012, 0.02], [0.054, y, 0], materials.frameDark, 'Feed tube clip');
  }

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

// Six-axis arm: a joint moving more than this in one setTool call, beyond what the tool's own
// travel and turn explain, counts as a jump (the arm flipping to another configuration).
const JUMP_DEGREES = 30;
const JUMP_DEGREES_PER_METRE = 300;
// A target further than this from the last one is a placement (a reset, a first pose), not a
// move: the arm solves it from its starting pose, so the same target always gives the same pose.
const PLACEMENT_METRES = 0.5;
const ARM_START_POSE = Object.freeze({ a1: 0, a2: 15, a3: 15, a4: 0, a5: 60, a6: 0 });
// setTool keeps the arm in one configuration: elbow up (A3 not folded back past the straight
// arm) and wrist not flipped (A4 within a quarter turn). Narrower than the joints' real ranges.
const ARM_CONFIGURATION = Object.freeze({ a3: [-80, 70], a4: [-90, 90] });

/** Runs fn with some joints' ranges narrowed to { id: [min, max] }, then restores them. */
function withLimits(rig, limits, fn) {
  const saved = Object.keys(limits).map((id) => {
    const joint = rig.jointsById.get(id);
    const previous = [joint.min, joint.max];
    [joint.min, joint.max] = limits[id];
    return [joint, previous];
  });
  try {
    return fn();
  } finally {
    saved.forEach(([joint, previous]) => { [joint.min, joint.max] = previous; });
  }
}

/**
 * Six-axis industrial arm (A1 turret, A2 shoulder, A3 elbow, A4 forearm roll, A5 wrist bend,
 * A6 flange) standing at `position`, facing `heading` (radians; 0 faces +X). Built at its zero
 * pose: upper arm straight up, forearm and flange pointing forward. Its joints are described in
 * the Rig format and `setTool` moves them with the IK solver, holding the tool straight down.
 *
 * Positive A2 leans the upper arm forward, positive A3 and A5 tip the forearm and the flange down.
 */
export function createSixAxisArm({
  materials, position = [0, 0, 0], heading = 0,
  shoulderHeight = 0.65, shoulderOffset = 0.15, upperArm = 0.7, elbowOffset = 0.1, forearm = 0.72, wrist = 0.1,
  maxGap = 0.2, fingerLength = 0.12, name = 'SixAxisArm',
  bodyMaterial = materials.gantryOrange, jointMaterial = materials.frameDark,
}) {
  const root = group(null, name, position);
  root.rotation.y = heading;
  // The Rig owns this group's transform (its base joints), so the station places `root` instead.
  const rigRoot = group(root, 'Arm mount');
  const content = group(rigRoot, 'Arm model');

  const [S, H, L2, E, L3, W] = [shoulderOffset, shoulderHeight, upperArm, elbowOffset, forearm, wrist];
  const elbowY = H + L2;
  const wristY = elbowY + E;
  const rollX = S + 0.2;
  const flangeX = S + L3 + W;
  const toolLength = fingerLength + 0.05;

  // Fixed base.
  const base = group(content, 'Arm base');
  roundedBox(base, [0.5, 0.04, 0.5], [0, 0.02, 0], materials.frameDark, 'Base plate', 0.008);
  cylinder(base, 0.19, 0.26, [0, 0.17, 0], bodyMaterial, 'Base housing', { segments: 28 });
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sz]) => {
    cylinder(base, 0.022, 0.03, [sx * 0.2, 0.055, sz * 0.2], materials.chrome, 'Anchor bolt', { segments: 8 });
  });

  // A1: turret with the shoulder fork.
  const turret = group(content, 'A1 Turret');
  cylinder(turret, 0.2, 0.1, [0, 0.35, 0], jointMaterial, 'A1 bearing', { segments: 28 });
  roundedBox(turret, [0.36, 0.16, 0.38], [S * 0.5, 0.46, 0], bodyMaterial, 'Turret body', 0.04);
  [-1, 1].forEach((side) => {
    roundedBox(turret, [0.24, H - 0.42, 0.06], [S, (H + 0.5) / 2, side * 0.16], bodyMaterial, 'Shoulder cheek', 0.02);
  });
  cylinder(turret, 0.07, 0.14, [S - 0.02, H, -0.26], materials.motor, 'A2 motor', { axis: 'z', segments: 20 });
  cylinder(turret, 0.06, 0.12, [-0.12, 0.47, 0.12], materials.motor, 'A1 motor', { segments: 18 });

  // A2: upper arm.
  const upper = group(content, 'A2 Upper arm');
  cylinder(upper, 0.12, 0.26, [S, H, 0], jointMaterial, 'Shoulder hub', { axis: 'z', segments: 28 });
  roundedBox(upper, [0.17, L2, 0.15], [S, H + L2 / 2, 0], bodyMaterial, 'Upper arm link', 0.04);
  cylinder(upper, 0.1, 0.24, [S, elbowY, 0], jointMaterial, 'Elbow hub', { axis: 'z', segments: 26 });

  // A3: elbow housing with the forearm's rear motor.
  const elbow = group(content, 'A3 Elbow');
  roundedBox(elbow, [0.34, E + 0.15, 0.2], [S + 0.01, elbowY + (E + 0.02) / 2, 0], bodyMaterial, 'Elbow housing', 0.04);
  cylinder(elbow, 0.065, 0.16, [S - 0.22, wristY, 0], materials.motor, 'A3 motor', { axis: 'x', segments: 20 });
  cylinder(elbow, 0.09, 0.04, [rollX - 0.02, wristY, 0], jointMaterial, 'A4 bearing', { axis: 'x', segments: 24 });

  // A4: forearm tube and wrist fork.
  const forearmPart = group(content, 'A4 Forearm');
  const tubeEnd = S + L3 - 0.08;
  cylinder(forearmPart, 0.068, tubeEnd - rollX, [(rollX + tubeEnd) / 2, wristY, 0], bodyMaterial, 'Forearm tube', { axis: 'x', segments: 24 });
  [-1, 1].forEach((side) => {
    roundedBox(forearmPart, [0.13, 0.1, 0.025], [S + L3 - 0.03, wristY, side * 0.06], bodyMaterial, 'Wrist fork', 0.01);
  });

  // A5: wrist.
  const wristPart = group(content, 'A5 Wrist');
  cylinder(wristPart, 0.05, 0.095, [S + L3, wristY, 0], jointMaterial, 'Wrist hub', { axis: 'z', segments: 22 });
  roundedBox(wristPart, [W - 0.01, 0.085, 0.085], [S + L3 + (W - 0.01) / 2, wristY, 0], bodyMaterial, 'Wrist body', 0.02);

  // A6: flange and the tool on it.
  const flangePart = group(content, 'A6 Flange');
  cylinder(flangePart, 0.045, 0.02, [flangeX - 0.01, wristY, 0], materials.aluminium, 'Tool flange', { axis: 'x', segments: 22 });
  // The tool group's origin is the tool point (fingertip centre); its local −Y points along the
  // flange, so the gripper hangs from the flange exactly as on the SCARA and the gantry.
  const tool = group(flangePart, 'Tool', [flangeX + toolLength, wristY, 0]);
  tool.rotation.z = Math.PI / 2;
  const gripper = createFingerGripper(tool, materials, { fingerLength, maxGap });

  const joint = (id, jointName, parent, part, axis, pivot, min, max, speed) => ({
    id, name: jointName, type: 'revolute', parent, parts: [{ name: part }], axis, pivot, min, max, speed,
  });
  const definition = {
    version: 1,
    joints: [
      joint('a1', 'A1 turret', null, 'A1 Turret', [0, 1, 0], [0, 0, 0], -170, 170, 150),
      joint('a2', 'A2 shoulder', 'a1', 'A2 Upper arm', [0, 0, -1], [S, H, 0], -65, 110, 150),
      joint('a3', 'A3 elbow', 'a2', 'A3 Elbow', [0, 0, -1], [S, elbowY, 0], -110, 70, 150),
      joint('a4', 'A4 forearm roll', 'a3', 'A4 Forearm', [1, 0, 0], [rollX, wristY, 0], -200, 200, 250),
      joint('a5', 'A5 wrist bend', 'a4', 'A5 Wrist', [0, 0, -1], [S + L3, wristY, 0], -125, 125, 250),
      joint('a6', 'A6 flange', 'a5', 'A6 Flange', [1, 0, 0], [flangeX, wristY, 0], -360, 360, 360),
    ],
    tools: [{ id: 'gripper', name: 'Gripper', joint: 'a6', point: [flangeX + toolLength, wristY, 0], direction: [1, 0, 0] }],
    poses: [],
    sequences: [],
  };
  const rig = new Rig({ root: rigRoot, content, definition });
  const resolved = resolveTool(rig, definition.tools[0]);
  const a6 = rig.jointsById.get('a6');

  // Station space (the robot's parent) ↔ world.
  const parentMatrix = () => {
    if (!root.parent) return new THREE.Matrix4();
    root.parent.updateWorldMatrix(true, false);
    return root.parent.matrixWorld;
  };
  const toWorld = (point) => point.clone().applyMatrix4(parentMatrix());
  const toStation = (point) => point.clone().applyMatrix4(parentMatrix().clone().invert());

  // Turns A6 (its axis runs through the tool point) until the fingers close along `yaw`.
  const applyYaw = (yaw) => {
    const matrix = parentMatrix();
    const wanted = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).transformDirection(matrix);
    tool.updateWorldMatrix(true, false);
    const axis = resolved.direction();
    const fingers = new THREE.Vector3(0, 0, 1).transformDirection(tool.matrixWorld);
    const turn = THREE.MathUtils.radToDeg(Math.atan2(new THREE.Vector3().crossVectors(fingers, wanted).dot(axis), fingers.dot(wanted)));
    let value = a6.value + turn;
    if (value > a6.max) value -= 360;
    if (value < a6.min) value += 360;
    rig.setValues({ a6: value });
  };

  // Starting pose: elbow up, wrist bent down. setTool works from wherever the arm is, so this
  // decides which of the arm's configurations it uses.
  rig.setValues(ARM_START_POSE);
  const start = toStation(resolved.position());
  const state = { x: start.x, y: start.y, z: start.z, yaw: 0, reachable: true, jumps: 0, lastJump: null };
  const ids = rig.joints.map((item) => item.id);

  const arm = {
    root,
    tool,
    gripper,
    state,
    rig,
    /** Tool point in the robot's parent space; yaw is the tool's heading. The tool points down. */
    setTool({ x = state.x, y = state.y, z = state.z, yaw = state.yaw }) {
      const travel = Math.hypot(x - state.x, y - state.y, z - state.z);
      const turn = Math.abs(Math.atan2(Math.sin(yaw - state.yaw), Math.cos(yaw - state.yaw)));
      Object.assign(state, { x, y, z, yaw });
      const before = arm.joints();
      const target = toWorld(new THREE.Vector3(x, y, z));
      const down = new THREE.Vector3(0, -1, 0).transformDirection(parentMatrix());
      const placement = travel > PLACEMENT_METRES;
      if (placement) rig.setValues(ARM_START_POSE);
      // From the current pose (a few iterations when the target moved a little), never from
      // random poses: a miss leaves the arm as close as it gets instead of in another configuration.
      const result = withLimits(rig, ARM_CONFIGURATION, () => solveReach(rig, resolved, target, { orient: down, quick: true }));
      rig.setValues(result.values);
      state.reachable = result.reached;
      applyYaw(yaw);

      const after = arm.joints();
      const allowed = JUMP_DEGREES + JUMP_DEGREES_PER_METRE * travel + THREE.MathUtils.radToDeg(turn);
      const worst = ids.reduce((a, b) => (Math.abs(after[b] - before[b]) > Math.abs(after[a] - before[a]) ? b : a));
      const degrees = Math.abs(after[worst] - before[worst]);
      if (!placement && degrees > allowed) {
        state.jumps += 1;
        state.lastJump = { joint: worst, degrees: Math.round(degrees), at: [x, y, z] };
      }
    },
    setGrip(gap) { gripper.setGap(gap); },
    toolPoint() {
      return new THREE.Vector3(state.x, state.y, state.z);
    },
    /** Joint values in degrees: { a1, …, a6 }. */
    joints() {
      return Object.fromEntries(ids.map((id) => [id, rig.getValue(id)]));
    },
  };
  // The first call only turns the fingers to yaw 0: not a jump.
  arm.setTool(state);
  Object.assign(state, { jumps: 0, lastJump: null });
  ROBOTS.set(root, arm);
  return arm;
}
