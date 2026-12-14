// src/station/generated/st2-pilot-opus/Printer.js
import * as THREE from 'three';
import { box, cylinder, group, pipeRun, roundedBox } from '../../kit/Geometry.js';
import { textLabel } from '../../kit/Materials.js';
import { FRAME_ASSEMBLY } from './FrameAssemblyDefinition.js';

/**
 * The product: a work carrier with an open-frame desktop 3D printer, kitted.
 *
 * WorkCarrier (origin: centre of its underside, on the belt)
 * ├── Carrier plate · wear strips · bushings · frame locators · RFID tag · serial plate
 * └── Printer (product frame: bottom centre of the printer on the carrier top, build zone)
 *     ├── BaseFrame (pre-assembled)
 *     ├── KitTray (foam insert with cut-outs)
 *     ├── Motor_Z · Motor_Y · Bed · Upright_L · Upright_R · XGantry · LeadScrew · TopBar
 *     └── ElectronicsBox · PSU · PrintHead · Display · Harness (ride along to ST3)
 * Every part's origin is its spec position; screws are hidden until driven.
 */

const SCREW_RADIUS = { M3: 0.0028, M4: 0.0035, M5: 0.0043 };

/** Adds the cap screws of a part (hidden until driven). Returns them in spec order. */
function addScrews(part, materials, screws) {
  return screws.map(([size, [x, y, z]], i) => {
    const r = SCREW_RADIUS[size];
    const screw = cylinder(part, r, 0.003, [x, y + 0.0015, z], materials.screwHead, `${size} screw ${i + 1}`, { segments: 8 });
    screw.visible = false;
    return screw;
  });
}

function nema17(parent, materials, position, name) {
  const motor = group(parent, name, position);
  roundedBox(motor, [0.042, 0.03, 0.042], [0, -0.004, 0], materials.motor, 'Stepper body', 0.003);
  box(motor, [0.043, 0.004, 0.043], [0, 0.013, 0], materials.frameDark, 'Stepper end cap');
  box(motor, [0.043, 0.004, 0.043], [0, -0.021, 0], materials.frameDark, 'Stepper end cap');
  roundedBox(motor, [0.012, 0.008, 0.01], [0.024, -0.012, 0], materials.plasticBlack, 'Motor socket', 0.002);
  return motor;
}

function createMotorZ(materials) {
  const part = group(null, 'Motor_Z');
  roundedBox(part, [0.066, 0.004, 0.05], [-0.012, -0.023, 0], materials.bracket, 'Motor bracket plate', 0.002);
  nema17(part, materials, [0, 0, 0], 'Z stepper');
  cylinder(part, 0.0025, 0.006, [0, 0.0175, 0], materials.chrome, 'Motor shaft', { segments: 8 });
  cylinder(part, 0.01, 0.014, [0, 0.027, 0], materials.aluminium, 'Shaft coupler', { segments: 16 });
  [0.022, 0.03].forEach((y) => cylinder(part, 0.002, 0.004, [0, y, 0.011], materials.frameDark, 'Coupler set screw', { segments: 6, axis: 'z' }));
  return { part, screws: addScrews(part, materials, FRAME_ASSEMBLY.parts[0].screws) };
}

function createMotorY(materials) {
  const part = group(null, 'Motor_Y');
  roundedBox(part, [0.087, 0.004, 0.042], [0, -0.023, 0], materials.bracket, 'Motor bracket plate', 0.002);
  nema17(part, materials, [0, 0, 0], 'Y stepper');
  cylinder(part, 0.0025, 0.004, [0, 0.017, 0], materials.chrome, 'Motor shaft', { segments: 8 });
  cylinder(part, 0.007, 0.008, [0, 0.021, 0], materials.chrome, 'GT2 pulley', { segments: 16 });
  const loop = group(part, 'Y belt loop');
  box(loop, [0.018, 0.006, 0.03], [0, 0.021, 0.008], materials.belt, 'Belt over pulley');
  box(loop, [0.006, 0.03, 0.002], [0, 0.006, 0.023], materials.belt, 'Belt drop');
  loop.visible = false;
  return { part, screws: addScrews(part, materials, FRAME_ASSEMBLY.parts[1].screws), loop };
}

function createBed(materials) {
  const part = group(null, 'Bed');
  roundedBox(part, [0.235, 0.006, 0.247], [0, -0.001, 0], materials.aluminium, 'Y carriage plate', 0.003);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    box(part, [0.006, 0.016, 0.016], [sx * 0.037, -0.012, sz * 0.09], materials.aluminium, 'Wheel bracket');
    cylinder(part, 0.0115, 0.008, [sx * 0.026, -0.03, sz * 0.09], materials.plasticBlack, 'V-wheel', { axis: 'x', segments: 16 });
    cylinder(part, 0.006, 0.026, [sx * 0.09, 0.015, sz * 0.09], materials.spring, 'Levelling spring', { segments: 8 });
    cylinder(part, 0.01, 0.012, [sx * 0.09, -0.011, sz * 0.09], materials.knob, 'Levelling knob', { segments: 12 });
  }));
  roundedBox(part, [0.06, 0.012, 0.02], [0, -0.01, 0.12], materials.plasticBlack, 'Belt clamp', 0.002);
  roundedBox(part, [0.235, 0.01, 0.21], [0, 0.033, -0.005], materials.aluminium, 'Heated bed', 0.002);
  box(part, [0.225, 0.003, 0.2], [0, 0.0395, -0.005], materials.buildSheet, 'Build sheet');
  pipeRun(part, [[-0.08, 0.03, -0.11], [-0.08, 0.012, -0.13], [-0.06, 0.004, -0.13]], 0.003, materials.hose, 'Heater cable');
  return { part, screws: addScrews(part, materials, FRAME_ASSEMBLY.parts[2].screws) };
}

function createUpright(materials, index) {
  const def = FRAME_ASSEMBLY.parts[index];
  const part = group(null, def.id);
  box(part, [0.04, 0.002, 0.07], [0, -0.201, 0], materials.bracket, 'Foot plate');
  roundedBox(part, [0.04, 0.4, 0.014], [0, 0.002, 0], materials.extrusion, '2040 extrusion', 0.002);
  box(part, [0.004, 0.04, 0.03], [0.022, -0.18, 0], materials.bracket, 'Gusset');
  [-0.05, 0.08].forEach((y) => box(part, [0.01, 0.012, 0.022], [-0.022, y, 0], materials.plasticBlack, 'Cable clip'));
  if (def.id === 'Upright_R') {
    const label = new THREE.MeshStandardMaterial({ map: textLabel({ width: 256, height: 128, background: '#ffe066', lines: [{ text: 'QC OK', size: 56, y: 0.5 }] }), roughness: 0.6 });
    box(part, [0.004, 0.03, 0.014], [0.0225, 0.1, 0], label, 'QC label');
    part.userData.ownMaterial = label;
  }
  return { part, screws: addScrews(part, materials, def.screws) };
}

function createXGantry(materials) {
  const part = group(null, 'XGantry');
  roundedBox(part, [0.38, 0.02, 0.02], [0, 0, -0.005], materials.extrusion, '2020 X rail', 0.002);
  [-1, 1].forEach((side) => {
    roundedBox(part, [0.006, 0.08, 0.09], [side * 0.193, 0, -0.025], materials.plasticBlack, 'X end plate', 0.002);
    [-0.054, -0.018].forEach((z) => [-0.025, 0.025].forEach((y) => {
      cylinder(part, 0.009, 0.006, [side * 0.16, y, z], materials.plasticBlack, 'V-wheel', { axis: 'x', segments: 12 });
      cylinder(part, 0.002, 0.03, [side * 0.176, y, z], materials.chrome, 'Wheel axle', { axis: 'x', segments: 6 });
    }));
  });
  roundedBox(part, [0.07, 0.06, 0.006], [0.02, 0, 0.008], materials.aluminium, 'X carriage', 0.002);
  roundedBox(part, [0.05, 0.004, 0.035], [0.02, -0.028, 0.028], materials.aluminium, 'Hotend shelf', 0.001);
  box(part, [0.34, 0.002, 0.006], [0, 0.011, -0.005], materials.belt, 'X belt');
  nema17(part, materials, [-0.169, 0, 0.033], 'X motor');
  box(part, [0.012, 0.01, 0.024], [-0.135, 0, 0.012], materials.aluminium, 'Lead nut arm');
  cylinder(part, 0.011, 0.012, [-0.135, 0, 0.029], materials.brass, 'Lead screw nut', { segments: 16 });
  return { part, screws: [] };
}

function createLeadScrew(materials) {
  const part = group(null, 'LeadScrew');
  cylinder(part, 0.004, 0.33, [0, 0, 0], materials.stainless, 'T8 lead screw', { segments: 10 });
  cylinder(part, 0.0045, 0.006, [0, 0.1, 0], materials.chrome, 'Thread mark', { segments: 6 });
  return { part, screws: [] };
}

function createTopBar(materials) {
  const part = group(null, 'TopBar');
  roundedBox(part, [0.36, 0.02, 0.02], [0, 0, 0], materials.extrusion, '2020 top bar', 0.002);
  cylinder(part, 0.008, 0.06, [0, 0.04, 0], materials.plasticBlack, 'Spool holder post', { segments: 12 });
  cylinder(part, 0.006, 0.08, [0, 0.07, 0.04], materials.plasticBlack, 'Spool spindle', { axis: 'z', segments: 12 });
  return { part, screws: addScrews(part, materials, FRAME_ASSEMBLY.parts[7].screws) };
}

/** The pre-assembled base frame (Y-axis sub-assembly). Origin at its spec position. */
function createBaseFrame(materials) {
  const base = group(null, 'BaseFrame');
  [-1, 1].forEach((side) => {
    roundedBox(base, [0.04, 0.04, 0.433], [side * 0.16, 0, 0], materials.extrusion, '4040 side rail', 0.003);
    [-1, 1].forEach((end) => {
      cylinder(base, 0.012, 0.012, [side * 0.16, -0.026, end * 0.2], materials.rubber, 'Rubber foot', { segments: 12 });
      box(base, [0.004, 0.03, 0.03], [side * 0.137, 0.005, end * 0.165], materials.bracket, 'Corner gusset');
    });
    roundedBox(base, [0.28, 0.04, 0.02], [0, 0, side * 0.19], materials.extrusion, '2040 cross member', 0.002);
  });
  roundedBox(base, [0.04, 0.04, 0.36], [0, 0, 0], materials.extrusion, '4040 centre rail', 0.003);
  cylinder(base, 0.008, 0.012, [-0.045, 0.03, 0.205], materials.chrome, 'Y idler', { segments: 12 });
  box(base, [0.014, 0.02, 0.014], [-0.045, 0.024, 0.205], materials.plasticBlack, 'Y idler bracket');
  box(base, [0.006, 0.002, 0.37], [-0.045, 0.039, 0.02], materials.belt, 'Y belt');
  box(base, [0.012, 0.008, 0.012], [-0.045, 0.034, -0.16], materials.plasticBlack, 'Belt tie-off');
  roundedBox(base, [0.05, 0.044, 0.004], [-0.2, 0.0, 0.2185], materials.bracket, 'LCD bracket', 0.001);
  [-0.1, 0.1].forEach((z) => box(base, [0.012, 0.008, 0.01], [0.184, 0.0, z], materials.plasticBlack, 'Cable clip'));
  return base;
}

/** Ride-along parts: simple bodies, a little smaller than their spec size so they sit apart. */
function createPassenger(materials, id) {
  const part = group(null, id);
  if (id === 'ElectronicsBox') {
    roundedBox(part, [0.1, 0.044, 0.14], [0, 0, 0], materials.plasticBlack, 'Enclosure', 0.004);
    cylinder(part, 0.02, 0.002, [0, 0.023, 0.03], materials.frameDark, 'Fan grille', { segments: 16 });
    box(part, [0.06, 0.006, 0.01], [0, 0.025, -0.05], materials.knob, 'Board sockets');
  } else if (id === 'PSU') {
    roundedBox(part, [0.11, 0.044, 0.17], [0, 0, 0], materials.stainless, 'PSU housing', 0.003);
    box(part, [0.09, 0.008, 0.02], [0, 0.025, 0.07], materials.plasticBlack, 'Terminal cover');
    pipeRun(part, [[0.03, 0.02, -0.085], [0.03, 0.006, -0.098], [-0.02, 0.0, -0.098]], 0.003, materials.hose, 'Power cable');
  } else if (id === 'PrintHead') {
    roundedBox(part, [0.04, 0.02, 0.03], [0, 0.028, 0], materials.aluminium, 'Mount block', 0.002);
    cylinder(part, 0.011, 0.028, [0, 0.004, 0], materials.aluminium, 'Heatsink', { segments: 12 });
    roundedBox(part, [0.02, 0.012, 0.02], [0, -0.016, 0], materials.aluminium, 'Heater block', 0.001);
    cylinder(part, 0.003, 0.008, [0, -0.026, 0], materials.brass, 'Nozzle', { segments: 6, radiusBottom: 0.001 });
    roundedBox(part, [0.008, 0.04, 0.03], [0.022, 0.0, 0], materials.plasticBlack, 'Fan shroud', 0.002);
  } else if (id === 'Display') {
    roundedBox(part, [0.11, 0.05, 0.026], [0, 0, 0], materials.plasticBlack, 'LCD housing', 0.003);
    box(part, [0.06, 0.03, 0.002], [-0.015, 0.004, 0.0135], materials.screen, 'LCD screen');
    cylinder(part, 0.008, 0.008, [0.038, 0, 0.017], materials.knob, 'Encoder knob', { axis: 'z', segments: 12 });
  } else {
    roundedBox(part, [0.054, 0.026, 0.05], [0, 0, 0], materials.guard, 'Clear bag', 0.006);
    [-0.01, 0.01].forEach((x) => cylinder(part, 0.012, 0.012, [x, 0, 0], materials.hose, 'Cable coil', { segments: 10 }));
  }
  return part;
}

/** Foam insert texture: a darker cut-out and the part number under each part (shared). */
export function foamTexture() {
  const { tray } = FRAME_ASSEMBLY;
  const spots = [
    ['P1-210', 0.69, -0.025, 0.07, 0.054], ['P1-220', 0.77, -0.025, 0.09, 0.046], ['P1-400', 0.7725, -0.1775, 0.24, 0.25],
    ['P1-110', 0.34, 0, 0.045, 0.41], ['P1-111', 0.43, 0, 0.045, 0.41], ['P1-300', 0.605, 0, 0.12, 0.43],
    ['P1-230', 0.525, 0, 0.014, 0.34], ['P1-120', 0.49, 0, 0.03, 0.37], ['P1-500', 0.775, 0.05, 0.14, 0.1],
    ['P1-510', 0.775, 0.155, 0.17, 0.11], ['P1-600', 0.85, -0.025, 0.045, 0.034], ['P1-520', 0.72, 0.255, 0.11, 0.03], ['P1-530', 0.84, 0.255, 0.054, 0.05],
  ];
  const size = tray.size[0];
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext('2d');
  context.fillStyle = '#2b2f36';
  context.fillRect(0, 0, 512, 512);
  const px = (metres) => (metres / size) * 512;
  spots.forEach(([number, x, z, w, d]) => {
    const cx = px(x - tray.at[0] + size / 2);
    const cz = px(z + size / 2);
    context.fillStyle = '#15171b';
    context.fillRect(cx - px(w) / 2, cz - px(d) / 2, px(w), px(d));
    context.fillStyle = '#c9ced6';
    context.font = 'bold 13px Arial, sans-serif';
    context.textAlign = 'center';
    context.fillText(number, cx, Math.min(cz + px(d) / 2 + 12, 508));
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createKitTray(materials) {
  const { tray } = FRAME_ASSEMBLY;
  const [w, h, d] = tray.size;
  const root = group(null, 'KitTray', tray.at);
  roundedBox(root, [w, tray.floor, d], [0, tray.floor / 2, 0], materials.tray, 'Tray floor', 0.003);
  [-1, 1].forEach((side) => {
    roundedBox(root, [w, h, tray.wall], [0, h / 2, side * (d / 2 - tray.wall / 2)], materials.tray, 'Tray wall', 0.002);
    roundedBox(root, [tray.wall, h, d - 2 * tray.wall], [side * (w / 2 - tray.wall / 2), h / 2, 0], materials.tray, 'Tray wall', 0.002);
  });
  box(root, [w - 2 * tray.wall - 0.002, tray.foam, d - 2 * tray.wall - 0.002], [0, tray.floor + tray.foam / 2 - 0.004, 0], materials.foam, 'Foam insert');
  // Foam risers the bed's wheels rest on.
  [-1, 1].forEach((sz) => box(root, [0.08, 0.026, 0.03], [0.1725, 0.0265, -0.1775 + sz * 0.09], materials.foamPlain, 'Foam riser'));
  return root;
}

/**
 * A new work carrier with a kitted printer. Returns { carrier, printer, parts: { id: { part,
 * screws, loop? } }, dispose() } — dispose frees the carrier's own serial-plate material.
 */
export function createKittedCarrier(materials, serial) {
  const { carrier: def } = FRAME_ASSEMBLY;
  const [length, thick, width] = def.size;
  const carrier = group(null, 'WorkCarrier');
  roundedBox(carrier, [length, thick - 0.004, width], [0, 0.004 + (thick - 0.004) / 2, 0], materials.carrier, 'Carrier plate', 0.008);
  [-1, 1].forEach((side) => box(carrier, [length - 0.04, 0.004, 0.06], [0, 0.002, side * 0.24], materials.plasticBlack, 'Wear strip'));
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    cylinder(carrier, 0.014, 0.006, [sx * 0.55, thick + 0.003, sz * 0.27], materials.chrome, 'Locating bushing', { segments: 14 });
    box(carrier, [0.012, 0.012, 0.036], [def.buildX + sx * 0.185, thick + 0.006, sz * 0.2], materials.plasticBlack, 'Frame locator');
  }));
  roundedBox(carrier, [0.04, 0.012, 0.006], [0.35, thick / 2, width / 2 + 0.003], materials.plasticBlack, 'RFID tag', 0.002);
  const plateMaterial = new THREE.MeshStandardMaterial({ map: textLabel({ width: 384, height: 96, background: '#dfe3e8', lines: [{ text: serial, size: 60, y: 0.5 }] }), metalness: 0.4, roughness: 0.4 });
  box(carrier, [0.14, 0.02, 0.004], [-0.3, thick / 2, width / 2 + 0.002], plateMaterial, 'Serial plate');

  const printer = group(carrier, 'Printer', [def.buildX, thick, 0]);
  const base = createBaseFrame(materials);
  base.position.set(...FRAME_ASSEMBLY.baseFrameAt);
  printer.add(base);
  printer.add(createKitTray(materials));

  const builders = [createMotorZ, createMotorY, createBed, (m) => createUpright(m, 3), (m) => createUpright(m, 4), createXGantry, createLeadScrew, createTopBar];
  const parts = {};
  FRAME_ASSEMBLY.parts.forEach((def2, i) => {
    const built = builders[i](materials);
    printer.add(built.part);
    parts[def2.id] = built;
  });
  FRAME_ASSEMBLY.passengers.forEach(({ id, at, yaw }) => {
    const part = createPassenger(materials, id);
    part.position.set(...at);
    part.rotation.y = yaw;
    printer.add(part);
  });

  const dispose = () => {
    plateMaterial.map.dispose();
    plateMaterial.dispose();
    printer.traverse((object) => {
      const own = object.userData.ownMaterial;
      if (own) { own.map?.dispose(); own.dispose(); }
    });
  };
  return { carrier, printer, parts, dispose };
}

/**
 * Sets a part's pose in printer space from the tool point (printer space), the yaw and the
 * swing (turn about the finger axis, the tool's local Z): position = tool − R · grasp.
 */
export function poseFromTool(part, grasp, point, yaw, swing, spin = 0) {
  part.rotation.set(0, yaw + spin, swing, 'YZX');
  part.updateMatrix();
  const offset = new THREE.Vector3(...grasp).applyEuler(part.rotation);
  part.position.copy(point).sub(offset);
}

/** The tool point (printer space) that holds a part at `at` with this yaw and swing. */
export function toolFromPose(grasp, at, yaw, swing) {
  const offset = new THREE.Vector3(...grasp).applyEuler(new THREE.Euler(0, yaw, swing, 'YZX'));
  return new THREE.Vector3(...at).add(offset);
}
