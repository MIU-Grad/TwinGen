import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createInstancedStock, DROP, stockGeometry } from '../../../src/station/library/core/instancedStock.js';

// Stock (spare items in a rack) is drawn with less detail than the unit being worked on, in the same
// size and place, so a rack of 100+ items stays within TwinGen's station triangle budget.
const triangles = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
const boxOf = (g) => { g.computeBoundingBox(); return g.boundingBox; };
const near = (a, b) => expect(a.min.distanceTo(b.min) + a.max.distanceTo(b.max)).toBeLessThan(4e-3);

describe('stock detail', () => {
  it('fewer triangles, same box: rounded boxes, cylinders moved into place, threads laid flat', () => {
    const cases = [
      new RoundedBoxGeometry(0.28, 0.33, 0.19, 4, 0.03).translate(0, 0.165, 0),
      new THREE.CylinderGeometry(0.02, 0.02, 0.03, 28).translate(0.07, 0.35, 0),
      new THREE.TorusGeometry(0.05, 0.01, 8, 32).rotateX(Math.PI / 2),
      new THREE.CylinderGeometry(0.03, 0.03, 0.4, 24).rotateZ(Math.PI / 2),
    ];
    for (const original of cases) {
      const low = stockGeometry(original);
      expect(low, original.type).toBeInstanceOf(THREE.BufferGeometry);
      expect(triangles(low)).toBeLessThan(triangles(original));
      near(boxOf(low), boxOf(original));
    }
  });

  it('leaves out hairline threads; shares what it cannot rebuild exactly', () => {
    expect(stockGeometry(new THREE.TorusGeometry(0.022, 0.0018, 6, 28))).toBe(DROP);
    const sheared = new THREE.CylinderGeometry(0.02, 0.02, 0.1, 24).applyMatrix4(new THREE.Matrix4().makeShear(0.3, 0, 0, 0, 0, 0));
    expect(stockGeometry(sheared)).toBeNull();
    expect(stockGeometry(new THREE.PlaneGeometry(0.1, 0.1))).toBeNull();
  });

  it('a stock built from a template uses its own low-detail geometry and frees it', () => {
    const template = new THREE.Group();
    template.add(Object.assign(new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.3, 0.2, 4, 0.02), new THREE.MeshBasicMaterial()), { name: 'Body' }));
    template.add(Object.assign(new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.001, 6, 28), new THREE.MeshBasicMaterial()), { name: 'Thread' }));
    const stock = createInstancedStock({ name: 'Supply', template, slots: [new THREE.Matrix4(), new THREE.Matrix4().makeTranslation(0.3, 0, 0)] });
    expect(stock.root.children.map((m) => m.name)).toEqual(['Supply · Body']);
    const [body] = stock.root.children;
    expect(body.geometry).not.toBe(template.children[0].geometry);
    expect(body.userData.ownGeometry).toBe(true);
    stock.dispose();
  });
});
