/**
 * ST6 · Packaging & Dispatch. Station frame, metres / seconds.
 *
 * Behind the main conveyor: a carton line (erected cartons with a bottom foam insert), a
 * top-foam magazine and label applicator, a flap folder / taper bridge, and the dispatch pallet.
 * One long-stroke Cartesian gantry serves all of it: it lifts the printer off its carrier into
 * the carton, adds the top foam, and after closing, taping and labelling stacks the carton on the
 * pallet (2 × 2 × 2). The empty carrier returns down the lift to the return line.
 */
export const PACKAGING_DEFINITION = {
  code: 'ST6',
  title: 'Packaging & Dispatch',
  color: '#8a6a2c',
  minZ: -3.0,
  gantry: { x: [-0.7, 0.7], z: [-2.45, 0.1], beamY: 2.7, maxGap: 0.64, fingerLength: 0.2, minToolY: 0.62, home: { x: 0.0, y: 2.05, z: -0.6, yaw: 0 } },
  carton: { length: 0.6, width: 0.54, height: 0.62, wall: 0.006, flap: 0.005, foam: 0.035 },
  cartonLine: { z: -1.15, beltHeight: 0.55, start: -2.3, end: 0.5, spawnX: -1.75, packX: 0 },
  foamMagazine: { x: 0.52, z: -0.62, height: 0.75 },
  labeller: { x: -0.12, z: -0.6, retractedTip: -0.62 },
  taper: { park: 0.68, start: 0.3, end: -0.32 },
  pallet: { x: 0, z: -2.15, length: 1.25, width: 1.15, height: 0.144, columns: [-0.31, 0.31], rows: [-0.28, 0.28], layers: 2 },
  clearY: 2.1,
  timing: { approach: 0.7, descend: 0.55, grip: 0.25, lift: 0.6, transfer: 1.1, place: 0.6, release: 0.25, home: 0.8, infeed: 1.5, flaps: 0.6, tape: 1.2, label: 0.5, labelBack: 0.35, ship: 1.6 },
  grip: { printer: 0.025, foam: 0.5, carton: 0.54 },
  openGap: 0.62,
};

export const PACKAGING_STATES = Object.freeze({ PACKING: 'PACKING', CLOSING: 'CASE_CLOSING', PALLETIZING: 'PALLETIZING', DISPATCH: 'DISPATCH' });
