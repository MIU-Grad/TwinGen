// src/station/generated/st2-pilot-sonnet-2/PrinterProduct.js
import * as THREE from 'three';
import { addMesh, box, canvasTexture, cylinder, cylinderBetween, group, roundedBoxGeometry } from '../../kit/Geometry.js';
import { textLabel } from '../../kit/Materials.js';
import { FRAME_ASSEMBLY as D } from './FrameAssemblyDefinition.js';

/** The product: a desktop 3D printer, its carrier and its kit tray. Written for this station. */
export function createPrinterMaterials(kit) {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...kit,
    anodised: standard({ color: 0x1b1c1f, metalness: 0.55, roughness: 0.42 }),
    darkGrey: standard({ color: 0x3a3d42, metalness: 0.3, roughness: 0.55 }),
    lightGrey: standard({ color: 0x9aa0a6, metalness: 0.35, roughness: 0.45 }),
    plasticBlack: kit.plasticBlack,
    brass: standard({ color: 0xc9a13a, metalness: 0.8, roughness: 0.3 }),
    springYellow: standard({ color: 0xe8c21a, metalness: 0.4, roughness: 0.4 }),
    cream: standard({ color: 0xe8dcc0, metalness: 0.0, roughness: 0.6 }),
    pei: standard({ color: 0xd9a93a, metalness: 0.35, roughness: 0.35 }),
    screwSteel: standard({ color: 0x6d7378, metalness: 0.85, roughness: 0.3 }),
    carrierGrey: standard({ color: 0x80868c, metalness: 0.2, roughness: 0.55 }),
    tray: standard({ color: 0x2f6fb0, metalness: 0.05, roughness: 0.6 }),
    perforated: standard({ color: 0xbfc4c9, metalness: 0.7, roughness: 0.4 }),
    bag: new THREE.MeshStandardMaterial({ color: 0xdde8ee, metalness: 0, roughness: 0.2, transparent: true, opacity: 0.35 }),
    cable: standard({ color: 0xc23b2a, metalness: 0, roughness: 0.6 }),
    belt: kit.belt,
    beltBlack: standard({ color: 0x101012, metalness: 0.1, roughness: 0.8 }),
    screen: standard({ color: 0x1d3a66, metalness: 0.1, roughness: 0.3, emissive: 0x0a1a33 }),
    label: standard({ color: 0xf2f2e8, metalness: 0, roughness: 0.6 }),
  };
}

const rad = THREE.MathUtils.degToRad;
// One bevel segment: a printer has ~100 boxes and the budget counts every triangle.
const rb = (p, size, pos, mat, name, r = 0.002) => addMesh(p, roundedBoxGeometry(size, r, 1), mat, name, pos);
const cyl = (p, r, h, pos, mat, name, axis = 'y', segments = 14) => cylinder(p, r, h, pos, mat, name, { axis, segments });

function baseFrame(m) {
  const g = group(null, 'BaseFrame');
  [-1, 1].forEach((s) => {
    rb(g, [0.04, 0.04, 0.4], [s * 0.16, 0, 0], m.anodised, 'Base side rail 4040', 0.002);
    [-1, 1].forEach((e) => {
      rb(g, [0.03, 0.012, 0.03], [s * 0.16, -0.026, e * 0.17], m.rubber, 'Rubber foot', 0.002);
      box(g, [0.04, 0.03, 0.006], [s * 0.16, -0.01, e * 0.203], m.darkGrey, 'Corner gusset');
    });
  });
  [-1, 1].forEach((e) => rb(g, [0.28, 0.02, 0.04], [0, 0.01 - 0.0, e * 0.18], m.anodised, 'Cross member 2040', 0.002));
  rb(g, [0.04, 0.04, 0.36], [0, 0, 0], m.anodised, 'Centre rail 4040', 0.002);
  cyl(g, 0.012, 0.03, [0, 0.0, 0.215], m.lightGrey, 'Y idler', 'y', 16);
  box(g, [0.01, 0.01, 0.04], [0.0, 0.0, -0.215], m.darkGrey, 'Belt tie-off');
  rb(g, [0.05, 0.03, 0.04], [0.25, 0.0, 0.2], m.darkGrey, 'LCD bracket', 0.003);
  box(g, [0.1, 0.006, 0.006], [0.2, 0.0, 0.2], m.darkGrey, 'LCD bracket arm');
  [-1, 1].forEach((s) => box(g, [0.008, 0.008, 0.012], [s * 0.1, 0.022, 0.17], m.plasticBlack, 'Cable clip'));
  const belt = group(g, 'Y belt');
  box(belt, [0.006, 0.002, 0.42], [-0.045, 0.019 - 0.0, 0.0], m.beltBlack, 'Y belt run');
  belt.visible = false;
  g.position.set(...D.baseFrameAt);
  return g;
}

function motorZ(m) {
  const g = group(null, 'Motor_Z');
  rb(g, [0.066, 0.004, 0.05], [-0.012, -0.023, 0], m.lightGrey, 'Motor bracket plate', 0.002);
  rb(g, [0.042, 0.036, 0.042], [0, -0.003, 0], m.darkGrey, 'Stepper body', 0.002);
  rb(g, [0.042, 0.005, 0.042], [0, 0.0185, 0], m.lightGrey, 'Stepper top cap', 0.001);
  rb(g, [0.042, 0.005, 0.042], [0, -0.0225 + 0.003, 0], m.lightGrey, 'Stepper bottom cap', 0.001);
  cyl(g, 0.0055, 0.019, [0, 0.0335, 0], m.aluminium, 'Shaft coupler', 'y', 14);
  [0, 1].forEach((i) => cyl(g, 0.0012, 0.006, [0.0055, 0.034 + i * 0.006 - 0.003, 0], m.chrome, 'Coupler set screw', 'x', 6));
  box(g, [0.014, 0.01, 0.012], [0.012, 0.0, -0.027 + 0.0], m.cream, 'Motor socket');
  return g;
}

function motorY(m) {
  const g = group(null, 'Motor_Y');
  rb(g, [0.087, 0.004, 0.042], [0.0055, -0.023, 0], m.lightGrey, 'Motor bracket plate', 0.002);
  rb(g, [0.042, 0.036, 0.042], [0, -0.003, 0], m.darkGrey, 'Stepper body', 0.002);
  rb(g, [0.042, 0.005, 0.042], [0, 0.0165, 0], m.lightGrey, 'Stepper top cap', 0.001);
  cyl(g, 0.01, 0.006, [0, 0.0215, 0], m.aluminium, 'GT2 pulley', 'y', 18);
  box(g, [0.014, 0.01, 0.01], [0.0, -0.0, 0.0], m.cream, 'Motor socket');
  return g;
}

function bed(m) {
  const g = group(null, 'Bed');
  rb(g, [0.235, 0.004, 0.235], [0, -0.01, 0], m.aluminium, 'Y carriage plate', 0.003);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    cyl(g, 0.022, 0.01, [sx * 0.04, -0.041, sz * 0.09], m.plasticBlack, 'V-wheel', 'x', 18);
    box(g, [0.01, 0.03, 0.01], [sx * 0.04, -0.026, sz * 0.09], m.darkGrey, 'Wheel mount');
    cyl(g, 0.0045, 0.012, [sx * 0.1, -0.002, sz * 0.1], m.springYellow, 'Levelling spring', 'y', 10);
    cyl(g, 0.008, 0.007, [sx * 0.1, -0.0135, sz * 0.1], m.plasticBlack, 'Levelling knob', 'y', 12);
  }));
  rb(g, [0.235, 0.0135, 0.235], [0, 0.0107, 0], m.aluminium, 'Heated bed', 0.002);
  rb(g, [0.23, 0.002, 0.23], [0, 0.0185, 0], m.pei, 'Build sheet', 0.0005);
  rb(g, [0.06, 0.014, 0.0125], [0, -0.005, 0.12375], m.darkGrey, 'Belt clamp', 0.001);
  cylinderBetween(g, [0.0, 0.01, -0.1175], [0.0, 0.0, -0.14], 0.0025, m.hose, 'Heater cable', 8);
  return g;
}

function upright(m, id, name, label) {
  const g = group(null, id);
  rb(g, [0.02, 0.4, 0.04], [0, 0, 0], m.anodised, `${name} extrusion 2040`, 0.001);
  rb(g, [0.04, 0.004, 0.08], [0, -0.202, 0], m.darkGrey, 'Foot plate', 0.001);
  [-1, 1].forEach((s) => box(g, [0.006, 0.03, 0.04], [s * 0.014, -0.185, 0], m.darkGrey, 'Foot gusset'));
  if (label) box(g, [0.001, 0.04, 0.025], [0.0105, 0.0, 0.0], m.label, 'QC label');
  else [0.08, 0.14].forEach((y) => box(g, [0.006, 0.008, 0.01], [0.0, y, 0.0225], m.plasticBlack, 'Cable clip'));
  return g;
}

function xGantry(m) {
  const g = group(null, 'XGantry');
  rb(g, [0.4, 0.04, 0.02], [0, 0, 0], m.anodised, 'X rail 2020', 0.001);
  box(g, [0.38, 0.002, 0.004], [0, 0.021, 0], m.beltBlack, 'X belt');
  [-1, 1].forEach((s) => {
    const x = s * 0.16;
    rb(g, [0.06, 0.08, 0.004], [x, 0, 0.012], m.aluminium, 'X end plate', 0.001);
    rb(g, [0.06, 0.06, 0.004], [x, 0, -0.068], m.aluminium, 'X back plate', 0.001);
    [-1, 1].forEach((a) => [-1, 1].forEach((b) => cyl(g, 0.01, 0.012, [x + a * 0.02, b * 0.02, -0.036], m.plasticBlack, 'X V-wheel', 'z', 14)));
    [-1, 1].forEach((a) => [-1, 1].forEach((b) => cylinderBetween(g, [x + a * 0.027, b * 0.034, 0.012], [x + a * 0.027, b * 0.034, -0.068], 0.003, m.chrome, 'Wheel bolt', 6)));
  });
  rb(g, [0.042, 0.042, 0.0365], [-0.2, 0, 0.0323], m.darkGrey, 'X motor', 0.002);
  rb(g, [0.05, 0.06, 0.008], [0.02, 0, 0.014], m.aluminium, 'X carriage', 0.002);
  box(g, [0.05, 0.004, 0.034], [0.02, -0.03, 0.03], m.aluminium, 'Hotend shelf');
  rb(g, [0.04, 0.012, 0.036], [-0.15, -0.026, 0.018], m.aluminium, 'Lead-screw nut arm', 0.002);
  cyl(g, 0.008, 0.012, [-0.135, -0.03, 0.029], m.brass, 'Lead-screw nut', 'y', 12);
  return g;
}

function leadScrew(m) {
  const g = group(null, 'LeadScrew');
  cyl(g, 0.004, 0.33, [0, 0, 0], m.stainless, 'T8 lead screw', 'y', 8);
  for (let i = 0; i < 6; i += 1) cyl(g, 0.0045, 0.003, [0, -0.15 + i * 0.06, 0], m.chrome, 'Thread ring', 'y', 8);
  return g;
}

function topBar(m) {
  const g = group(null, 'TopBar');
  rb(g, [0.36, 0.02, 0.02], [0, 0, 0], m.anodised, 'Top bar 2020', 0.001);
  rb(g, [0.02, 0.02, 0.08], [0.0, 0, 0.05], m.anodised, 'Spool arm', 0.001);
  rb(g, [0.02, 0.072, 0.02], [0.0, 0.046, 0.08], m.plasticBlack, 'Spool holder post', 0.001);
  cyl(g, 0.007, 0.01, [0.0, 0.065, 0.08], m.plasticBlack, 'Spool spindle', 'z', 12);
  return g;
}

function electronicsBox(m) {
  const g = group(null, 'ElectronicsBox');
  rb(g, [0.08, 0.04, 0.16], [0, 0, 0], m.plasticBlack, 'Enclosure', 0.003);
  [-1, 1].forEach((s) => box(g, [0.036, 0.003, 0.02], [-0.058, 0.0215, s * 0.06], m.plasticBlack, 'Mounting tab'));
  cyl(g, 0.016, 0.002, [0.041, 0, 0], m.darkGrey, 'Fan grille', 'x', 16);
  for (let i = 0; i < 5; i += 1) box(g, [0.003, 0.002, 0.02], [0.0, 0.0201, -0.05 + i * 0.025], m.darkGrey, 'Vent slot');
  for (let i = 0; i < 5; i += 1) box(g, [0.012, 0.0069, 0.012], [-0.01, 0.0231, -0.06 + i * 0.03], m.darkGrey, 'Board socket');
  return g;
}

function psu(m) {
  const g = group(null, 'PSU');
  rb(g, [0.1, 0.04, 0.2], [0, 0, 0], m.perforated, 'PSU housing', 0.002);
  [-1, 1].forEach((s) => box(g, [0.036, 0.003, 0.02], [0.068, 0.0215, s * 0.07], m.perforated, 'Mounting tab'));
  rb(g, [0.05, 0.0269, 0.006], [0.0, 0.0069, 0.103], m.plasticBlack, 'Terminal cover', 0.001);
  box(g, [0.02, 0.012, 0.004], [-0.03, 0.0, -0.102], m.darkGrey, 'Mains inlet');
  box(g, [0.02, 0.01, 0.004], [0.03, 0.0, -0.102], m.cream, 'DC output');
  cylinderBetween(g, [-0.03, 0.0, -0.104], [-0.07, 0.0, -0.13], 0.004, m.hose, 'Power cable', 8);
  return g;
}

function printHead(m) {
  const g = group(null, 'PrintHead');
  rb(g, [0.04, 0.05, 0.008], [-0.01, 0.01, -0.0135], m.aluminium, 'Mount block', 0.001);
  for (let i = 0; i < 5; i += 1) box(g, [0.02, 0.002, 0.02], [-0.01, 0.01 - 0.0 + i * 0.004 - 0.008, 0.0], m.aluminium, 'Heatsink fin');
  cyl(g, 0.003, 0.012, [-0.01, -0.01, 0.0], m.stainless, 'Heat break', 'y', 8);
  rb(g, [0.02, 0.01, 0.016], [-0.01, -0.02, 0.0], m.brass, 'Heater block', 0.001);
  cylinder(g, 0.003, 0.012, [-0.01, -0.0335, 0.0], m.brass, 'Nozzle', { radiusBottom: 0.0006, segments: 8 });
  rb(g, [0.04, 0.04, 0.012], [0.0025, 0.012, 0.0145], m.plasticBlack, 'Fan', 0.002);
  rb(g, [0.03, 0.03, 0.01], [-0.02, 0.006, 0.0145], m.plasticBlack, 'Fan shroud', 0.002);
  cyl(g, 0.004, 0.02, [-0.025, -0.036, -0.0], m.darkGrey, 'Bed probe', 'y', 8);
  cylinderBetween(g, [0.015, 0.02, -0.014], [0.02, 0.035, -0.017], 0.002, m.hose, 'Hotend cable', 6);
  return g;
}

function display(m) {
  const g = group(null, 'Display');
  rb(g, [0.122, 0.055, 0.025], [0, 0, 0.0], m.plasticBlack, 'LCD housing', 0.003);
  box(g, [0.08, 0.03, 0.001], [0.0, 0.004, 0.0132], m.screen, 'LCD screen');
  cyl(g, 0.009, 0.014, [0.045, -0.013, 0.0185 - 0.0], m.darkGrey, 'Encoder knob', 'z', 14);
  [-1, 1].forEach((s) => box(g, [0.014, 0.01, 0.004], [s * 0.056, 0.026, -0.009], m.plasticBlack, 'Mounting tab'));
  return g;
}

function harness(m) {
  const g = group(null, 'Harness');
  rb(g, [0.06, 0.03, 0.055], [0, 0.012, 0], m.bag, 'Clear bag', 0.003);
  [0, 1, 2, 3].forEach((i) => cyl(g, 0.012, 0.004, [-0.02 + (i % 2) * 0.04, 0.003 + Math.floor(i / 2) * 0.007, -0.012 + Math.floor(i / 2) * 0.024], i % 2 ? m.cable : m.hose, 'Cable coil', 'y', 12));
  return g;
}

const BUILDERS = { Motor_Z: motorZ, Motor_Y: motorY, Bed: bed, XGantry: xGantry, LeadScrew: leadScrew, TopBar: topBar };

/** The kit tray with its foam insert (a texture drawn with a cut-out and the part number under every part). */
function createKitTray(m) {
  const { size, floor } = D.product.tray;
  const root = group(null, 'KitTray');
  const foamHeight = 0.003;
  rb(root, [size[0], floor - foamHeight, size[2]], [0, (floor - foamHeight) / 2, 0], m.tray, 'Tray floor', 0.002);
  const wallHeight = size[1];
  [-1, 1].forEach((s) => {
    rb(root, [size[0], wallHeight, 0.006], [0, wallHeight / 2, s * (size[2] / 2 - 0.003)], m.tray, 'Tray wall', 0.002);
    rb(root, [0.006, wallHeight, size[2] - 0.012], [s * (size[0] / 2 - 0.003), wallHeight / 2, 0], m.tray, 'Tray wall', 0.002);
  });
  const inner = size[0] - 0.012;
  const cutouts = [
    ...D.parts.map((p) => ({ ...p.start, ...cutoutSize(p), pn: p.pn })),
    ...D.riders.map((p) => ({ at: p.at, yaw: p.yaw, w: ridersSize[p.id][0], d: ridersSize[p.id][1], pn: p.pn })),
  ];
  const texture = canvasTexture(1024, 1024, (c, w, h) => {
    c.fillStyle = '#6b6f76';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#34373c';
    c.strokeStyle = '#202225';
    c.lineWidth = 3;
    c.font = 'bold 26px sans-serif';
    c.textAlign = 'center';
    cutouts.forEach((o) => {
      const cx = ((o.at[0] - D.product.tray.at[0]) / inner + 0.5) * w;
      const cz = ((o.at[2] / inner) + 0.5) * h;
      const quarter = Math.abs(o.yaw) === 90;
      const ww = (quarter ? o.d : o.w) / inner * w;
      const dd = (quarter ? o.w : o.d) / inner * h;
      c.fillRect(cx - ww / 2, cz - dd / 2, ww, dd);
      c.strokeRect(cx - ww / 2, cz - dd / 2, ww, dd);
      c.fillStyle = '#d8dade';
      c.fillText(o.pn, cx, cz + dd / 2 + 24);
      c.fillStyle = '#34373c';
    });
  });
  const foamMaterial = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95, metalness: 0 });
  const plain = new THREE.MeshStandardMaterial({ color: 0x6b6f76, roughness: 0.95 });
  const foam = new THREE.Mesh(new THREE.BoxGeometry(inner, foamHeight, inner), [plain, plain, foamMaterial, plain, plain, plain]);
  foam.name = 'Foam insert';
  foam.position.y = floor - foamHeight / 2;
  foam.castShadow = true;
  foam.receiveShadow = true;
  root.add(foam);
  root.userData.own = [foamMaterial, plain, texture];
  return root;
}

const ridersSize = { ElectronicsBox: [0.118, 0.162], PSU: [0.136, 0.206], PrintHead: [0.059, 0.038], Display: [0.122, 0.03], Harness: [0.06, 0.055] };
function cutoutSize(part) {
  const lying = part.start.swing === 90;
  const [sx, sy, sz] = part.size;
  if (lying) return { w: sz, d: sy };
  return { w: sx, d: sz };
}

function screwHead(m, size) {
  const [r, h] = D.headSize[size];
  const holder = group(null, 'holder');
  const mesh = cylinder(holder, r, h, [0, h / 2, 0], m.screwSteel, 'Screw head', { segments: 8 });
  holder.remove(mesh);
  return mesh;
}

/** The printer at the start (base frame on the carrier, everything else in the kit tray). */
export function createPrinter(m) {
  const printer = group(null, 'Printer');
  printer.add(baseFrame(m));
  const tray = createKitTray(m);
  tray.position.set(...D.product.tray.at);
  printer.add(tray);
  const parts = {};
  const put = (id, part, at, yaw = 0, swing = 0) => {
    part.position.set(...at);
    part.rotation.set(0, rad(yaw), rad(swing), 'YZX');
    printer.add(part);
    parts[id] = part;
  };
  D.parts.forEach((p) => {
    const part = p.id === 'Upright_L' ? upright(m, 'Upright_L', 'Left upright', false) : p.id === 'Upright_R' ? upright(m, 'Upright_R', 'Right upright', true) : BUILDERS[p.id](m);
    put(p.id, part, p.start.at, p.start.yaw, p.start.swing);
    p.screws.forEach((s, index) => {
      const head = screwHead(m, s.size);
      head.name = `Screw ${p.id} ${index + 1}`;
      head.position.set(...s.at);
      head.position.y += D.headSize[s.size][1] / 2;
      head.visible = false;
      part.add(head);
    });
  });
  const riders = { ElectronicsBox: electronicsBox, PSU: psu, PrintHead: printHead, Display: display, Harness: harness };
  D.riders.forEach((r) => put(r.id, riders[r.id](m), r.at, r.yaw));
  // Small parts need no shadows of their own: software rendering pays for every caster.
  printer.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return { root: printer, parts, tray, belt: printer.getObjectByName('Y belt') };
}

/** The work carrier (pallet). Origin at the centre of the plate; the plate's top is 0.015 above it. */
export function createCarrier(m, serial) {
  const root = group(null, 'WorkCarrier');
  const [length, thickness, width] = D.carrier.size;
  rb(root, [length, thickness - 0.006, width], [0, 0.003, 0], m.carrierGrey, 'Carrier plate', 0.008);
  [-1, 1].forEach((s) => rb(root, [length - 0.1, 0.006, 0.05], [0, -thickness / 2 + 0.003, s * D.carrier.stripZ], m.plasticBlack, 'Wear strip', 0.002));
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => cyl(root, 0.012, 0.004, [sx * 0.55, thickness / 2, sz * 0.27], m.chrome, 'Locating bushing', 'y', 16)));
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    const x = D.carrier.buildX + sx * 0.16 + sx * 0.026;
    const z = sz * 0.17 + sz * 0.026;
    rb(root, [0.012, 0.012, 0.012], [x, thickness / 2 + 0.006, z], m.plasticBlack, 'Frame locator', 0.002);
  }));
  rb(root, [0.05, 0.002, 0.03], [0.4, thickness / 2 + 0.001, 0.28], m.lightGrey, 'RFID tag', 0.001);
  const plate = textLabel({ width: 256, height: 96, lines: [{ text: serial, size: 44, y: 0.5 }], border: '#222' });
  const plateMaterial = new THREE.MeshStandardMaterial({ map: plate, roughness: 0.5 });
  const plain = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.5 });
  const serialPlate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.003), [plain, plain, plain, plain, plateMaterial, plain]);
  serialPlate.name = 'Serial plate';
  serialPlate.position.set(-0.3, 0.0, width / 2 + 0.0015);
  root.add(serialPlate);
  root.userData.own = [plateMaterial, plain, plate];
  return root;
}
