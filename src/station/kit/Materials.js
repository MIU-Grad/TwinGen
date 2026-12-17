import * as THREE from 'three';
import { canvasTexture } from './Geometry.js';

function beltTexture() {
  const texture = canvasTexture(256, 64, (context, width, height) => {
    context.fillStyle = '#25292c';
    context.fillRect(0, 0, width, height);
    for (let index = 0; index < 1100; index += 1) {
      const value = 32 + Math.random() * 16;
      context.fillStyle = `rgb(${value},${value + 2},${value + 4})`;
      context.fillRect(Math.random() * width, Math.random() * height, 2, 1);
    }
    // Belt splice / cleat lines make the belt motion readable.
    context.fillStyle = '#3a4045';
    for (let x = 0; x < width; x += 64) context.fillRect(x, 0, 3, height);
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/**
 * A belt in a colour of its own (CSS colour or number): light cloth that the colour tints, with the
 * same cleat lines. The normal belt's texture is nearly black, so tinting that one shows nothing.
 * The speckle is the same every time: it draws no random numbers, which a line's run depends on.
 */
export function createBeltMaterial(color) {
  const texture = canvasTexture(256, 64, (context, width, height) => {
    context.fillStyle = '#ececec';
    context.fillRect(0, 0, width, height);
    for (let index = 0; index < 1100; index += 1) {
      const value = 205 + ((index * 37) % 40);
      context.fillStyle = `rgb(${value},${value},${value})`;
      context.fillRect((index * 97) % width, (index * 61 + Math.floor(index / 64) * 7) % height, 2, 1);
    }
    context.fillStyle = '#a8a8a8';
    for (let x = 0; x < width; x += 64) context.fillRect(x, 0, 3, height);
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return new THREE.MeshStandardMaterial({ color, map: texture, metalness: 0.02, roughness: 0.82 });
}

function wireMeshTexture() {
  const texture = canvasTexture(128, 128, (context, width, height) => {
    context.clearRect(0, 0, width, height);
    context.fillStyle = '#c9ced1';
    for (let offset = 0; offset < width; offset += 16) {
      context.fillRect(offset, 0, 3, height);
      context.fillRect(0, offset, width, 3);
    }
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/**
 * Industrial PBR material library shared by every station: metals, frames, machine paint,
 * safety colours, floor, belts, guards and fencing, controls. A station extends it with its own
 * product finishes (`{ ...createKitMaterials(), myFinish: … }`). Create it once per station and
 * share it: materials are never per object, except ones a station changes per object (clone those).
 */
export function createKitMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    // Metals and frames.
    stainless: standard({ color: 0xd2d7db, metalness: 0.9, roughness: 0.24 }),
    brushed: standard({ color: 0xaeb6bc, metalness: 0.86, roughness: 0.38 }),
    chrome: standard({ color: 0xe9edf0, metalness: 1, roughness: 0.08 }),
    aluminium: standard({ color: 0xbcc3c8, metalness: 0.78, roughness: 0.34 }),
    frame: standard({ color: 0x55616a, metalness: 0.4, roughness: 0.5 }),
    frameDark: standard({ color: 0x2b3136, metalness: 0.45, roughness: 0.48 }),
    motor: standard({ color: 0x4f6475, metalness: 0.45, roughness: 0.42 }),
    // Machine paint.
    machineBlue: standard({ color: 0x2c5d8f, metalness: 0.35, roughness: 0.45 }),
    machineGrey: standard({ color: 0xc7ccd0, metalness: 0.3, roughness: 0.5 }),
    machineWhite: standard({ color: 0xe9ecee, metalness: 0.15, roughness: 0.5 }),
    gantryOrange: standard({ color: 0xe0782a, metalness: 0.3, roughness: 0.45 }),
    darkPanel: standard({ color: 0x23282d, metalness: 0.3, roughness: 0.5 }),
    safetyYellow: standard({ color: 0xe0a621, metalness: 0.15, roughness: 0.5 }),
    // The slab top sits millimetres above the scene floor and the markings just above the slab,
    // closer than the depth buffer resolves at viewing distance. Polygon offset makes them win
    // the depth test instead of flickering as the camera moves.
    floorLine: standard({ color: 0xd9a21e, metalness: 0, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    floor: standard({ color: 0x59625f, metalness: 0.05, roughness: 0.86, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    // Plastics, rubber, belts, hoses.
    rubber: standard({ color: 0x1b1d1f, metalness: 0.02, roughness: 0.86 }),
    plasticBlack: standard({ color: 0x202326, metalness: 0.1, roughness: 0.45 }),
    guide: standard({ color: 0xe6e3d8, metalness: 0, roughness: 0.55 }),
    belt: standard({ color: 0xffffff, map: beltTexture(), metalness: 0.02, roughness: 0.82 }),
    beltReturn: standard({ color: 0x1f2326, metalness: 0.02, roughness: 0.85 }),
    hose: standard({ color: 0x23272a, metalness: 0.1, roughness: 0.6 }),
    airLine: standard({ color: 0x2a78c4, metalness: 0.05, roughness: 0.45 }),
    // Glazing and optics.
    guard: new THREE.MeshPhysicalMaterial({
      color: 0xd9eef5,
      metalness: 0,
      roughness: 0.06,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    sightGlass: new THREE.MeshPhysicalMaterial({
      color: 0xeaf6fa,
      metalness: 0,
      roughness: 0.05,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    }),
    lens: standard({ color: 0x0d1418, metalness: 0.2, roughness: 0.1 }),
    fence: standard({
      color: 0xffffff,
      map: wireMeshTexture(),
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      metalness: 0.6,
      roughness: 0.4,
    }),
    // Operator controls.
    emergency: standard({ color: 0xc8231d, metalness: 0.1, roughness: 0.35 }),
    buttonGreen: standard({ color: 0x2f9a4a, metalness: 0.1, roughness: 0.35 }),
  };
}

/** Indicator lamp material with its own emissive state (one per lamp; switch it with `setLamp`). */
export function createLampMaterial(color) {
  const material = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0,
    metalness: 0.05,
    roughness: 0.3,
    transparent: true,
    opacity: 0.92,
  });
  material.userData.baseColor = new THREE.Color(color);
  return material;
}

export function setLamp(material, on, intensity = 1.6) {
  material.emissiveIntensity = on ? intensity : 0;
  material.color.copy(material.userData.baseColor).multiplyScalar(on ? 1 : 0.35);
}

/** Text label texture (signs, QC stickers, shipping labels). `lines`: [{ text, size, y (0–1), bold }]. */
export function textLabel({ width = 512, height = 256, background = '#ffffff', color = '#111', lines = [], border = null }) {
  return canvasTexture(width, height, (context) => {
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
    if (border) {
      context.strokeStyle = border;
      context.lineWidth = 10;
      context.strokeRect(5, 5, width - 10, height - 10);
    }
    context.fillStyle = color;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    lines.forEach(({ text, size = 48, y, bold = true }) => {
      // Shrink to fit the width (with a margin) rather than clip.
      let fontSize = size;
      context.font = `${bold ? 'bold ' : ''}${fontSize}px Arial, sans-serif`;
      const fit = (width * 0.92) / Math.max(context.measureText(text).width, 1);
      if (fit < 1) {
        fontSize = Math.floor(size * fit);
        context.font = `${bold ? 'bold ' : ''}${fontSize}px Arial, sans-serif`;
      }
      context.fillText(text, width / 2, y * height);
    });
  });
}
