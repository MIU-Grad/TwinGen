import * as THREE from 'three';
import { createOilStationMaterials } from '../../station-1/OilMaterials.js';
import { canvasTexture } from '../../station-1/OilGeometry.js';

const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);

function foamTexture() {
  return canvasTexture(128, 128, (context, width, height) => {
    context.fillStyle = '#2b2e33';
    context.fillRect(0, 0, width, height);
    for (let index = 0; index < 900; index += 1) {
      const value = 36 + Math.random() * 18;
      context.fillStyle = `rgb(${value},${value},${value + 3})`;
      context.fillRect(Math.random() * width, Math.random() * height, 2, 2);
    }
  });
}

function threadTexture() {
  const texture = canvasTexture(16, 64, (context, width, height) => {
    context.fillStyle = '#d9dde0';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#7d848a';
    for (let y = 0; y < height; y += 8) context.fillRect(0, y, width, 3);
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 20);
  return texture;
}

function perforatedTexture() {
  return canvasTexture(128, 128, (context, width, height) => {
    context.fillStyle = '#b9c0c5';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#41484d';
    for (let y = 8; y < height; y += 16) {
      for (let x = (y / 16) % 2 ? 16 : 8; x < width; x += 16) {
        context.beginPath();
        context.arc(x, y, 3.4, 0, Math.PI * 2);
        context.fill();
      }
    }
  });
}

/**
 * Material library for the printer line: the oil stations' industrial PBR set (stainless,
 * aluminium, belts, fence, safety yellow…) plus the 3D printer's own finishes.
 * One library is shared by every product of a station, so materials are never per unit,
 * except the few that glow per printer (see PrinterModel).
 */
export function createPrinterLineMaterials() {
  const base = createOilStationMaterials();
  return {
    ...base,
    // Machine finishes.
    machineBlue: standard({ color: 0x2c5d8f, metalness: 0.35, roughness: 0.45 }),
    machineGrey: standard({ color: 0xc7ccd0, metalness: 0.3, roughness: 0.5 }),
    machineWhite: standard({ color: 0xe9ecee, metalness: 0.15, roughness: 0.5 }),
    gantryOrange: standard({ color: 0xe0782a, metalness: 0.3, roughness: 0.45 }),
    darkPanel: standard({ color: 0x23282d, metalness: 0.3, roughness: 0.5 }),
    // Work carrier and kit tray.
    carrierPlate: standard({ color: 0x9aa3a9, metalness: 0.75, roughness: 0.35 }),
    carrierTag: standard({ color: 0xf2c21b, metalness: 0.1, roughness: 0.4 }),
    trayBlue: standard({ color: 0x2d62ad, metalness: 0.05, roughness: 0.55 }),
    trayFoam: standard({ color: 0xffffff, map: foamTexture(), metalness: 0, roughness: 0.95 }),
    // Printer parts.
    extrusion: standard({ color: 0x1f2328, metalness: 0.65, roughness: 0.38 }),
    printedOrange: standard({ color: 0xe8661c, metalness: 0.02, roughness: 0.55 }),
    printedBlack: standard({ color: 0x26292d, metalness: 0.02, roughness: 0.6 }),
    rod: standard({ color: 0xdfe4e8, metalness: 1, roughness: 0.12 }),
    motorBody: standard({ color: 0x2f3439, metalness: 0.6, roughness: 0.35 }),
    motorCap: standard({ color: 0x8f989e, metalness: 0.85, roughness: 0.3 }),
    bedSheet: standard({ color: 0xb98b3c, metalness: 0.55, roughness: 0.42 }),
    pcb: standard({ color: 0x1d6b3c, metalness: 0.1, roughness: 0.5 }),
    psu: standard({ color: 0xffffff, map: perforatedTexture(), metalness: 0.7, roughness: 0.4 }),
    displayBezel: standard({ color: 0x18191b, metalness: 0.1, roughness: 0.5 }),
    screenOff: standard({ color: 0x0a0c0e, metalness: 0.2, roughness: 0.2 }),
    brass: standard({ color: 0xc9a43c, metalness: 0.9, roughness: 0.25 }),
    leadScrew: standard({ color: 0xffffff, map: threadTexture(), metalness: 0.9, roughness: 0.3 }),
    spring: standard({ color: 0xe0b21d, metalness: 0.7, roughness: 0.35 }),
    bag: new THREE.MeshPhysicalMaterial({ color: 0xeaf2f5, roughness: 0.3, transparent: true, opacity: 0.35, depthWrite: false }),
    toteBlue: standard({ color: 0x2d62ad, metalness: 0.05, roughness: 0.6 }),
    toteGrey: standard({ color: 0x6c7479, metalness: 0.05, roughness: 0.6 }),
    filament: standard({ color: 0xe8661c, metalness: 0, roughness: 0.42 }),
    cable: {
      black: standard({ color: 0x1c1e20, metalness: 0.05, roughness: 0.55 }),
      red: standard({ color: 0xb8302a, metalness: 0.05, roughness: 0.5 }),
      blue: standard({ color: 0x2f6fb8, metalness: 0.05, roughness: 0.5 }),
      yellow: standard({ color: 0xd9a81e, metalness: 0.05, roughness: 0.5 }),
      white: standard({ color: 0xe2e2dc, metalness: 0.05, roughness: 0.55 }),
    },
    // Packaging.
    foam: standard({ color: 0xf1f1ec, metalness: 0, roughness: 0.95 }),
    // Inspection light and laser.
    lightBar: standard({ color: 0xdff8ff, emissive: 0x9feaff, emissiveIntensity: 0, metalness: 0, roughness: 0.3 }),
    laser: new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    rejectRed: standard({ color: 0xb8302a, metalness: 0.25, roughness: 0.5 }),
  };
}

/** Text label texture (signs, QC stickers, shipping labels). */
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
