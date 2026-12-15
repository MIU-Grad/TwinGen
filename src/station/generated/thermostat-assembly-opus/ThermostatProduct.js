import * as THREE from 'three';
import { addMesh, box, cylinder, group, roundedBox } from '../../kit/Geometry.js';
import { THERMOSTAT } from './ThermostatDefinition.js';

/*
 * The thermostat and its pallet carrier, written for this station from the spec's sizes and looks.
 *
 * PalletCarrier (origin: centre of its underside, on the belt)
 * ├── Carrier plate ×4 (frame round the 0.07 m window) · Wear strip ×2 · Flag slot · Reject flag
 * └── Thermostat (product frame: bottom centre of the housing, on the carrier's top)
 *     └── Housing (wall arcs with two finger notches, floor, 4 board posts, dark serial area)
 * CircuitBoard and Lid are made when the SCARA picks them and attached to Thermostat when placed.
 */

/** Lathe arc (phi measured from +Z towards +X, as three.js LatheGeometry does). */
function wallArc(parent, inner, outer, y0, y1, phiStart, phiLength, material, name) {
  const profile = [[inner, y0], [outer, y0], [outer, y1], [inner, y1], [inner, y0]].map(([r, y]) => new THREE.Vector2(r, y));
  return addMesh(parent, new THREE.LatheGeometry(profile, 10, phiStart, phiLength), material, name);
}

export function createCarrier(materials, serial) {
  const { size, window, wearStripZ } = THERMOSTAT.carrier;
  const [w, h, d] = size;
  const carrier = group(null, 'PalletCarrier');
  carrier.userData.serial = serial;
  const side = (d - window) / 2;
  roundedBox(carrier, [w, h, side], [0, h / 2, -(window / 2 + side / 2)], materials.carrier, 'Carrier plate rear', 0.006, 1);
  roundedBox(carrier, [w, h, side], [0, h / 2, window / 2 + side / 2], materials.carrier, 'Carrier plate front', 0.006, 1);
  const end = (w - window) / 2;
  box(carrier, [end, h, window], [-(window / 2 + end / 2), h / 2, 0], materials.carrier, 'Carrier plate left');
  box(carrier, [end, h, window], [window / 2 + end / 2, h / 2, 0], materials.carrier, 'Carrier plate right');
  [-1, 1].forEach((s) => box(carrier, [w - 0.02, 0.004, 0.03], [0, 0.002, s * wearStripZ], materials.plasticBlack, s < 0 ? 'Wear strip rear' : 'Wear strip front'));
  // Flag slot on the front edge, and the reject flag standing in it (shown only for a reject).
  box(carrier, [0.03, 0.012, 0.008], [0.1, h - 0.004, d / 2 + 0.003], materials.frameDark, 'Flag slot');
  const flag = group(carrier, 'Reject flag', [0.1, h, d / 2 + 0.003]);
  cylinder(flag, 0.0025, 0.07, [0, 0.035, 0], materials.chrome, 'Reject flag pole', { segments: 6 });
  box(flag, [0.04, 0.025, 0.003], [0.021, 0.056, 0], materials.rejectFlag, 'Reject flag cloth');
  flag.visible = false;

  const product = group(carrier, 'Thermostat', [0, h, 0]);
  createHousing(materials, product);
  return { carrier, product, flag };
}

function createHousing(materials, parent) {
  const { radius, height, wall, floor, notch, postHeight, postRadius, postCircle } = THERMOSTAT.product.housing;
  const housing = group(parent, 'Housing', [0, height / 2, 0]);
  const y0 = -height / 2;
  cylinder(housing, radius, floor, [0, y0 + floor / 2, 0], materials.plasticWhite, 'Housing floor', { segments: 24 });
  // Two finger notches on the ±Z sides (front and rear): the wall is two arcs between them.
  const half = Math.asin(notch / 2 / radius);
  wallArc(housing, radius - wall, radius, y0 + floor, height / 2, half, Math.PI - 2 * half, materials.plasticWhite, 'Housing wall right');
  wallArc(housing, radius - wall, radius, y0 + floor, height / 2, Math.PI + half, Math.PI - 2 * half, materials.plasticWhite, 'Housing wall left');
  for (let i = 0; i < 4; i += 1) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    cylinder(housing, postRadius, postHeight, [postCircle * Math.cos(a), y0 + floor + postHeight / 2, postCircle * Math.sin(a)], materials.plasticWhite, `Board post ${i + 1}`, { segments: 8 });
  }
  // Dark serial-mark area on the underside, seen through the carrier window.
  cylinder(housing, 0.03, 0.001, [0, y0 - 0.0005, 0], materials.serialArea, 'Serial mark area', { segments: 20 });
  return housing;
}

/** Green round circuit board; origin at its centre. `name` is 'CircuitBoard' or a tray copy's name. */
export function createBoard(materials, name, { detailed = true } = {}) {
  const { radius, thickness } = THERMOSTAT.product.board;
  const board = group(null, name);
  cylinder(board, radius, thickness, [0, 0, 0], materials.pcb, `${name} board`, { segments: detailed ? 24 : 16 });
  const top = thickness / 2;
  box(board, [0.016, 0.003, 0.016], [0.008, top + 0.0015, -0.006], materials.chip, `${name} chip 1`);
  if (detailed) {
    box(board, [0.01, 0.0025, 0.008], [-0.014, top + 0.00125, 0.012], materials.chip, `${name} chip 2`);
    box(board, [0.007, 0.0025, 0.007], [-0.016, top + 0.00125, -0.014], materials.chip, `${name} chip 3`);
    box(board, [0.02, 0.005, 0.006], [0.012, top + 0.0025, 0.022], materials.plasticWhite, `${name} connector`);
    for (let i = 0; i < 4; i += 1) {
      const a = (i * Math.PI) / 2;
      box(board, [0.006, thickness + 0.001, 0.004], [(radius - 0.003) * Math.cos(a), 0, (radius - 0.003) * Math.sin(a)], materials.gold, `${name} edge mark ${i + 1}`).rotation.y = -a;
    }
  }
  return board;
}

/** White round lid with four screw holes; origin at its centre. The screws start hidden. */
export function createLid(materials, name, { screws = true } = {}) {
  const { radius, thickness } = THERMOSTAT.product.lid;
  const lid = group(null, name);
  cylinder(lid, radius, thickness, [0, 0, 0], materials.plasticWhite, `${name} body`, { segments: 28 });
  const heads = [];
  THERMOSTAT.product.screws.forEach(([x, y, z], i) => {
    // Hole drawn 3 mm across (a change of finish) so it shows.
    cylinder(lid, 0.003, 0.0012, [x, y + 0.0006, z], materials.chip, `${name} screw hole ${i + 1}`, { segments: 8 });
    if (screws) {
      const head = cylinder(lid, 0.0025, 0.0025, [x, y + 0.00125, z], materials.screw, `Lid screw ${i + 1}`, { segments: 8 });
      head.visible = false;
      heads.push(head);
    }
  });
  return { lid, heads };
}
