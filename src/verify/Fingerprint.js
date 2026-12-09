import { plainStatus } from './StationChecks.js';

/*
 * Scene fingerprint: everything about a station's scene that code decides, as one hash per moment,
 * so a refactor can be proved to change nothing (the Prep 1 / Prep 2 method, now in the repo).
 *
 * For every object under the station root it records the path, type, visibility, world matrix,
 * geometry (type, vertex and index counts, bounding box, a hash of the positions) and material
 * (type, colour, metalness, roughness, opacity, emissive, the size of each texture). It leaves out
 * the pixels of textures: the noise textures draw from Math.random, so they differ on every load
 * anyway. The status read-out is kept as plain values.
 *
 * Used by scripts/fingerprint.mjs through the test address (window.__station.fingerprint()).
 */

const round = (value) => (Number.isFinite(value) ? Math.round(value * 1e5) / 1e5 : String(value));

/** FNV-1a over a string: small, fast and the same in Node and the browser. */
export function hashText(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function geometryOf(geometry) {
  if (!geometry) return null;
  if (!geometry.boundingBox) geometry.computeBoundingBox?.();
  const position = geometry.attributes?.position;
  let positions = '';
  if (position) {
    const step = Math.max(1, Math.floor(position.count / 64));
    for (let index = 0; index < position.count; index += step) {
      positions += `${round(position.getX(index))},${round(position.getY(index))},${round(position.getZ(index))};`;
    }
  }
  const box = geometry.boundingBox;
  return {
    type: geometry.type,
    vertices: position?.count ?? 0,
    indices: geometry.index?.count ?? 0,
    box: box && !box.isEmpty() ? [...box.min.toArray(), ...box.max.toArray()].map(round) : null,
    positions: hashText(positions),
  };
}

function materialOf(material) {
  if (!material) return null;
  if (Array.isArray(material)) return material.map(materialOf);
  const texture = (map) => (map?.image ? `${map.image.width ?? '?'}x${map.image.height ?? '?'}` : map ? 'texture' : null);
  return {
    type: material.type,
    color: material.color?.getHexString?.() ?? null,
    emissive: material.emissive?.getHexString?.() ?? null,
    emissiveIntensity: round(material.emissiveIntensity ?? 0),
    metalness: round(material.metalness ?? 0),
    roughness: round(material.roughness ?? 0),
    opacity: round(material.opacity ?? 1),
    transparent: Boolean(material.transparent),
    visible: material.visible !== false,
    map: texture(material.map),
  };
}

/** Plain-data description of every object under `root` (station frame). */
export function describeScene(root) {
  root.updateMatrixWorld(true);
  const objects = [];
  const walk = (object, path) => {
    const here = `${path}/${object.name || `(${object.type})`}`;
    objects.push({
      path: here,
      type: object.type,
      visible: object.visible,
      matrix: object.matrixWorld.elements.map(round),
      geometry: object.isMesh || object.isLine || object.isPoints ? geometryOf(object.geometry) : null,
      material: object.material ? materialOf(object.material) : null,
      count: object.isInstancedMesh ? object.count : undefined,
    });
    object.children.forEach((child) => walk(child, here));
  };
  walk(root, '');
  return objects;
}

/** One moment's fingerprint: a hash per object kind plus the overall hash. */
export function sceneFingerprint(root, status) {
  const objects = describeScene(root);
  const structure = hashText(JSON.stringify(objects.map(({ path, type, geometry, count }) => [path, type, geometry, count])));
  const motion = hashText(JSON.stringify(objects.map(({ path, matrix, visible }) => [path, matrix, visible])));
  const materials = hashText(JSON.stringify(objects.map(({ path, material }) => [path, material])));
  const plain = plainStatus(status);
  return {
    objects: objects.length,
    structure,
    motion,
    materials,
    status: plain,
    hash: hashText(`${structure}|${motion}|${materials}|${JSON.stringify(plain)}`),
  };
}
