import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TILE } from './HallTextures.js';

// A procedural factory building: block and metal-clad walls, steel columns, roof trusses and
// purlins, a ribbed roof deck with skylights, high-bay lamps, clerestory windows, a roller door
// with bollards, a personnel door with an exit sign, electrical cabinets, fire extinguishers and
// a painted walkway. Built around the origin (floor at y = 0) for a given width (x), depth (z)
// and height; the floor itself is the app's shared floor, so it isn't part of the hall.
//
// The hall is backdrop only: it casts no shadows (the roof would block the light), takes none
// except on the floor markings, and can't be clicked. Geometry is merged per material, so the whole building is a handful of draw calls.

export const BAY = 6; // column spacing along the walls, in metres

const LOWER_WALL = 2.4; // painted block wall below the metal cladding
const COLUMN = 0.36; // steel column section (square, in metres)
const WALL_INSET = COLUMN / 2 + 0.06; // column centre line from the wall

const dummy = new THREE.Object3D();

const box = (width, height, depth, x, y, z) => new THREE.BoxGeometry(width, height, depth).translate(x, y, z);

// A box from one point to another (truss members, braces).
function beam(from, to, thickness, depth = thickness) {
  const geometry = new THREE.BoxGeometry(thickness, depth, from.distanceTo(to));
  dummy.position.copy(from).lerp(to, 0.5);
  dummy.lookAt(to);
  dummy.updateMatrix();
  return geometry.applyMatrix4(dummy.matrix);
}

// A flat panel with UVs in metres / tile, so its texture shows at true scale.
function panel(width, height, tileWidth, tileHeight, v0 = 0) {
  const geometry = new THREE.PlaneGeometry(width, height);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, (uv.getX(i) * width) / tileWidth, v0 + (uv.getY(i) * height) / tileHeight);
  return geometry;
}

// An I-section column: two flanges and a web.
function column(height, x, z, rotated) {
  const flange = 0.03;
  const parts = [
    box(COLUMN, height, flange, 0, height / 2, (COLUMN - flange) / 2),
    box(COLUMN, height, flange, 0, height / 2, -(COLUMN - flange) / 2),
    box(0.022, height, COLUMN - flange * 2, 0, height / 2, 0),
  ];
  const geometry = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  if (rotated) geometry.rotateY(Math.PI / 2);
  return geometry.translate(x, 0, z);
}

function merged(geometries) {
  if (!geometries.length) return null;
  const geometry = mergeGeometries(geometries);
  geometries.forEach((part) => part.dispose());
  return geometry;
}

// The backdrop uses Lambert shading (no specular, no reflections): it covers most of the screen,
// so its per-pixel cost matters far more than that of the machines in front of it.
export function createHallMaterials(textures) {
  const overlay = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const lambert = (options) => new THREE.MeshLambertMaterial(options);
  return {
    block: lambert({ map: textures.block.map }),
    cladding: lambert({ map: textures.cladding.map, color: 0xf2f4f4 }),
    roof: lambert({ map: textures.cladding.map, color: 0xb9bec2 }),
    steel: lambert({ color: 0x4f6475 }),
    truss: lambert({ color: 0xa4acb2 }),
    dark: lambert({ color: 0x30353a }),
    yellow: lambert({ color: 0xe2ad16 }),
    red: lambert({ color: 0xb81d1a, ...overlay }),
    cabinet: lambert({ color: 0xc4c8cb }),
    door: lambert({ map: textures.slats.map, color: 0xb4bcc2, ...overlay }),
    personnelDoor: lambert({ color: 0x55606a, ...overlay }),
    window: lambert({ map: textures.window.map, emissive: 0xffffff, emissiveMap: textures.window.map, emissiveIntensity: 0.85, ...overlay }),
    skylight: lambert({ color: 0xeef3f8, emissive: 0xe8f0f8, emissiveIntensity: 1, ...overlay }),
    lampBody: lambert({ color: 0x2b2f33 }),
    lampGlow: new THREE.MeshBasicMaterial({ color: 0xfff6e6 }),
    exitSign: lambert({ color: 0x1f9d55, emissive: 0x22c065, emissiveIntensity: 1.2, ...overlay }),
    marking: lambert({ color: 0xe7bb1e, ...overlay }),
  };
}

// width, depth: inside dimensions (multiples of BAY read best); height: to the roof deck.
export function buildFactoryHall({ width, depth, height }, materials) {
  const halfW = width / 2;
  const halfD = depth / 2;
  const trussDepth = THREE.MathUtils.clamp(depth / 20, 1.2, 2.4);
  const parts = Object.fromEntries(Object.keys(materials).map((key) => [key, []]));

  // Puts a panel (facing +z when made) flat against a wall, facing into the hall.
  // along: position along that wall; inset: distance in from the wall.
  const onWall = (geometry, side, along, y, inset = 0) => {
    if (side === 'back') return geometry.translate(along, y, -halfD + inset);
    if (side === 'front') return geometry.rotateY(Math.PI).translate(along, y, halfD - inset);
    if (side === 'left') return geometry.rotateY(Math.PI / 2).translate(-halfW + inset, y, along);
    return geometry.rotateY(-Math.PI / 2).translate(halfW - inset, y, along);
  };
  const walls = [['back', width], ['front', width], ['left', depth], ['right', depth]];

  // ---- Walls --------------------------------------------------------------------------------
  walls.forEach(([side, length]) => {
    parts.block.push(onWall(panel(length, LOWER_WALL, TILE.block.width, TILE.block.height), side, 0, LOWER_WALL / 2));
    const upper = height - LOWER_WALL;
    parts.cladding.push(onWall(panel(length, upper, TILE.cladding, TILE.cladding), side, 0, LOWER_WALL + upper / 2));
    // Dark plinth along the foot of the wall and a steel rail where block meets cladding.
    parts.dark.push(onWall(new THREE.BoxGeometry(length, 0.15, 0.04), side, 0, 0.075, 0.02));
    parts.steel.push(onWall(new THREE.BoxGeometry(length, 0.12, 0.08), side, 0, LOWER_WALL, 0.04));
  });

  // ---- Columns, along every wall at bay spacing ------------------------------------------------
  const baysX = Math.max(1, Math.round(width / BAY));
  const baysZ = Math.max(1, Math.round(depth / BAY));
  const columnXs = Array.from({ length: baysX + 1 }, (_, i) => -halfW + (width * i) / baysX);
  const columnZs = Array.from({ length: baysZ + 1 }, (_, i) => -halfD + (depth * i) / baysZ);
  const guard = (x, z) => parts.yellow.push(box(COLUMN + 0.22, 1.1, COLUMN + 0.22, x, 0.55, z));
  columnXs.forEach((x) => {
    const cx = THREE.MathUtils.clamp(x, -halfW + WALL_INSET, halfW - WALL_INSET);
    [-halfD + WALL_INSET, halfD - WALL_INSET].forEach((z) => {
      parts.steel.push(column(height, cx, z, false));
      guard(cx, z);
    });
  });
  columnZs.slice(1, -1).forEach((z) => {
    [-halfW + WALL_INSET, halfW - WALL_INSET].forEach((x) => {
      parts.steel.push(column(height, x, z, true));
      guard(x, z);
    });
  });

  // ---- Roof: trusses across the depth at every column line, purlins, deck, skylights -----------
  // Member counts are capped so a very large hall stays light to build and draw.
  const panels = THREE.MathUtils.clamp(Math.round(depth / 2.5), 2, 24);
  const panelLength = (depth - WALL_INSET * 2) / panels;
  const top = height - 0.1;
  const bottom = height - trussDepth;
  columnXs.forEach((x) => {
    const cx = THREE.MathUtils.clamp(x, -halfW + WALL_INSET, halfW - WALL_INSET);
    const z0 = -halfD + WALL_INSET;
    const z1 = halfD - WALL_INSET;
    parts.truss.push(box(0.18, 0.2, z1 - z0, cx, top, 0));
    parts.truss.push(box(0.18, 0.2, z1 - z0, cx, bottom, 0));
    for (let i = 0; i <= panels; i += 1) {
      const z = z0 + i * panelLength;
      parts.truss.push(box(0.1, trussDepth - 0.2, 0.1, cx, (top + bottom) / 2, z));
      if (i === panels) continue;
      // Pratt pattern: diagonals lean towards the middle of the span.
      const next = z + panelLength;
      const towardsMiddle = z + panelLength / 2 < 0;
      const from = new THREE.Vector3(cx, towardsMiddle ? top : bottom, z);
      const to = new THREE.Vector3(cx, towardsMiddle ? bottom : top, next);
      parts.truss.push(beam(from, to, 0.08));
    }
  });
  const purlins = THREE.MathUtils.clamp(Math.round(depth / 2), 2, 40);
  for (let i = 0; i <= purlins; i += 1) {
    const z = -halfD + WALL_INSET + ((depth - WALL_INSET * 2) * i) / purlins;
    parts.truss.push(box(width, 0.16, 0.08, 0, height - 0.08, z));
  }
  // Roof deck, seen from below: ribs run across the hall like a real metal deck on purlins.
  const deck = panel(width, depth, TILE.cladding, TILE.cladding).rotateX(Math.PI / 2).translate(0, height, 0);
  parts.roof.push(deck);
  const skylights = Math.max(1, Math.round(depth / 14));
  for (let i = 0; i < skylights; i += 1) {
    const z = -halfD + (depth * (i + 0.5)) / skylights;
    for (let bay = 0; bay < baysX; bay += 1) {
      const x = (columnXs[bay] + columnXs[bay + 1]) / 2;
      const length = width / baysX - 1;
      parts.skylight.push(new THREE.PlaneGeometry(length, 1.6).rotateX(Math.PI / 2).translate(x, height - 0.02, z));
    }
  }

  // ---- High-bay lamps, hanging below the trusses between them -----------------------------------
  const lampY = bottom - 0.6;
  const lampRows = THREE.MathUtils.clamp(Math.round(depth / 7), 2, 12);
  for (let bay = 0; bay < baysX; bay += 1) {
    const x = (columnXs[bay] + columnXs[bay + 1]) / 2;
    for (let row = 0; row < lampRows; row += 1) {
      const z = -halfD + (depth * (row + 0.5)) / lampRows;
      parts.lampBody.push(new THREE.CylinderGeometry(0.12, 0.28, 0.26, 16, 1, true).translate(x, lampY, z));
      parts.lampBody.push(new THREE.CylinderGeometry(0.1, 0.1, 0.12, 8).translate(x, lampY + 0.19, z));
      parts.lampBody.push(box(0.015, bottom - lampY - 0.2, 0.015, x, (bottom + lampY + 0.2) / 2, z));
      parts.lampGlow.push(new THREE.CircleGeometry(0.26, 16).rotateX(Math.PI / 2).translate(x, lampY - 0.12, z));
    }
  }

  // ---- Clerestory windows on the long walls, one per bay ---------------------------------------
  const windowHeight = Math.min(TILE.window.height, Math.max(0.8, height - LOWER_WALL - 2.4));
  const windowY = Math.max(LOWER_WALL + 1.2 + windowHeight / 2, height - trussDepth - 0.4 - windowHeight / 2);
  for (let bay = 0; bay < baysX; bay += 1) {
    const x = (columnXs[bay] + columnXs[bay + 1]) / 2;
    const length = width / baysX - 1.2;
    ['back', 'front'].forEach((side) => {
      parts.window.push(onWall(panel(length, windowHeight, TILE.window.width, TILE.window.height), side, x, windowY, 0.06));
    });
  }

  // ---- Shipping end (+x wall): roller door with frame and bollards, personnel door, exit sign ----
  const doorWidth = Math.min(5, depth - 6);
  const doorHeight = Math.min(5, height - 2.5);
  if (doorWidth > 2.5) {
    parts.door.push(onWall(panel(doorWidth, doorHeight, TILE.slats, TILE.slats), 'right', 0, doorHeight / 2, 0.06));
    parts.dark.push(onWall(new THREE.BoxGeometry(0.22, doorHeight + 0.22, 0.14), 'right', doorWidth / 2 + 0.11, (doorHeight + 0.22) / 2, 0.07));
    parts.dark.push(onWall(new THREE.BoxGeometry(0.22, doorHeight + 0.22, 0.14), 'right', -doorWidth / 2 - 0.11, (doorHeight + 0.22) / 2, 0.07));
    parts.dark.push(onWall(new THREE.BoxGeometry(doorWidth + 0.44, 0.5, 0.4), 'right', 0, doorHeight + 0.25, 0.2));
    [-1, 1].forEach((sign) => {
      const z = sign * (doorWidth / 2 + 0.55);
      parts.yellow.push(new THREE.CylinderGeometry(0.1, 0.1, 1.1, 16).translate(halfW - 0.7, 0.55, z));
      parts.dark.push(new THREE.CylinderGeometry(0.102, 0.102, 0.12, 16).translate(halfW - 0.7, 0.8, z));
    });
    const personnelZ = doorWidth / 2 + 3;
    if (personnelZ + 1 < halfD - 1) {
      parts.personnelDoor.push(onWall(new THREE.PlaneGeometry(1, 2.15), 'right', personnelZ, 1.075, 0.05));
      parts.dark.push(onWall(new THREE.BoxGeometry(1.16, 2.25, 0.06), 'right', personnelZ, 1.125, 0.03));
      parts.exitSign.push(onWall(new THREE.BoxGeometry(0.42, 0.16, 0.05), 'right', personnelZ, 2.55, 0.08));
    }
  }

  // ---- Electrical cabinets near the back-left corner; extinguishers on the back wall -----------
  for (let i = 0; i < 3; i += 1) {
    const x = -halfW + 2.2 + i * 0.84;
    parts.cabinet.push(box(0.8, 2, 0.45, x, 1.1, -halfD + 0.25));
    parts.dark.push(box(0.8, 0.1, 0.45, x, 0.05, -halfD + 0.25));
    parts.dark.push(box(0.012, 1.8, 0.01, x, 1.1, -halfD + 0.48));
  }
  for (let bay = 1; bay < baysX; bay += 2) {
    const x = (columnXs[bay] + columnXs[bay + 1]) / 2;
    parts.red.push(new THREE.CylinderGeometry(0.085, 0.085, 0.5, 16).translate(x, 1.05, -halfD + 0.12));
    parts.red.push(onWall(new THREE.PlaneGeometry(0.3, 0.3), 'back', x, 1.75, 0.01));
  }

  // ---- Walkway: two yellow lines all round, inside the columns ----------------------------------
  [1.4, 2.6].forEach((inset) => {
    const lineWidth = 0.1;
    const w = width - inset * 2;
    const d = depth - inset * 2;
    if (w <= 0 || d <= 0) return;
    const flat = (length, across) => new THREE.PlaneGeometry(length, across).rotateX(-Math.PI / 2);
    parts.marking.push(flat(w, lineWidth).translate(0, 0.003, -halfD + inset));
    parts.marking.push(flat(w, lineWidth).translate(0, 0.003, halfD - inset));
    parts.marking.push(flat(lineWidth, d).translate(-halfW + inset, 0.003, 0));
    parts.marking.push(flat(lineWidth, d).translate(halfW - inset, 0.003, 0));
  });

  const group = new THREE.Group();
  group.name = 'FactoryHall';
  Object.entries(parts).forEach(([key, geometries]) => {
    const geometry = merged(geometries);
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, materials[key]);
    mesh.name = `FactoryHall:${key}`;
    mesh.castShadow = false;
    mesh.receiveShadow = key === 'marking';
    mesh.raycast = () => {};
    mesh.userData.helper = true;
    // Drawn after the scene's own content, so wall and roof pixels hidden behind machines are
    // skipped by the depth test instead of being shaded and then painted over.
    mesh.renderOrder = 1;
    group.add(mesh);
  });
  group.userData.helper = true;
  return group;
}

export function disposeFactoryHall(group) {
  group?.traverse((object) => object.geometry?.dispose());
  group?.removeFromParent();
}
