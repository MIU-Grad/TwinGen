/**
 * 3D printer assembly line: data shared by all six stations. Metres / seconds.
 *
 * Every station is laid out in its own local frame with the same conventions:
 * - product flows along +X on a twin-strand pallet conveyor at z = 0;
 * - the operator walkway is on +Z, equipment and guard fencing on −Z;
 * - a work carrier (pallet) enters at the input port, is located at the work
 *   position (x = 0), and leaves from the output port.
 *
 * Because every station keeps all its maths in its own frame, a line can place
 * stations anywhere (unlike the lubricant line's Station 3, which must stay at the origin).
 */
export const PRINTER_LINE = {
  units: 'm',
  beltHeight: 0.85,
  conveyor: {
    start: -2.2,
    end: 2.2,
    /** Strand centre lines either side of the conveyor centre. */
    strandZ: 0.24,
    strandWidth: 0.06,
    speed: 0.45,
    ramp: 0.35,
  },
  /** Port positions along the station conveyor (carrier centre X). */
  ports: { input: -1.6, work: 0, output: 1.6 },
  carrier: {
    length: 1.2,
    width: 0.62,
    thickness: 0.03,
    /** Printer build zone and kit tray centres along the carrier (carrier local X). */
    buildX: -0.31,
    trayX: 0.29,
  },
  tray: { length: 0.6, width: 0.6, height: 0.045, floor: 0.012 },
  /** Overall size incl. PSU, mainboard box and LCD (an open-frame i3-style printer). */
  printer: { width: 0.55, depth: 0.44, height: 0.48 },
  /** Lift units at the line's ends move carriers to / from the return conveyor below. */
  lift: { drop: 0.5, duration: 0.9 },
  /** Gap between neighbouring stations' conveyors in a line (filled by a transfer conveyor). */
  transferLength: 1.2,
  /** Station slab half-length along X. */
  slabHalfLength: 2.35,
  /** Printers started per production run of the line. */
  runSize: 8,
  qa: { flatnessLimit: 0.12 },
};

/** Size of the line's pallet conveyors and lift units (kit `createPalletConveyor` / `createLiftUnit`). */
export const PALLET_CONVEYOR = Object.freeze({
  beltHeight: PRINTER_LINE.beltHeight,
  strandZ: PRINTER_LINE.conveyor.strandZ,
  strandWidth: PRINTER_LINE.conveyor.strandWidth,
  carrierLength: PRINTER_LINE.carrier.length,
});

export const PRINTER_LINE_SPEEDS = Object.freeze([1, 2, 10]);

/** Generic cycle states shared by every station (each adds its own work state). */
export const CYCLE_STATES = Object.freeze({
  IDLE: 'IDLE',
  WAITING: 'WAITING',
  INFEED: 'INFEED',
  OUTPUT: 'OUTPUT',
  HOLDING: 'HOLDING',
});

/** Product build stages, in line order. A unit is created at a stage for stand-alone stations. */
export const PRODUCT_STAGES = Object.freeze(['empty', 'kitted', 'framed', 'wired', 'tested', 'inspected']);

/**
 * Deterministic test results, so every run of the line behaves the same: bed flatness in mm
 * (measured by Station 4's mesh probing) and test-cube dimensional error in mm.
 */
export function qualityFor(serial) {
  const flatness = 0.04 + ((serial * 37) % 11) / 100;
  const dimError = 0.02 + ((serial * 13) % 7) / 100;
  return { flatness: Number(flatness.toFixed(2)), dimError: Number(dimError.toFixed(2)) };
}

export const serialLabel = (serial) => `P1-${String(serial).padStart(4, '0')}`;
