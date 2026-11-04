import * as THREE from 'three';
import { smoother } from '../../station-1/OilGeometry.js';
import { partPose } from './PrinterModel.js';

/**
 * Queues the standard pick-and-place sequence of the line on a station cycle, for any robot with
 * the tool interface (SCARA or gantry):
 *
 *   approach → descend → grip → lift → transfer → place → release
 *
 * `from` / `to` are station-space grasp poses { point, yaw, swing }. While carried, the object
 * is positioned from the tool point every frame by `carry(point, yaw, swing)`, so object and
 * gripper can never drift apart. The swing (turn about the finger axis) and the yaw blend during
 * the transfer only, high above everything else.
 */
export function queuePickPlace(cycle, { robot, state, name, from, to, clearY, gap, openGap, timing, carry, placeCarry = null, insert = null, onPick, onPlace, status = {} }) {
  const at = (pose, y) => ({ x: pose.point.x, y: y ?? pose.point.y, z: pose.point.z, yaw: pose.yaw });
  const robotStatus = (text, gripper) => ({ ...status, robot: text, gripper });

  // Straight up first, then across: the empty gripper never cuts through what is already built.
  let rise = null;
  cycle.queue(state, `Gripper clearing up`, 0.2, robotStatus('CLEAR', 'OPEN'), {
    onStart: () => { rise = { ...robot.state }; },
    onUpdate: (progress) => robot.setTool({ ...rise, y: THREE.MathUtils.lerp(rise.y, Math.max(rise.y, clearY), smoother(progress)) }),
  });
  cycle.queueToolMove(robot, at(from, clearY), state, `Moving to ${name}`, timing.approach, robotStatus('APPROACH', 'OPEN'), () => robot.setGrip(openGap));
  cycle.queueToolMove(robot, at(from), state, `Descending to ${name}`, timing.descend, robotStatus('DESCEND', 'OPEN'));
  cycle.queue(state, `Gripping ${name}`, timing.grip, robotStatus('GRIP', 'CLOSING'), {
    onStart: () => onPick?.(),
    onUpdate: (progress) => robot.setGrip(THREE.MathUtils.lerp(openGap, gap, smoother(progress))),
    onEnd: () => robot.gripper?.setHolding?.(true),
  });
  const follow = (swing) => (progress, pose) => carry(new THREE.Vector3(pose.x, pose.y, pose.z), pose.yaw, swing(progress));
  cycle.queueToolMove(robot, at(from, clearY), state, `Lifting ${name}`, timing.lift, robotStatus('LIFT', 'HOLDING'), follow(() => from.swing));
  // `insert`: the part slides into place along this (station-space) vector at the end, e.g. a
  // hotend pushed in under its shelf from the front.
  const entry = insert ? { point: to.point.clone().add(insert), yaw: to.yaw } : to;
  cycle.queueToolMove(robot, at(entry, clearY), state, `Transferring ${name}`, timing.transfer, robotStatus('TRANSFER', 'HOLDING'),
    follow((progress) => THREE.MathUtils.lerp(from.swing, to.swing, smoother(progress))));
  const placing = placeCarry
    ? (progress, pose) => placeCarry(new THREE.Vector3(pose.x, pose.y, pose.z), pose.yaw, to.swing, progress)
    : follow(() => to.swing);
  if (insert) {
    cycle.queueToolMove(robot, at(entry), state, `Lowering ${name}`, timing.place, robotStatus('PLACE', 'HOLDING'), follow(() => to.swing));
    cycle.queueToolMove(robot, at(to), state, `Sliding ${name} into place`, timing.place, robotStatus('INSERT', 'HOLDING'), placing);
  } else {
    cycle.queueToolMove(robot, at(to), state, `Placing ${name}`, timing.place, robotStatus('PLACE', 'HOLDING'), placing);
  }
  cycle.queue(state, `Releasing ${name}`, timing.release, robotStatus('RELEASE', 'OPENING'), {
    onStart: () => {
      robot.gripper?.setHolding?.(false);
      onPlace?.();
    },
    onUpdate: (progress) => robot.setGrip(THREE.MathUtils.lerp(gap, openGap, smoother(progress))),
  });
}

/**
 * Installs printer part `name` from its kit pose in the carrier's tray to its assembled pose
 * (Stations 2 and 3): the standard pick-and-place, with the part itself carried.
 */
export function queueInstallPart(cycle, { product, name, label, robot, state, clearance, gap, openGap, timing, status = {}, onInstalled, clearAbove = 0, insert = null, spinTurns = 0 }) {
  const { printer } = product;
  const origin = product.printerOrigin();
  const pose = (mode) => {
    const { yaw, swing } = mode === 'kit' ? kitRotation(name) : { yaw: 0, swing: 0 };
    return { point: printer.graspAt(name, mode).add(origin), yaw, swing };
  };
  const from = pose('kit');
  const to = pose('asm');
  queuePickPlace(cycle, {
    robot,
    state,
    name: label,
    from,
    to,
    // `clearAbove`: printer-space height the grasp point must travel at, so the part (and
    // whatever hangs below the gripper) clears everything already built.
    clearY: Math.max(from.point.y + clearance, to.point.y + clearance, origin.y + clearAbove),
    gap,
    openGap,
    timing,
    status,
    insert,
    carry: (point, yaw, swing) => printer.carry(name, point.sub(origin), yaw, swing),
    // A lead screw threads into its nut: it turns while it is lowered into place.
    placeCarry: spinTurns ? (point, yaw, swing, progress) => {
      printer.carry(name, point.sub(origin), yaw, swing);
      printer.parts[name].object.rotateY(progress * spinTurns * Math.PI * 2);
    } : null,
    onPlace: () => {
      printer.setPart(name, 'asm');
      onInstalled?.();
    },
  });
}

const kitRotation = (name) => {
  const { yaw, swing } = partPose(name, 'kit');
  return { yaw, swing };
};

/**
 * Drives one screw with the gantry's automatic screwdriver: travel over the hole (the wrist turns
 * so the gripper stays on the outboard side), lower, run the bit down while it turns, torque
 * reached, retract. `point` is the station-space seat of the screw head.
 */
export function queueDriveScrew(cycle, { gantry, point, centerX = 0, state, label, timing = {}, onDriven, status = {} }) {
  const driver = gantry.screwdriver;
  const yaw = point.x >= centerX ? Math.PI : 0;
  const offset = driver.offset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const base = { x: point.x - offset.x, z: point.z - offset.z, yaw };
  const seatY = point.y - driver.tipY(1);
  const t = { travel: 0.35, lower: 0.18, drive: 0.4, retract: 0.15, ...timing };
  let start = null;
  let travelY = 0;
  cycle.queue(state, `Screw fed · ${label}`, t.travel, { ...status, screwdriver: 'FEEDING' }, {
    onStart: () => {
      start = { ...gantry.state };
      // Travel no lower than where the tool already is: it never dips through the frame.
      travelY = Math.max(start.y, seatY + 0.06);
      driver.showScrew(true);
      driver.set(0);
    },
    onUpdate: (progress) => {
      const k = smoother(progress);
      const rise = smoother(Math.min(progress * 3, 1));
      gantry.setTool({ x: THREE.MathUtils.lerp(start.x, base.x, k), y: THREE.MathUtils.lerp(start.y, travelY, rise), z: THREE.MathUtils.lerp(start.z, base.z, k), yaw: THREE.MathUtils.lerp(start.yaw, yaw, k) });
    },
  });
  cycle.queueToolMove(gantry, { ...base, y: seatY }, state, `Screwdriver down · ${label}`, t.lower + 0.12, { screwdriver: 'POSITIONING' });
  cycle.queue(state, `Driving screw · ${label}`, t.drive, { screwdriver: 'RUNNING' }, {
    onUpdate: (progress) => driver.set(smoother(progress), progress * Math.PI * 16),
    onEnd: () => {
      driver.showScrew(false);
      onDriven?.();
    },
  });
  cycle.queue(state, `Torque OK · ${label}`, t.retract, { screwdriver: 'TORQUE OK' }, {
    onUpdate: (progress) => driver.set(1 - smoother(progress)),
  });
}
