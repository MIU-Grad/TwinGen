/**
 * ST3 · Electronics Wiring. Station frame, metres / seconds.
 *
 * Modules first, each fastened with the gantry's automatic screwdriver:
 *   mainboard enclosure and PSU hang from their tabs on the base rails (2 screws each), the
 *   hotend assy slides in under the X-carriage shelf from the front (2 screws from above), the
 *   LCD sits on its bracket (2 screws).
 * Then the harness. Motor and LCD cables come pre-made in the harness bag (connector on both
 * ends): the gripper takes end A out of the bag and plugs it into the device, takes end B and lays
 * the cable through the frame's cable clips (pressing it into each clip) and plugs it into its
 * mainboard socket. Hotend, heated-bed and PSU cables are part of their devices; only their free
 * ends are laid and plugged. The cable stays physically continuous the whole time: plugged end →
 * clips already laid → gripper → (still coiled rest).
 * Finally a continuity test through the dock port checks every circuit.
 */
export const WIRING_DEFINITION = {
  code: 'ST3',
  title: 'Electronics Wiring',
  color: '#2f9a4a',
  minZ: -1.6,
  gantry: { x: [-0.75, 0.75], z: [-0.45, 0.45], beamY: 2.3, maxGap: 0.22, home: { x: 0.0, y: 1.75, z: 0, yaw: 0 } },
  clearance: 0.12,
  /** Printer-space travel heights: modules, and the cable-handling safe height (above the top bar). */
  clearAbove: { ElectronicsBox: 0.2, PSU: 0.2, PrintHead: 0.62, Display: 0.2 },
  cableSafe: 0.58,
  timing: { approach: 0.55, descend: 0.35, grip: 0.18, lift: 0.3, transfer: 0.75, place: 0.4, release: 0.18, home: 0.7 },
  grip: { ElectronicsBox: 0.165, PSU: 0.205, PrintHead: 0.04, Display: 0.025, default: 0.047 },
  openGap: 0.22,
  /** The hotend slides 6 cm in from the front under its shelf. */
  hotendInsert: 0.06,
  cable: { gap: 0.008, open: 0.04, rise: 0.25, travel: 0.5, descend: 0.3, grip: 0.15, insert: 0.22, release: 0.15, perMetre: 1.8, min: 0.18, press: 0.12 },
  continuity: 1.2,
};

export const WIRING_STATES = Object.freeze({ INSTALL: 'INSTALL_ELECTRONICS', WIRING: 'WIRING', TEST: 'CONTINUITY_TEST' });
