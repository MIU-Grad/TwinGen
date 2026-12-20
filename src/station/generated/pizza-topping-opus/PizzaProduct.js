// src/station/generated/pizza-topping-opus/PizzaProduct.js
import * as THREE from 'three';
import { addMesh, cylinderGeometry, group, lathe } from '../../kit/Geometry.js';
import { PIZZA_TOPPING } from './PizzaToppingDefinition.js';

/**
 * The product: a round pizza, built here because a station imports only the kit.
 *
 * Pizza (origin: middle of the bottom face of the base, on the belt)
 * ├── PizzaBase (origin at the disc centre, y = 0.005) › Dough · Golden rim
 * ├── Sauce (y = 0.012, made in the sauce step) › Sauce disc (grows) · Sauce spiral (drawn as laid)
 * └── Cheese (y = 0.018, made in the cheese step) › Cheese strips · Cheese shreds (revealed strip by strip)
 */

/** Seeded random numbers so every pizza looks the same and the run is repeatable. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createPizzaBase(materials, serial) {
  const pizza = group(null, 'Pizza');
  pizza.userData.serial = serial;
  const base = group(pizza, 'PizzaBase', [0, 0.005, 0]);
  // Dough disc, slightly domed toward the rim, and a darker golden rim ring.
  lathe(base, [[0, -0.005], [0.136, -0.005], [0.136, 0.004], [0, 0.004]], [0, 0, 0], materials.dough, 'Dough', { segments: 32 });
  lathe(base, [[0.134, -0.005], [0.146, -0.005], [0.15, -0.002], [0.15, 0.002], [0.146, 0.005], [0.138, 0.005], [0.134, 0.004], [0.134, -0.005]],
    [0, 0, 0], materials.crust, 'Golden rim', { segments: 32 });
  return pizza;
}

/** Spiral path r = R · θ / θmax, θ 0…θmax, in the sauce's own frame (y = top of the disc). */
class SpiralCurve extends THREE.Curve {
  constructor(radius, turns, y) {
    super();
    this.radius = radius;
    this.thetaMax = turns * Math.PI * 2;
    this.y = y;
  }

  getPoint(t, target = new THREE.Vector3()) {
    const theta = t * this.thetaMax;
    const r = this.radius * t;
    return target.set(r * Math.cos(theta), this.y, r * Math.sin(theta));
  }
}

/** Sauce layer: a growing red disc plus the glossy spiral ribbon the nozzle lays. */
export function createSauce(materials) {
  const { radius, thickness, turns, y } = PIZZA_TOPPING.pizza.sauce;
  const sauce = group(null, 'Sauce', [0, y, 0]);
  const disc = addMesh(sauce, cylinderGeometry(radius, thickness, { segments: 40 }), materials.sauce, 'Sauce disc', [0, 0, 0], { castShadow: false });
  disc.scale.set(0.001, 1, 0.001);
  const segments = turns * 60;
  const radial = 4;
  const ribbonRadius = 0.005;
  const geometry = new THREE.TubeGeometry(new SpiralCurve(radius - ribbonRadius, turns, 0), segments, ribbonRadius, radial, false);
  geometry.setDrawRange(0, 0);
  const ribbon = addMesh(sauce, geometry, materials.sauceGloss, 'Sauce spiral', [0, thickness / 2, 0], { castShadow: false });
  ribbon.scale.y = 0.45;
  sauce.userData = { disc, ribbon, segments, indicesPerSegment: radial * 6 };
  return sauce;
}

/** Shows the sauce laid up to a fraction `t` (0…1) of the spiral. */
export function setSauceProgress(sauce, t) {
  const { disc, ribbon, segments, indicesPerSegment } = sauce.userData;
  const scale = Math.max(0.001, Math.min(1, t + 0.04 * Math.min(1, t * 10)));
  disc.scale.set(scale, 1, scale);
  ribbon.geometry.setDrawRange(0, Math.round(t * segments) * indicesPerSegment);
}

/** Adds one box-like prism (8 corners) to a flat position array: 12 triangles. */
function pushPrism(positions, [x0, x1], z0a, z0b, z1a, z1b, y0, y1) {
  // Corners: a = -Z side, b = +Z side, at x0 and x1, bottom (y0) and top (y1).
  const c = {
    a0b: [x0, y0, z0a], b0b: [x0, y0, z0b], a1b: [x1, y0, z1a], b1b: [x1, y0, z1b],
    a0t: [x0, y1, z0a], b0t: [x0, y1, z0b], a1t: [x1, y1, z1a], b1t: [x1, y1, z1b],
  };
  const quad = (p, q, r, s) => positions.push(...p, ...q, ...r, ...p, ...r, ...s);
  quad(c.a0t, c.b0t, c.b1t, c.a1t); // top
  quad(c.a0b, c.a1b, c.b1b, c.b0b); // bottom
  quad(c.a0b, c.a0t, c.a1t, c.a1b); // -Z side
  quad(c.b0b, c.b1b, c.b1t, c.b0t); // +Z side
  quad(c.a0b, c.b0b, c.b0t, c.a0t); // x0 end
  quad(c.a1b, c.a1t, c.b1t, c.b1b); // x1 end
}

/** Cheese layer: 26 strips across the belt direction plus ~250 shreds on top; both are revealed from +X. */
export function createCheese(materials, shredGeometry, serial) {
  const { radius, thickness, y, strips, shreds } = PIZZA_TOPPING.pizza.cheese;
  const cheese = group(null, 'Cheese', [0, y, 0]);
  const chord = (x) => Math.sqrt(Math.max(0, radius * radius - x * x));
  const width = (2 * radius) / strips;
  const positions = [];
  const stripEdges = [];
  const areas = [];
  for (let i = 0; i < strips; i += 1) {
    // Strip 0 is the +X (leading) edge, so a draw range from 0 reveals from the front.
    const x1 = radius - i * width;
    const x0 = x1 - width;
    const shrink = (x) => Math.max(chord(x), 0.012);
    pushPrism(positions, [x0, x1], -shrink(x0), shrink(x0), -shrink(x1), shrink(x1), -thickness / 2, thickness / 2);
    stripEdges.push((x0 + x1) / 2);
    areas.push(width * (shrink(x0) + shrink(x1)));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  geometry.setDrawRange(0, 0);
  addMesh(cheese, geometry, materials.cheese, 'Cheese strips', [0, 0, 0], { castShadow: false });

  // Shreds lying on the layer, sorted from +X so that `count` reveals them with the strips.
  const random = seeded(7919 + serial);
  const spots = [];
  while (spots.length < shreds) {
    const x = (random() * 2 - 1) * (radius - 0.006);
    const z = (random() * 2 - 1) * (radius - 0.006);
    if (x * x + z * z < (radius - 0.006) ** 2) spots.push([x, z, random() * Math.PI, random()]);
  }
  spots.sort((a, b) => b[0] - a[0]);
  const instanced = new THREE.InstancedMesh(shredGeometry, materials.cheeseShred, shreds);
  instanced.name = 'Cheese shreds';
  instanced.castShadow = false;
  instanced.receiveShadow = true;
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  spots.forEach(([x, z, angle, lift], index) => {
    quaternion.setFromEuler(new THREE.Euler(0, angle, 0));
    matrix.compose(new THREE.Vector3(x, thickness / 2 + 0.0008 + lift * 0.0012, z), quaternion, scale);
    instanced.setMatrixAt(index, matrix);
  });
  instanced.count = 0;
  instanced.frustumCulled = false;
  cheese.add(instanced);

  const total = areas.reduce((sum, a) => sum + a, 0);
  cheese.userData = { strips: geometry, shreds: instanced, stripEdges, width, areas, total, shredX: spots.map((s) => s[0]) };
  return cheese;
}

/**
 * Reveals the cheese on the part of the pizza that has passed the curtain: every strip whose
 * middle is at local x ≥ `from`. Returns the fraction (0…1) of the layer laid.
 */
export function setCheeseFrom(cheese, from) {
  const { strips, shreds, stripEdges, width, areas, total, shredX } = cheese.userData;
  let count = 0;
  let laid = 0;
  while (count < stripEdges.length && stripEdges[count] >= from) {
    laid += areas[count];
    count += 1;
  }
  strips.setDrawRange(0, count * 36);
  const edge = count > 0 ? stripEdges[count - 1] - width / 2 : Infinity;
  let shown = 0;
  while (shown < shredX.length && shredX[shown] >= edge) shown += 1;
  shreds.count = shown;
  return laid / total;
}
