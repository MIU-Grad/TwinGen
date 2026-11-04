import * as THREE from 'three';
import { smoother } from '../../station-1/OilGeometry.js';
import { AssemblyCycle, trapezoidDuration, trapezoidTravel } from '../common/AssemblyCycle.js';
import { PRINTER_LINE, qualityFor } from '../common/PrinterLineDefinition.js';
import { INSPECTION_DEFINITION, INSPECTION_STATES } from './InspectionDefinition.js';

const lerp = THREE.MathUtils.lerp;

/** ST5 process: two-pass vision scan, verdict, label, and reject diversion for failed units. */
export class InspectionCycle extends AssemblyCycle {
  constructor({ parts, onUpdate, definition = INSPECTION_DEFINITION }) {
    super({ parts, code: definition.code, workState: INSPECTION_STATES.INSPECTING, inputStage: 'tested', onUpdate });
    this.definition = definition;
  }

  initialStatus() {
    return { scan: 'IDLE', checked: 0, total: this.definition.features, failedFeature: null, flatness: '—', verdict: null, passed: 0, rejected: 0, rejectBay: 0 };
  }

  resetEquipment() {
    const { equipment } = this.parts;
    equipment.scanner.set({ x: this.definition.scanner.park, active: false });
    equipment.labeller.set(this.definition.labeller.retractedTip);
    equipment.reject.setPopUp(0);
    this.rejects = [];
  }

  planWork(product) {
    const { scanner, labeller } = this.parts.equipment;
    const { timing, features, scanner: scan, labeller: labelDef } = this.definition;
    const { INSPECTING, LABELLING } = INSPECTION_STATES;
    // Units arriving without a test record (stand-alone) get the record ST4 would have made.
    product.quality ||= qualityFor(product.serial);
    const pass = product.quality.flatness <= PRINTER_LINE.qa.flatnessLimit;
    const failedFeature = pass ? null : 31;

    this.queue(INSPECTING, 'RFID read · loading test record', timing.rfid, { scan: 'READY', checked: 0, failedFeature: null, verdict: null, flatness: `${product.quality.flatness.toFixed(2)} mm` });
    this.queue(INSPECTING, 'Vision scan · forward pass', timing.forward, { scan: 'SCANNING' }, {
      onUpdate: (progress) => {
        scanner.set({ x: lerp(scan.park, scan.to, smoother(progress)), active: true });
        this.status.checked = Math.floor(progress * features * 0.6);
      },
    });
    this.queue(INSPECTING, 'Vision scan · return pass', timing.back, {}, {
      onUpdate: (progress) => {
        scanner.set({ x: lerp(scan.to, scan.from, smoother(progress)), active: true });
        this.status.checked = Math.floor(features * (0.6 + 0.4 * progress));
      },
    });
    this.queue(INSPECTING, `Analysing ${features} features + test record`, timing.analyse, { scan: 'ANALYSING' }, {
      onUpdate: (progress) => scanner.set({ x: lerp(scan.from, scan.park, smoother(progress)), active: false }),
      onEnd: () => {
        this.status.checked = features;
        this.status.failedFeature = failedFeature;
        this.status.verdict = pass ? 'PASS' : 'REJECT';
        product.verdict = pass ? 'PASS' : 'REJECT';
        this.alarm = !pass;
      },
    });

    // Right upright front face (2040 profile, 20 mm in front of its centre line).
    const tip = product.printerOrigin().z - 0.035 + 0.02 + 0.01;
    this.queue(LABELLING, pass ? 'Applying QC PASS label' : 'Applying REJECT tag', timing.label, { scan: pass ? 'PASS' : 'FAIL' }, {
      onUpdate: (progress) => labeller.set(lerp(labelDef.retractedTip, tip, smoother(progress))),
      onEnd: () => product.printer.setQcLabel(pass),
    });
    this.queue(LABELLING, 'Labeller retracting', timing.labelBack, {}, {
      onUpdate: (progress) => labeller.set(lerp(tip, labelDef.retractedTip, smoother(progress))),
    });
    if (pass) {
      this.queue(LABELLING, 'Released to packaging', 0, {}, { onEnd: () => { this.status.passed += 1; } });
    } else {
      this.planReject(product);
    }
  }

  /** Pop-up cross transfer lifts the carrier and drives it onto the reject lane. */
  planReject(product) {
    const { reject } = this.parts.equipment;
    const { timing, reject: lane } = this.definition;
    const { REJECT } = INSPECTION_STATES;
    // Bay full: the operator has cleared the oldest reject.
    if (this.rejects.length >= lane.slots.length) {
      const oldest = this.rejects.shift();
      this.discard(oldest.product);
    }
    const used = new Set(this.rejects.map((entry) => entry.slot));
    const slot = lane.slots.findIndex((_, index) => !used.has(index));
    const targetZ = lane.slots[slot];
    const baseY = PRINTER_LINE.beltHeight;
    this.queue(REJECT, 'Cross transfer rising', timing.rise, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        const t = smoother(progress);
        reject.setPopUp(t);
        this.setLocated(product, 1 - t);
        product.root.position.y = baseY + lane.rise * t;
        this.parts.conveyor.stop?.set(1 - t);
      },
    });
    const distance = targetZ - product.root.position.z;
    const duration = trapezoidDuration(distance);
    this.queue(REJECT, 'Diverting to reject lane', duration, { conveyor: 'DIVERT' }, {
      onUpdate: (progress) => {
        const z = trapezoidTravel(progress * duration, distance);
        product.root.position.z = z;
        if (z < -0.4) product.root.position.y = baseY;
        reject.spin(z);
      },
      onEnd: () => {
        this.rejects.push({ product, slot });
        this.status.rejected += 1;
        this.status.rejectBay = this.rejects.length;
        this.product = null;
      },
    });
    this.queue(REJECT, 'Cross transfer lowering', timing.lower, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => reject.setPopUp(1 - smoother(progress)),
      onEnd: () => { this.alarm = false; },
    });
  }
}
