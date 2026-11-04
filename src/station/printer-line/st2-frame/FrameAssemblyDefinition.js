/**
 * ST2 · Frame Assembly. Station frame, metres / seconds.
 *
 * The order follows the printer's real build sequence (as in i3-style assembly manuals): what
 * sits low and under other parts goes first, every part is fastened before the next one can
 * block its screws.
 *
 *   1. Z motor assy onto the left base rail ............ 2 × M4 screws
 *   2. Y motor assy onto the rear cross member ........... 2 × M4, then Y belt fitted & tensioned
 *   3. Bed assy onto the centre rail (V-wheels) .......... 2 × M3 belt-clamp screws
 *   4. Left upright onto its foot on the base rail ....... 2 × M5 (picked lying, swung upright)
 *   5. Right upright ..................................... 2 × M5
 *   6. X-axis assy slid down over both uprights .......... V-wheel eccentrics set
 *   7. Lead screw threaded down through the brass nut into the Z coupler, set screws tightened
 *   8. Top bar across the upright tops ................... 2 × M5
 *
 * One overhead Cartesian gantry does it all: a parallel gripper for parts and, beside it, an
 * automatic screwdriver fed with screws through a feed tube from the screw presenter.
 */
export const FRAME_DEFINITION = {
  code: 'ST2',
  title: 'Frame Assembly',
  color: '#e0782a',
  minZ: -1.5,
  gantry: { x: [-0.75, 0.75], z: [-0.45, 0.45], beamY: 2.3, maxGap: 0.26, home: { x: 0.0, y: 1.75, z: 0, yaw: 0 } },
  clearance: 0.12,
  /** Printer-space height the grasp point travels at, per part (clears what is already built). */
  clearAbove: { Motor_Z: 0.22, Motor_Y: 0.22, Bed: 0.3, Upright_L: 0.53, Upright_R: 0.53, XGantry: 0.56, LeadScrew: 0.62, TopBar: 0.55 },
  timing: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2, home: 0.7 },
  grip: { Bed: 0.24, XGantry: 0.025, TopBar: 0.025, Upright_L: 0.045, Upright_R: 0.045, LeadScrew: 0.012, default: 0.047 },
  openGap: 0.26,
  /** Lead screw turns while threading through the nut (T8, 8 mm per turn over the last 40 mm). */
  leadScrewTurns: 5,
};

export const FRAME_STATES = Object.freeze({ ASSEMBLY: 'FRAME_ASSEMBLY', FASTENING: 'FASTENING', ADJUST: 'ADJUSTING' });
