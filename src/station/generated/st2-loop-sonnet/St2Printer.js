import * as THREE from 'three';
import { box, cylinder, cylinderBetween, group, roundedBox } from '../../kit/Geometry.js';
import { ST2 } from './St2Definition.js';

// The product: an open-frame desktop printer, built part by part. Every builder returns a group
// named after the spec's part id, with its origin where St2Definition.js says (printer space).

/** Printer-specific finishes added to the kit's materials. */
export function addPrinterMaterials(kit) {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...kit,
    brass: standard({ color: 0xc9a045, metalness: 0.8, roughness: 0.35 }),
    foam: standard({ color: 0x3a3d42, roughness: 0.95 }),
    tray: standard({ color: 0x2f6fb0, roughness: 0.55 }),
    bedSheet: standard({ color: 0xd4a62a, metalness: 0.3, roughness: 0.45 }),
    frameBlack: standard({ color: 0x141517, metalness: 0.5, roughness: 0.45 }),
    motorGrey: standard({ color: 0x3d4146, metalness: 0.4, roughness: 0.5 }),
    endCap: standard({ color: 0xaeb4ba, metalness: 0.7, roughness: 0.4 }),
    spring: standard({ color: 0xf0c020, metalness: 0.2, roughness: 0.5 }),
    heater: standard({ color: 0x8a2b22, roughness: 0.6 }),
    beltRubber: standard({ color: 0x161616, roughness: 0.8 }),
    carrier: standard({ color: 0x8e949b, metalness: 0.3, roughness: 0.5 }),
    enclosure: standard({ color: 0x1d1f22, metalness: 0.3, roughness: 0.55 }),
    psu: standard({ color: 0xa9afb5, metalness: 0.7, roughness: 0.4 }),
    bag: standard({ color: 0xbfd6e6, transparent: true, opacity: 0.5, roughness: 0.2 }),
  };
}

/** Base frame (Y-axis sub-assembly), origin 0.032 above the carrier top. */
export function createBaseFrame(m) {
  const root = group(null, 'BaseFrame');
  const inner = group(root, 'Base frame body', [0, -0.032, 0]);
  [-1, 1].forEach((sx) => {
    roundedBox(inner, [0.04, 0.04, 0.433], [sx * 0.16, 0.032, 0], m.frameBlack, 'Side rail 4040', 0.002);
    [-1, 1].forEach((sz) => cylinder(inner, 0.013, 0.009, [sx * 0.16, 0.0075, sz * 0.19], m.rubber, 'Rubber foot', { segments: 12 }));
  });
  [-1, 1].forEach((sz) => {
    box(inner, [0.28, 0.04, 0.02], [0, 0.032, sz * 0.19], m.frameBlack, 'Cross member 2040');
    [-1, 1].forEach((sx) => box(inner, [0.05, 0.004, 0.05], [sx * 0.16, 0.054, sz * 0.19], m.frameDark, 'Corner gusset'));
  });
  box(inner, [0.04, 0.04, 0.34], [0, 0.032, 0], m.frameBlack, 'Centre rail 4040');
  cylinder(inner, 0.01, 0.02, [-0.084, 0.058, 0.215], m.plasticBlack, 'Y idler', { segments: 14 });
  box(inner, [0.008, 0.003, 0.025], [-0.084, 0.058, -0.205], m.beltRubber, 'Y belt tie');
  box(inner, [0.06, 0.03, 0.006], [0.1, 0.045, 0.2], m.frameDark, 'LCD bracket');
  [-0.1, 0.0].forEach((x) => box(inner, [0.012, 0.008, 0.012], [x, 0.056, 0.17], m.plasticBlack, 'Cable clip'));
  return root;
}

/** NEMA 17 on a bracket; origin 25 mm above the seat. `pulley` adds a GT2 pulley, else a coupler. */
function createMotor(m, name, { pulley, width }) {
  const root = group(null, name);
  roundedBox(root, [width, 0.004, pulley ? 0.042 : 0.05], [0, -0.023, 0], m.aluminium, 'Bracket plate', 0.002);
  roundedBox(root, [0.042, 0.034, 0.042], [0, -0.004, 0], m.motorGrey, 'Stepper body', 0.003);
  [-1, 1].forEach((s) => box(root, [0.042, 0.004, 0.042], [0, -0.004 + s * 0.019, 0], m.endCap, 'Motor end cap'));
  box(root, [0.012, 0.01, 0.02], [0.012, -0.01, 0.031], m.plasticBlack, 'Motor socket');
  if (pulley) {
    cylinder(root, 0.0025, 0.026, [-0.034, -0.019, 0], m.chrome, 'Motor shaft', { axis: 'x', segments: 8 });
    cylinder(root, 0.009, 0.012, [-0.039, -0.019, 0], m.aluminium, 'GT2 pulley', { axis: 'x', segments: 14 });
  } else {
    cylinder(root, 0.0025, 0.008, [0, 0.016, 0], m.chrome, 'Motor shaft', { segments: 8 });
    cylinder(root, 0.01, 0.024, [0, 0.031, 0], m.brushed, 'Shaft coupler', { segments: 14 });
    [0.5, -0.5].forEach((s) => cylinder(root, 0.0025, 0.006, [0.013 * s, 0.033, 0], m.chrome, 'Set screw', { axis: 'x', segments: 6 }));
  }
  return root;
}

export const createMotorZ = (m) => createMotor(m, 'Motor_Z', { pulley: false, width: 0.066 });
export const createMotorY = (m) => createMotor(m, 'Motor_Y', { pulley: true, width: 0.087 });

/** Bed assembly; origin at the centre of its bounding box. */
export function createBed(m) {
  const root = group(null, 'Bed');
  roundedBox(root, [0.2, 0.006, 0.247], [0, -0.001, 0], m.aluminium, 'Y carriage plate', 0.002);
  [-1, 1].forEach((side) => [-1, 1].forEach((sz) => {
    cylinder(root, 0.011, 0.02, [side * 0.031, -0.0305, sz * 0.08], m.plasticBlack, 'V-wheel', { segments: 14 });
    box(root, [0.02, 0.0165, 0.03], [side * 0.031, -0.0125, sz * 0.08], m.frameDark, 'Wheel hanger');
    cylinder(root, 0.007, 0.012, [side * 0.09, 0.0125, sz * 0.09], m.spring, 'Levelling spring', { segments: 8 });
    cylinder(root, 0.009, 0.008, [side * 0.09, -0.008, sz * 0.09], m.plasticBlack, 'Levelling knob', { segments: 10 });
  }));
  box(root, [0.016, 0.032, 0.03], [-0.084, -0.02, 0], m.frameDark, 'Belt clamp');
  roundedBox(root, [0.2, 0.006, 0.2], [0, 0.025, 0], m.aluminium, 'Heated bed', 0.002);
  roundedBox(root, [0.2, 0.002, 0.2], [0, 0.029, 0], m.bedSheet, 'Build sheet', 0.001);
  cylinderBetween(root, [0.05, 0.022, -0.1], [0.05, 0.0, -0.12], 0.003, m.hose, 'Heater cable', 6);
  return root;
}

/** Upright on a foot plate (2040 extrusion 20 × 40); origin at its centre. */
export function createUpright(m, id) {
  const root = group(null, id);
  roundedBox(root, [0.02, 0.396, 0.04], [0, 0.002, 0], m.frameBlack, 'Upright extrusion 2040', 0.002);
  box(root, [0.04, 0.004, 0.08], [0, -0.2, 0], m.frameDark, 'Foot plate');
  box(root, [0.008, 0.06, 0.06], [0, -0.17, 0], m.frameDark, 'Foot gusset');
  [-0.1, 0.0].forEach((y) => box(root, [0.01, 0.01, 0.012], [0.0, y, 0.026], m.plasticBlack, 'Cable clip'));
  if (id === 'Upright_R') box(root, [0.002, 0.04, 0.03], [0.011, 0.1, 0], m.safetyYellow, 'QC label');
  return root;
}

/** X axis: 2020 rail, V-wheel plates around each upright, carriage, X motor, belt and lead-screw nut arm. */
export function createXGantry(m) {
  const root = group(null, 'XGantry');
  box(root, [0.423, 0.02, 0.02], [0, 0, 0.012], m.frameBlack, 'X rail 2020');
  [-1, 1].forEach((side) => {
    box(root, [0.05, 0.08, 0.0165], [side * 0.16, 0, -0.0045], m.aluminium, 'X end plate front');
    box(root, [0.05, 0.08, 0.006], [side * 0.16, 0, -0.0625], m.aluminium, 'X end plate rear');
    [-0.025, 0.025].forEach((dx) => cylinder(root, 0.008, 0.008, [side * 0.16 + dx, 0.025, -0.0165], m.plasticBlack, 'V-wheel', { axis: 'z', segments: 12 }));
    box(root, [0.01, 0.01, 0.048], [side * 0.185, -0.03, -0.039], m.frameDark, 'Wheel axle plate');
  });
  roundedBox(root, [0.05, 0.07, 0.025], [0.09, 0, -0.0005], m.machineGrey, 'X carriage', 0.004);
  box(root, [0.05, 0.006, 0.04], [0.09, -0.02, 0.025], m.frameDark, 'Hotend shelf');
  roundedBox(root, [0.04, 0.04, 0.034], [-0.19, 0, -0.037], m.motorGrey, 'X motor', 0.003);
  box(root, [0.3, 0.003, 0.008], [0.0, 0.0, 0.0245], m.beltRubber, 'X belt');
  box(root, [0.012, 0.034, 0.01], [-0.135, -0.027, 0.012], m.frameDark, 'Nut arm post');
  box(root, [0.012, 0.008, 0.03], [-0.135, -0.04, 0.02], m.frameDark, 'Nut arm');
  cylinder(root, 0.008, 0.016, [-0.135, -0.04, 0.029], m.brass, 'Lead-screw nut', { segments: 12 });
  return root;
}

export function createLeadScrew(m) {
  const root = group(null, 'LeadScrew');
  cylinder(root, 0.004, 0.33, [0, 0, 0], m.stainless, 'Lead screw rod', { segments: 8 });
  box(root, [0.0025, 0.3, 0.0025], [0.0042, 0, 0], m.chrome, 'Thread flat');
  return root;
}

/** Top bar 2020 with a spool holder post and spindle; origin at the extrusion centre. */
export function createTopBar(m) {
  const root = group(null, 'TopBar');
  box(root, [0.36, 0.02, 0.02], [0, 0, 0], m.frameBlack, 'Top bar extrusion 2020');
  roundedBox(root, [0.02, 0.07, 0.02], [0.12, 0.045, 0], m.frameDark, 'Spool holder post', 0.003);
  cylinder(root, 0.005, 0.1, [0.12, 0.072, 0.0], m.chrome, 'Spool spindle', { axis: 'z', segments: 10 });
  cylinder(root, 0.009, 0.004, [0.12, 0.072, 0.05], m.plasticBlack, 'Spindle cap', { axis: 'z', segments: 10 });
  return root;
}

/** The parts that only ride along in the tray (fitted at ST3), drawn as simple recognisable shapes. */
export function createKitPart(m, def) {
  const root = group(null, def.id);
  const [w, h, d] = def.size;
  if (def.id === 'ElectronicsBox' || def.id === 'PSU') {
    const body = def.id === 'PSU' ? m.psu : m.enclosure;
    roundedBox(root, [w, h, d], [0, 0, 0], body, 'Housing', 0.004);
    [-1, 1].forEach((s) => box(root, [0.02, 0.004, 0.02], [s * (w / 2 + 0.008), -h / 2 + 0.004, s * 0.06], body, 'Mounting tab'));
    if (def.id === 'ElectronicsBox') {
      cylinder(root, 0.025, 0.004, [0, h / 2 + 0.001, -0.03], m.plasticBlack, 'Fan grille', { segments: 18 });
      for (let i = 0; i < 4; i += 1) box(root, [0.08, 0.002, 0.004], [0, h / 2 + 0.001, 0.02 + i * 0.01], m.frameDark, 'Vent slot');
    } else {
      box(root, [0.05, 0.012, 0.04], [0, h / 2 + 0.006, 0.05], m.safetyYellow, 'Terminal cover');
      cylinder(root, 0.004, 0.18, [0.02, h / 2 + 0.004, -0.08], m.hose, 'Power cable', { axis: 'z', segments: 6 });
    }
  } else if (def.id === 'PrintHead') {
    roundedBox(root, [0.059, 0.02, 0.03], [0, 0.03, 0], m.frameDark, 'Mount block', 0.003);
    box(root, [0.03, 0.03, 0.03], [0, 0.005, 0], m.aluminium, 'Heatsink');
    box(root, [0.04, 0.025, 0.012], [0, 0.0, 0.02], m.plasticBlack, 'Fan shroud');
    box(root, [0.012, 0.008, 0.016], [0, -0.02, 0], m.brass, 'Heater block');
    cylinder(root, 0.004, 0.012, [0, -0.032, 0], m.brass, 'Nozzle', { segments: 8 });
  } else if (def.id === 'Display') {
    roundedBox(root, [w, h, d], [0, 0, 0], m.enclosure, 'LCD housing', 0.004);
    box(root, [0.08, 0.03, 0.002], [-0.014, 0.004, d / 2 + 0.001], m.sightGlass, 'LCD screen');
    cylinder(root, 0.01, 0.014, [0.045, 0.0, d / 2 + 0.007], m.machineBlue, 'Encoder knob', { axis: 'z', segments: 12 });
  } else {
    roundedBox(root, [w, h, d], [0, 0, 0], m.bag, 'Clear bag', 0.004);
    [-1, 1].forEach((s) => cylinder(root, 0.016, 0.008, [s * 0.014, 0, 0], m.hose, 'Cable coil', { axis: 'y', segments: 12 }));
  }
  root.rotation.y = def.yaw;
  return root;
}

/** A screw head seated at a part's fastening point. */
export function createScrewHead(m, size, serial) {
  const r = { M3: 0.0035, M4: 0.0045, M5: 0.0055 }[size] ?? 0.0045;
  const root = group(null, `Screw ${serial}`);
  cylinder(root, r, 0.004, [0, 0.002, 0], m.chrome, 'Screw head', { segments: 12 });
  box(root, [r * 1.4, 0.0012, r * 0.35], [0, 0.0043, 0], m.frameDark, 'Screw slot');
  return root;
}

export const PART_BUILDERS = {
  Motor_Z: createMotorZ,
  Motor_Y: createMotorY,
  Bed: createBed,
  Upright_L: (m) => createUpright(m, 'Upright_L'),
  Upright_R: (m) => createUpright(m, 'Upright_R'),
  XGantry: createXGantry,
  LeadScrew: createLeadScrew,
  TopBar: createTopBar,
};

export const PRINTER_SIZE = [0.55, 0.48, 0.44];
export const PRINTER_PARTS = ST2.parts;
