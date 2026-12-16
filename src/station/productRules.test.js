import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PRODUCT_BUDGET, productDocProblems, productProblems } from './productRules.js';

// The product rules on products made up here: one that keeps every rule, and each rule broken.

const STAGES = ['body', 'drilled'];

function goodModule({ name = 'ToyCar', parts = 1, unnamed = false, wrongStage = false } = {}) {
  return {
    STAGES,
    createProduct({ stage, serial }) {
      const root = new THREE.Group();
      root.name = name;
      for (let i = 0; i < parts; i += 1) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, 0.04));
        mesh.name = unnamed ? '' : `Part ${i + 1}`;
        root.add(mesh);
      }
      return { root, serial, stage: wrongStage ? 'body' : stage, data: {}, dispose: () => root.removeFromParent() };
    },
  };
}

const DOC = '# Product\n\n## Stages\n\n- `body`: plain.\n- `drilled`: holes.\n\n## Exports\n\n- `createProduct({ stage, serial })`: a car.\n- `STAGES`: the stages.\n';
const SOURCE = 'export function createProduct() {}\nexport const STAGES = [];\n';

describe('productDocProblems', () => {
  it('accepts a PRODUCT.md that lists the stages and the exports', () => {
    expect(productDocProblems(DOC, SOURCE, STAGES)).toEqual([]);
  });

  it('finds a missing file, missing lists, an unlisted export and other stages', () => {
    expect(productDocProblems(null, SOURCE, STAGES)).toEqual(['PRODUCT.md is missing']);
    expect(productDocProblems('# Product\n', SOURCE, STAGES)).toHaveLength(2);
    expect(productDocProblems(DOC, `${SOURCE}export function setStage() {}\n`, STAGES)[0]).toMatch(/doesn't list these exports of index.js: setStage/);
    expect(productDocProblems(DOC, SOURCE, ['body', 'axled'])[0]).toMatch(/line spec's are body, axled/);
    expect(productDocProblems(DOC, 'export const STAGES = [];\n', STAGES)).toContain("index.js doesn't export createProduct");
  });
});

describe('productProblems', () => {
  it('accepts a product that keeps every rule', () => {
    expect(productProblems(goodModule(), { id: 'ToyCar', stages: STAGES })).toEqual([]);
  });

  it('finds a wrong root name, a wrong stage, unnamed objects and other STAGES', () => {
    expect(productProblems(goodModule({ name: 'Car' }), { id: 'ToyCar', stages: STAGES })[0]).toMatch(/named 'Car'; it must be the product's id, 'ToyCar'/);
    expect(productProblems(goodModule({ wrongStage: true }), { id: 'ToyCar', stages: STAGES })).toContain("createProduct({ stage: 'drilled' }) gives a product at stage 'body'");
    expect(productProblems(goodModule({ unnamed: true }), { id: 'ToyCar', stages: STAGES })[0]).toMatch(/1 object\(s\) have no name \(Mesh\)/);
    expect(productProblems(goodModule(), { id: 'ToyCar', stages: ['body', 'axled'] })[0]).toMatch(/STAGES is body, drilled/);
  });

  it('finds a product over its budget, and one that throws', () => {
    const big = productProblems(goodModule({ parts: PRODUCT_BUDGET.meshes + 1 }), { id: 'ToyCar', stages: STAGES });
    expect(big.some((problem) => /meshes at stage 'drilled'/.test(problem))).toBe(true);
    const throwing = { STAGES, createProduct: () => { throw new Error('no such stage'); } };
    expect(productProblems(throwing, { id: 'ToyCar', stages: STAGES })[0]).toBe("createProduct({ stage: 'body' }) throws: no such stage");
  });
});
