/**
 * ST4 · Calibration & Testing. Station frame, metres / seconds.
 *
 * End-of-line functional test in a closed enclosure (entry and exit shutters lift for the
 * carrier), in the order a printer's own bring-up runs:
 *
 *   dock power & data connector to the mainboard's dock port →
 *   power-on self test (firmware, thermistors, endstops, hotend fan spin-up) →
 *   home X, then Y, then Z (each axis on its own) →
 *   belt tension check (X and Y belts plucked by short moves, frequency measured) →
 *   input-shaper resonance test (each axis swept with small fast moves) →
 *   3 × 3 bed mesh with the bed probe deployed →
 *   heat-up (hotend and bed to temperature) →
 *   first-layer purge line, then a 40 mm calibration cube layer by layer →
 *   cool-down, present the print, record results to the unit record → undock.
 * The bed flatness from the mesh and the cube's error go to ST5 with the unit.
 */
export const CALIBRATION_DEFINITION = {
  code: 'ST4',
  title: 'Calibration & Testing',
  color: '#7a4fc4',
  minZ: -1.7,
  enclosure: { halfX: 0.82, halfZ: 0.56, height: 2.05, shutterRise: 0.82 },
  dock: { retractedZ: -0.48, tipOffset: 0.004 },
  /** Probe points on the bed (bed-local X / Z); the probe sits 30 mm left of the nozzle. */
  probe: { grid: [-0.05, 0, 0.05], travel: 0.2, dip: 0.16, height: 0.012, deploy: 0.25 },
  print: { layers: 14, layerHeight: 0.04 / 14, side: 0.04, duration: 6.4, purge: 1.2 },
  temperatures: { hotend: 215, bed: 60, ambient: 24 },
  belts: { x: 92, y: 88 },
  resonance: { x: 47.2, y: 38.6 },
  timing: { shutter: 0.5, dock: 0.55, boot: 0.8, fans: 0.6, homeAxis: 0.5, belt: 0.7, resonance: 1.2, heat: 2.0, cool: 1.2, record: 0.5, undock: 0.4 },
};

export const CALIBRATION_STATES = Object.freeze({ TESTING: 'TESTING', CALIBRATING: 'CALIBRATING', PRINTING: 'TEST_PRINT' });
