import { AssemblyCycle } from '../common/AssemblyCycle.js';
import { queuePickPlace } from '../common/PickPlace.js';
import { PART_LABELS, PART_NUMBERS, PART_ORDER, placeByGrasp } from '../common/PrinterModel.js';
import { KITTING_DEFINITION, KITTING_STATES } from './KittingDefinition.js';

/**
 * ST1 process, per carrier:
 *   read the carrier RFID and call up the kit list (bill of materials for one P1 printer) →
 *   for each of the 14 positions: light the location's pick light, pick one part with the
 *   SCARA, confirm the part number, place it in its foam cut-out (base frame onto the frame
 *   locators) → confirm the kit complete → return home → replenish the supermarket.
 */
export class KittingCycle extends AssemblyCycle {
  constructor({ parts, onUpdate, definition = KITTING_DEFINITION }) {
    super({ parts, code: definition.code, workState: KITTING_STATES.KITTING, inputStage: 'empty', onUpdate });
    this.definition = definition;
  }

  initialStatus() {
    return { robot: 'HOME', gripper: 'OPEN', picked: 0, total: PART_ORDER.ST1.length, pickLight: '—' };
  }

  resetEquipment() {
    const { scara } = this.parts.equipment;
    this.parts.equipment.restock();
    this.parts.equipment.setPickLight(null);
    scara.setTool(this.definition.scara.home);
    scara.setGrip(this.definition.openGap);
    scara.gripper.setHolding(false);
  }

  planWork(product) {
    const { equipment, root } = this.parts;
    const { scara } = equipment;
    const { timing, clearance, grip, openGap } = this.definition;
    const state = KITTING_STATES.KITTING;
    this.queue(state, 'RFID read · kit list P1-KIT (14 positions)', timing.scan, { robot: 'HOME', picked: 0 });

    PART_ORDER.ST1.forEach((name, index) => {
      const source = equipment.sourceOf(name);
      const mode = name === 'BaseFrame' ? 'asm' : 'kit';
      const target = this.toStation(product, product.printer.graspAt(name, mode));
      const targetPose = { point: target, yaw: source.yaw, swing: source.swing };
      const clearY = Math.max(source.point.y, target.y) + clearance;
      const label = `${PART_NUMBERS[name]} ${PART_LABELS[name]}`;
      this.queue(state, `Pick light on · ${label}`, 0.12, { pickLight: PART_NUMBERS[name] }, {
        onStart: () => equipment.setPickLight(name),
      });
      queuePickPlace(this, {
        robot: scara,
        state,
        name: label,
        from: source,
        to: targetPose,
        clearY,
        gap: grip[name] ?? grip.default,
        openGap,
        timing,
        status: { pickLight: PART_NUMBERS[name] },
        onPick: () => root.attach(source.copy),
        carry: (point, yaw, swing) => placeByGrasp(source.copy, source.copy.userData.grasp, point, yaw, swing),
        onPlace: () => {
          source.copy.visible = false;
          product.printer.setPart(name, mode);
          equipment.setPickLight(null);
          this.status.picked = index + 1;
        },
      });
    });

    this.queue(state, 'Kit complete · 14/14 confirmed', 0.3, { pickLight: '—' });
    this.queueToolMove(scara, this.definition.scara.home, state, 'Robot returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' });
    this.queue(KITTING_STATES.REPLENISH, 'Kanban: supermarket replenished from flow rack', timing.replenish, {}, {
      onEnd: () => equipment.restock(),
    });
  }
}
