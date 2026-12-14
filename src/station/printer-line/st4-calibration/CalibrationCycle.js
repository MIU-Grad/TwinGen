import * as THREE from 'three';
import { smoother } from '../../kit/Motion.js';
import { AssemblyCycle } from '../common/AssemblyCycle.js';
import { ELECTRONICS_REAR_Z, PRINTER_AXES } from '../common/PrinterModel.js';
import { CYCLE_STATES, PRINTER_LINE, qualityFor } from '../common/PrinterLineDefinition.js';
import { CALIBRATION_DEFINITION, CALIBRATION_STATES } from './CalibrationDefinition.js';

const lerp = THREE.MathUtils.lerp;

/** Deterministic 3 × 3 bed mesh (µm) whose peak-to-valley equals the unit's flatness. */
function meshFor(serial, flatness) {
  const raw = Array.from({ length: 9 }, (_, index) => Math.sin(serial * 1.7 + index * 2.3) + 0.4 * Math.cos(serial + index));
  const min = Math.min(...raw);
  const max = Math.max(...raw);
  const span = flatness * 1000;
  return raw.map((value) => Math.round(((value - min) / (max - min || 1)) * span - span / 2));
}

/** ST4 process: dock, boot, home, probe, heat, print the calibration cube, cool, record. */
export class CalibrationCycle extends AssemblyCycle {
  constructor({ parts, onUpdate, definition = CALIBRATION_DEFINITION }) {
    super({ parts, code: definition.code, workState: CALIBRATION_STATES.TESTING, inputStage: 'wired', onUpdate });
    this.definition = definition;
  }

  initialStatus() {
    return { test: 'IDLE', hotend: 24, bed: 24, probed: 0, mesh: Array(9).fill(null), flatness: '—', dimError: '—', print: 0, result: '—', dock: 'RETRACTED', belts: '—', resonance: '—' };
  }

  resetEquipment() {
    const { equipment } = this.parts;
    equipment.shutters.forEach((shutter) => shutter.set(0));
    equipment.setPlug(this.definition.dock.retractedZ);
  }

  // The entry shutter belongs to the intake, the exit shutter to the output.
  shutterStep(index, open, label) {
    const shutter = this.parts.equipment.shutters[index];
    this.queue(index === 0 ? CYCLE_STATES.INFEED : CYCLE_STATES.OUTPUT, label, this.definition.timing.shutter, {}, {
      onUpdate: (progress) => shutter.set(open ? smoother(progress) : 1 - smoother(progress)),
    });
  }

  beforeIntake() { this.shutterStep(0, true, 'Opening entry shutter'); }

  afterIntake() { this.shutterStep(0, false, 'Closing entry shutter'); }

  beforeOutput() { this.shutterStep(1, true, 'Opening exit shutter'); }

  afterOutput() { this.shutterStep(1, false, 'Closing exit shutter'); }

  planWork(product) {
    const { equipment } = this.parts;
    const { printer } = product;
    const { dock, probe, print, temperatures: T, timing, belts, resonance } = this.definition;
    const { TESTING, CALIBRATING, PRINTING } = CALIBRATION_STATES;
    const quality = qualityFor(product.serial);
    const mesh = meshFor(product.serial, quality.flatness);
    const origin = product.printerOrigin();
    const boxRear = origin.z + ELECTRONICS_REAR_Z - dock.tipOffset;
    const axisMove = (state, label, duration, to, status = {}) => {
      let from;
      this.queue(state, label, duration, status, {
        onStart: () => { from = { ...printer.axes }; },
        onUpdate: (progress) => {
          const t = smoother(progress);
          printer.setAxes({ head: lerp(from.head, to.head ?? from.head, t), bed: lerp(from.bed, to.bed ?? from.bed, t), nozzle: lerp(from.nozzle, to.nozzle ?? from.nozzle, t) });
        },
      });
    };
    let fanAngle = 0;

    this.queue(TESTING, 'Docking power & data connector', timing.dock, { test: 'DOCKING', dock: 'EXTENDING', mesh: Array(9).fill(null), probed: 0, print: 0, flatness: '—', dimError: '—', result: '—', belts: '—', resonance: '—' }, {
      onUpdate: (progress) => equipment.setPlug(lerp(dock.retractedZ, boxRear, smoother(progress))),
      onEnd: () => { this.status.dock = 'DOCKED'; },
    });
    this.queue(TESTING, 'Power-on self test · firmware, thermistors, endstops', timing.boot, { test: 'POST' }, {
      onStart: () => printer.setDisplay(['SELF TEST', 'FW 2.4.1']),
    });
    this.queue(TESTING, 'Fan test · hotend fan spin-up', timing.fans, { test: 'FANS' }, {
      onUpdate: (progress, previous) => {
        fanAngle += (progress - previous) * 80;
        printer.spinFan(fanAngle);
      },
      onEnd: () => printer.setDisplay(['P1 READY', product.label]),
    });
    axisMove(CALIBRATING, 'Homing X axis', timing.homeAxis, { head: PRINTER_AXES.head[0] }, { test: 'HOMING' });
    axisMove(CALIBRATING, 'Homing Y axis', timing.homeAxis, { bed: PRINTER_AXES.bed[1] });
    axisMove(CALIBRATING, 'Homing Z axis', timing.homeAxis, { nozzle: probe.height });
    axisMove(CALIBRATING, 'Z clear for axis tests', 0.3, { head: 0, bed: 0, nozzle: 0.06 });

    // Belt tension: short pluck moves on each axis, belt frequency read back.
    this.queue(CALIBRATING, 'Belt tension check · X / Y', timing.belt, { test: 'BELTS' }, {
      onUpdate: (progress) => {
        const pluck = Math.sin(progress * Math.PI * 10) * 0.012 * (1 - progress);
        printer.setAxes(progress < 0.5 ? { head: pluck, bed: 0 } : { head: 0, bed: pluck });
      },
      onEnd: () => { this.status.belts = `X ${belts.x} Hz · Y ${belts.y} Hz`; },
    });
    // Input shaper: each axis swept with small, fast oscillation (frequency rising).
    this.queue(CALIBRATING, 'Resonance test · input shaper X / Y', timing.resonance, { test: 'RESONANCE' }, {
      onUpdate: (progress) => {
        const local = (progress % 0.5) * 2;
        const shake = Math.sin(local * local * Math.PI * 60) * 0.004;
        printer.setAxes(progress < 0.5 ? { head: shake, bed: 0 } : { head: 0, bed: shake });
      },
      onEnd: () => {
        this.status.resonance = `X ${resonance.x} Hz · Y ${resonance.y} Hz`;
        printer.setAxes({ head: 0, bed: 0 });
      },
    });

    // 3 × 3 bed mesh: the probe pin deploys; each point is brought under the probe
    // (head X with the probe's offset, bed moving the opposite way along Y) and touched.
    this.queue(CALIBRATING, 'Deploying bed probe', probe.deploy, { test: 'PROBING' }, {
      onUpdate: (progress) => printer.setProbe(smoother(progress)),
    });
    probe.grid.forEach((pz, row) => probe.grid.forEach((px, column) => {
      const index = row * 3 + column;
      axisMove(CALIBRATING, `Probing bed point ${index + 1}/9`, probe.travel, { head: px - PRINTER_AXES.probeOffset, bed: -pz, nozzle: probe.height + 0.012 }, { test: 'PROBING' });
      this.queue(CALIBRATING, `Probing bed point ${index + 1}/9`, probe.dip, {}, {
        onUpdate: (progress) => printer.setAxes({ nozzle: probe.height + 0.012 * (1 - Math.sin(progress * Math.PI)) }),
        onEnd: () => {
          this.status.mesh = this.status.mesh.map((value, i) => (i === index ? mesh[index] : value));
          this.status.probed = index + 1;
        },
      });
    }));
    this.queue(CALIBRATING, 'Bed mesh stored · probe stowed', probe.deploy, {}, {
      onUpdate: (progress) => printer.setProbe(1 - smoother(progress)),
      onEnd: () => { this.status.flatness = `${quality.flatness.toFixed(2)} mm`; },
    });

    axisMove(CALIBRATING, 'Moving to purge start', 0.4, { head: -0.09, bed: -0.06, nozzle: 0.01 });
    this.queue(TESTING, `Heating hotend ${T.hotend} °C · bed ${T.bed} °C`, timing.heat, { test: 'HEATING' }, {
      onUpdate: (progress) => {
        const t = 1 - (1 - progress) ** 2;
        printer.setHeat(t);
        this.status.hotend = lerp(T.ambient, T.hotend, t);
        this.status.bed = lerp(T.ambient, T.bed, t);
        printer.setDisplay([`E ${Math.round(this.status.hotend)}/${T.hotend}C`, `B ${Math.round(this.status.bed)}/${T.bed}C`]);
      },
    });
    // First layer: purge line along the front edge, then the cube.
    this.queue(PRINTING, 'First layer · purge line', print.purge, { test: 'FIRST LAYER' }, {
      onUpdate: (progress) => {
        printer.setAxes({ head: lerp(-0.09, 0.09, progress), bed: -0.06, nozzle: print.layerHeight });
        printer.setPurge(progress);
      },
    });
    axisMove(PRINTING, 'Moving to cube start', 0.4, { head: -0.02, bed: 0.02, nozzle: print.layerHeight });

    // Calibration cube: per layer the nozzle traces the square perimeter, then steps up.
    const half = print.side / 2;
    const perimeter = (u) => {
      const side = Math.floor(u * 4) % 4;
      const f = u * 4 - Math.floor(u * 4);
      const corners = [[-half, -half], [half, -half], [half, half], [-half, half]];
      const [ax, az] = corners[side];
      const [bx, bz] = corners[(side + 1) % 4];
      return [lerp(ax, bx, f), lerp(az, bz, f)];
    };
    this.queue(PRINTING, 'Printing 40 mm calibration cube', print.duration, { test: 'PRINTING' }, {
      onStart: () => printer.setDisplay(['PRINTING', 'cal_cube.gcode']),
      onUpdate: (progress, previous) => {
        const layers = progress * print.layers;
        const layer = Math.min(Math.floor(layers), print.layers - 1);
        const [x, z] = perimeter(layers - Math.floor(layers));
        printer.setAxes({ head: x, bed: -z, nozzle: (layer + 1) * print.layerHeight + 0.0004 });
        printer.setTestPrint(progress);
        fanAngle += (progress - previous) * 400;
        printer.spinFan(fanAngle);
        this.status.print = progress;
      },
    });
    this.queue(TESTING, 'Cooling down · presenting print', timing.cool, { test: 'COOLING' }, {
      onStart: () => printer.setDisplay(['PRINT DONE', 'Cooling...']),
      onUpdate: (progress) => {
        const t = 1 - progress;
        printer.setHeat(t * t);
        this.status.hotend = lerp(T.ambient + 40, T.hotend, t);
        this.status.bed = lerp(T.ambient + 10, T.bed, t);
      },
    });
    axisMove(TESTING, 'Parking axes', 0.6, { head: 0, bed: 0, nozzle: PRINTER_AXES.nozzleRest });
    this.queue(TESTING, 'Recording test results to unit record', timing.record, { test: 'RESULTS' }, {
      onEnd: () => {
        product.quality = quality;
        this.status.dimError = `${quality.dimError.toFixed(2)} mm`;
        this.status.result = quality.flatness > PRINTER_LINE.qa.flatnessLimit ? 'OUT OF SPEC' : 'IN SPEC';
        printer.setDisplay(['TEST DONE', `Flat ${quality.flatness.toFixed(2)}mm`]);
      },
    });
    this.queue(TESTING, 'Undocking connector', timing.undock, { dock: 'RETRACTING' }, {
      onUpdate: (progress) => equipment.setPlug(lerp(boxRear, dock.retractedZ, smoother(progress))),
      onEnd: () => {
        this.status.dock = 'RETRACTED';
        printer.setDisplay(['READY', 'Test print OK']);
      },
    });
  }
}
