// The library's material set: the kit's (src/station/kit/Materials.js, createKitMaterials) plus the
// finishes library components need (totes, bins, pallet wood, cable colours), with seeded textures.
// Product-specific materials (container plastics, liquids, printed labels) live with their product.
import * as THREE from 'three';
import { createKitMaterials, createLampMaterial as createKitLamp, setLamp as setKitLamp } from '../../kit/Materials.js';
import { beltTexture, wireMeshTexture } from './textures.js';

/**
 * A fresh material set. Create one per line (or per gallery view) and pass it to every
 * component's build(), so all equipment shares materials and textures.
 */
export function createMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  const materials = {
    ...createKitMaterials(),
    // Plastic totes and stock bins (from the reference PrinterMaterials.js / KittingEquipment.js).
    toteBlue: standard({ color: 0x2d62ad, metalness: 0.05, roughness: 0.6 }),
    binYellow: standard({ color: 0xd9a81e, metalness: 0.05, roughness: 0.55 }),
    binRed: standard({ color: 0xb8302a, metalness: 0.05, roughness: 0.55 }),
    binGreen: standard({ color: 0x2f9a4a, metalness: 0.05, roughness: 0.55 }),
    cardboard: standard({ color: 0xb58a5a, metalness: 0, roughness: 0.88 }), // flat carton blanks
    // Pallet wood (reference station-3/ProceduralPallet.js).
    wood: standard({ color: 0x8b6914, metalness: 0.04, roughness: 0.82 }),
    woodDark: standard({ color: 0x6b4f10, metalness: 0.03, roughness: 0.88 }),
    woodEnd: standard({ color: 0xa07818, metalness: 0.04, roughness: 0.78 }),
    rejectRed: standard({ color: 0xb8302a, metalness: 0.25, roughness: 0.5 }), // reject lanes, bins
    // Cable insulation (from the reference PrinterMaterials.js `cable.*`).
    cableBlack: standard({ color: 0x1c1e20, metalness: 0.05, roughness: 0.55 }),
    cableRed: standard({ color: 0xb8302a, metalness: 0.05, roughness: 0.5 }),
    cableBlue: standard({ color: 0x2f6fb8, metalness: 0.05, roughness: 0.5 }),
    cableYellow: standard({ color: 0xd9a81e, metalness: 0.05, roughness: 0.5 }),
    cableWhite: standard({ color: 0xe2e2dc, metalness: 0.05, roughness: 0.55 }),
  };
  // Seeded belt speckle and wire mesh: the same pixels on every load (nothing unseeded in the library).
  materials.belt.map.dispose();
  materials.belt.map = beltTexture();
  materials.fence.map.dispose();
  materials.fence.map = wireMeshTexture();
  for (const [key, material] of Object.entries(materials)) material.name = key;
  return materials;
}

/** Frees the GPU resources of a material set made by createMaterials(). */
export function disposeMaterials(materials) {
  for (const material of Object.values(materials)) {
    material.map?.dispose();
    material.dispose();
  }
}

/** Indicator lamp material with its own emissive state (the kit's). One per lamp; starts off. */
export function createLampMaterial(color) {
  const material = createKitLamp(color);
  material.name = 'lamp';
  setLamp(material, false);
  return material;
}

export function setLamp(material, on, intensity = 1.6) {
  setKitLamp(material, on, intensity);
  material.userData.on = Boolean(on);
}
