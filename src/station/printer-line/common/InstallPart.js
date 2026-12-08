import { queuePickPlace } from '../../kit/PickPlace.js';
import { partPose } from './PrinterModel.js';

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
