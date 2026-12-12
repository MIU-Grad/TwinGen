import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cylinder, disposeTree, group, lathe, latheGeometry } from './Geometry.js';

/** How many of a geometry's faces on its outer wall (radius above `outer`) point away from the Y axis. */
function outerFaces(geometry, outer) {
  const position = geometry.attributes.position;
  const index = geometry.index;
  let outward = 0;
  let inward = 0;
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, index.getX(i + k)));
    const normal = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
    const centre = a.clone().add(b).add(c).divideScalar(3);
    if (normal.lengthSq() < 1e-14 || Math.hypot(centre.x, centre.z) < outer) continue;
    if (normal.dot(new THREE.Vector3(centre.x, 0, centre.z)) > 0) outward += 1;
    else inward += 1;
  }
  return { outward, inward };
}

// A washer 50 mm across with a 20 mm bore, 10 mm thick, as an outline in (radius, y).
const ANTICLOCKWISE = [[0.02, 0], [0.05, 0], [0.05, 0.01], [0.02, 0.01]];

describe('lathe', () => {
  it('turns faces outward whichever way round a closed outline is listed', () => {
    for (const profile of [ANTICLOCKWISE, [...ANTICLOCKWISE].reverse()]) {
      const faces = outerFaces(latheGeometry([...profile, profile[0]], { segments: 16 }), 0.045);
      expect(faces.inward).toBe(0);
      expect(faces.outward).toBeGreaterThan(0);
    }
  });

  it('keeps an open outline listed from bottom to top facing outward', () => {
    const faces = outerFaces(latheGeometry([[0.05, 0], [0.05, 0.1]], { segments: 12 }), 0.045);
    expect(faces).toEqual({ outward: 24, inward: 0 });
  });

  it('costs 2 × (points − 1) × segments triangles and turns to another axis', () => {
    const geometry = latheGeometry([[0, 0], [0.03, 0], [0.03, 0.2], [0, 0.2]], { segments: 20, axis: 'x' });
    expect(geometry.index.count / 3).toBe(2 * 3 * 20);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox.max.x - geometry.boundingBox.min.x).toBeCloseTo(0.2);
    expect(geometry.boundingBox.max.y).toBeCloseTo(0.03);
  });

  it('adds a named mesh at a position', () => {
    const parent = new THREE.Group();
    const mesh = lathe(parent, ANTICLOCKWISE, [0, 1, 0], new THREE.MeshStandardMaterial(), 'Washer');
    expect(mesh.name).toBe('Washer');
    expect(mesh.parent).toBe(parent);
    expect(mesh.position.y).toBe(1);
  });
});

describe('disposeTree', () => {
  /** Counts 'dispose' events on each thing given. */
  function watch(...things) {
    const counts = new Map(things.map((thing) => [thing, 0]));
    things.forEach((thing) => thing.addEventListener('dispose', () => counts.set(thing, counts.get(thing) + 1)));
    return counts;
  }

  it('removes the object and frees each geometry once, but not shared ones or kit materials', () => {
    const station = new THREE.Group();
    const kitMaterial = new THREE.MeshStandardMaterial();
    const unit = group(station, 'Unit');
    const body = cylinder(unit, 0.05, 0.1, [0, 0, 0], kitMaterial, 'Body');
    const reused = new THREE.BoxGeometry(0.01, 0.01, 0.01);
    unit.add(new THREE.Mesh(reused, kitMaterial), new THREE.Mesh(reused, kitMaterial));
    const shared = new THREE.BoxGeometry(0.02, 0.02, 0.02);
    shared.userData.shared = true;
    unit.add(new THREE.Mesh(shared, kitMaterial));
    const counts = watch(body.geometry, reused, shared, kitMaterial);
    disposeTree(unit);
    expect(unit.parent).toBeNull();
    expect([...counts.values()]).toEqual([1, 1, 0, 0]);
  });

  it('frees the materials listed, with their textures, and instanced meshes', () => {
    const texture = new THREE.Texture();
    const own = new THREE.MeshStandardMaterial({ map: texture });
    const unit = new THREE.Group();
    const balls = new THREE.InstancedMesh(new THREE.SphereGeometry(0.005), own, 8);
    unit.add(balls);
    const counts = watch(texture, own, balls, balls.geometry);
    disposeTree(unit, { materials: [own] });
    expect([...counts.values()]).toEqual([1, 1, 1, 1]);
  });
});
