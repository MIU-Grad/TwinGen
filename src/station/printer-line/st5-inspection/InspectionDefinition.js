/**
 * ST5 · Quality Inspection. Station frame, metres / seconds.
 *
 * A vision bridge with four cameras, LED light bars and a laser line scans the printer in two
 * passes, the result is combined with ST4's test record (bed flatness), and a labeller applies a
 * QC PASS sticker or a red REJECT tag. Rejected units are pushed sideways by a pop-up cross
 * transfer onto the reject lane; good units continue to packaging.
 */
export const INSPECTION_DEFINITION = {
  code: 'ST5',
  title: 'Quality Inspection',
  color: '#c8231d',
  minZ: -2.35,
  scanner: { railX: 1.35, railZ: 0.72, railY: 2.05, from: -0.85, to: 0.75, park: -1.15, archHalfZ: 0.5, archBottom: 1.0 },
  labeller: { postZ: 0.7, retractedTip: 0.42 },
  reject: { laneStart: -0.38, laneEnd: -2.2, slots: [-1.05, -1.7], rise: 0.022 },
  features: 46,
  timing: { rfid: 0.3, forward: 2.2, back: 1.5, analyse: 0.8, label: 0.45, labelBack: 0.35, rise: 0.3, lower: 0.3 },
};

export const INSPECTION_STATES = Object.freeze({ INSPECTING: 'INSPECTING', LABELLING: 'LABELLING', REJECT: 'REJECT' });
