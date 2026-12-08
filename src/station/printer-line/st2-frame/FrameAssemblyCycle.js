import { AssemblyCycle } from '../common/AssemblyCycle.js';
import { queueDriveScrew } from '../../kit/PickPlace.js';
import { queueInstallPart } from '../common/InstallPart.js';
import { CABLE_NAMES, PART_LABELS, PART_ORDER, partScrews, screwPoint } from '../common/PrinterModel.js';
import { FRAME_DEFINITION, FRAME_STATES } from './FrameAssemblyDefinition.js';

/** ST2 process: build the frame from the kit in real order, fastening each part as it goes. */
export class FrameAssemblyCycle extends AssemblyCycle {
  constructor({ parts, onUpdate, definition = FRAME_DEFINITION }) {
    super({ parts, code: definition.code, workState: FRAME_STATES.ASSEMBLY, inputStage: 'kitted', onUpdate });
    this.definition = definition;
  }

  initialStatus() {
    return { robot: 'HOME', gripper: 'OPEN', installed: 0, total: PART_ORDER.ST2.length, screws: 0, screwTotal: PART_ORDER.ST2.reduce((sum, name) => sum + partScrews(name).length, 0), fastening: 'IDLE' };
  }

  resetEquipment() {
    const { gantry } = this.parts.equipment;
    gantry.setTool(this.definition.gantry.home);
    gantry.setGrip(this.definition.openGap);
    gantry.gripper.setHolding(false);
    gantry.screwdriver.set(0);
    gantry.screwdriver.showScrew(false);
  }

  planWork(product) {
    const { gantry } = this.parts.equipment;
    const { timing, clearance, grip, openGap, clearAbove } = this.definition;
    const { ASSEMBLY, FASTENING, ADJUST } = FRAME_STATES;
    const { printer } = product;
    const origin = product.printerOrigin();
    this.queue(ASSEMBLY, 'RFID read · build order P1 frame', 0.3, { installed: 0, screws: 0, fastening: 'IDLE' });

    PART_ORDER.ST2.forEach((name, index) => {
      queueInstallPart(this, {
        product,
        name,
        label: PART_LABELS[name],
        robot: gantry,
        state: ASSEMBLY,
        clearance,
        clearAbove: clearAbove[name] ?? 0.3,
        gap: grip[name] ?? grip.default,
        openGap,
        timing,
        spinTurns: name === 'LeadScrew' ? this.definition.leadScrewTurns : 0,
        onInstalled: () => {
          this.status.installed = index + 1;
          // The heated bed comes with its cable attached; it lies coiled behind the printer.
          if (name === 'Bed') printer.stowAttachedCable(CABLE_NAMES.indexOf('Heated bed'));
        },
      });
      partScrews(name).forEach((id, screwIndex, all) => {
        queueDriveScrew(this, {
          gantry,
          point: screwPoint(id).add(origin),
          centerX: origin.x,
          state: FASTENING,
          label: `${PART_LABELS[name]} ${screwIndex + 1}/${all.length}`,
          onDriven: () => {
            printer.setScrew(id, true);
            this.status.screws += 1;
          },
        });
      });
      if (name === 'Motor_Y') {
        this.queue(ADJUST, 'Y belt looped on motor pulley · tensioned', 0.6, { fastening: 'BELT' }, {
          onEnd: () => printer.setBeltEngaged(true),
        });
      }
      if (name === 'XGantry') this.queue(ADJUST, 'Setting V-wheel eccentric nuts', 0.5, { fastening: 'ECCENTRICS' });
      if (name === 'LeadScrew') this.queue(ADJUST, 'Tightening Z coupler set screws', 0.4, { fastening: 'COUPLER' });
    });
    this.queue(ADJUST, 'Frame squareness check · uprights 90°', 0.5, { fastening: 'DONE' });
    this.queueToolMove(gantry, this.definition.gantry.home, ASSEMBLY, 'Gantry returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' });
  }
}
