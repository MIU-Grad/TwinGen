/**
 * ST1 · Component Kitting. Station frame, metres / seconds.
 *
 * Line-side supermarket kitting, as on real assembly lines: every component is presented at a
 * fixed, labelled location (part number + pick-to-light) and a SCARA robot picks one of each into
 * the carrier's kit tray, whose foam insert has a cut-out per part. The base frame (Y-axis
 * sub-assembly, built upstream) goes straight onto the carrier's frame locators.
 *
 *   small parts  – blue totes on the tote table (two per tote, picked front to back)
 *   long parts   – uprights, top bar, lead screw and X-axis assy on a V-saddle cradle
 *   bed assy     – stacked in a corner-post nest beside the robot
 *   base frame   – on a locating nest fed from pre-assembly
 * A run of kits empties one location each; the supermarket is replenished from the flow rack
 * behind (kanban), shown as a short replenishment step.
 */
export const KITTING_DEFINITION = {
  code: 'ST1',
  title: 'Component Kitting',
  color: '#2c5d8f',
  minZ: -2.35,
  scara: { position: [0.15, 0, -0.62], links: [0.55, 0.5], armHeight: 1.3, home: { x: 0.15, y: 1.12, z: -0.1, yaw: 0 } },
  toteTable: { x: 0.25, z: -1.1, length: 1.2, width: 0.5, height: 0.75 },
  /** Totes (station X, Z) per small part; size [x, z] inner. */
  totes: {
    Motor_Z: { x: -0.25, z: -0.97, size: [0.2, 0.11] },
    Motor_Y: { x: -0.03, z: -0.97, size: [0.22, 0.1] },
    PrintHead: { x: 0.17, z: -0.97, size: [0.15, 0.1] },
    Display: { x: 0.35, z: -0.97, size: [0.15, 0.1] },
    Harness: { x: 0.53, z: -0.97, size: [0.17, 0.1] },
    ElectronicsBox: { x: 0.02, z: -1.21, size: [0.2, 0.2] },
    PSU: { x: 0.33, z: -1.21, size: [0.24, 0.24] },
  },
  /** V-saddle cradle for long parts: lane X per part, parts centred at `z`. */
  cradle: { x: -0.6, z: -1.16, length: 0.6, width: 0.5, height: 0.75, lanes: { Upright_L: -0.77, Upright_R: -0.68, TopBar: -0.6, LeadScrew: -0.54, XGantry: -0.45 } },
  bedNest: { x: 0.8, z: -0.6, height: 0.72, stack: 2 },
  frameNest: { x: -0.72, z: -0.6, height: 0.72 },
  rack: { z: -1.85 },
  clearance: 0.14,
  timing: { approach: 0.55, descend: 0.3, grip: 0.15, lift: 0.25, transfer: 0.7, place: 0.3, release: 0.15, replenish: 1.2, home: 0.6, scan: 0.35 },
  /** Finger gap that holds each part (across the part's local Z). */
  grip: {
    BaseFrame: 0.025,
    Bed: 0.24,
    ElectronicsBox: 0.165,
    PSU: 0.205,
    XGantry: 0.025,
    Display: 0.025,
    PrintHead: 0.04,
    TopBar: 0.025,
    LeadScrew: 0.012,
    Upright_L: 0.045,
    Upright_R: 0.045,
    Harness: 0.06,
    default: 0.047,
  },
  openGap: 0.26,
};

export const KITTING_STATES = Object.freeze({ KITTING: 'KITTING', REPLENISH: 'REPLENISH' });
