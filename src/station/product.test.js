import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { IMPORT_ROOTS } from './importRules.js';
import { exportsOf, listedNames, productDocProblems, productProblems } from './productRules.js';

// A line's product folder (D36, section 26 step 6): `product/index.js` is the code every station
// of the line imports, and `product/PRODUCT.md` is what the station builders read instead of that
// code. These tests keep the two in step, for every line under src/station/generated/ and
// src/station/examples/:
//   - PRODUCT.md has a "## Stages" list and a "## Exports" list (each item starts with `name`);
//   - the exports listed are exactly the ones index.js has, and include createProduct and STAGES;
//   - the stages listed are STAGES, in order, and so are the line spec's (line/line-spec.json);
//   - each stage can be made, is named and disposes (productRules.js productProblems, which the
//     builder's product step runs too: scripts/check-product.mjs).

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Every line folder: a folder under a root that has product/index.js. */
const LINES = IMPORT_ROOTS.flatMap((root) => readdirSync(path.join(REPO, root), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(path.join(REPO, root, entry.name, 'product', 'index.js')))
  .map((entry) => `${root}${entry.name}`));

describe('the line products', () => {
  it('include the example line', () => {
    expect(LINES).toContain('src/station/examples/line-demo');
  });
});

describe.each(LINES)('the product of %s', (line) => {
  const folder = path.join(REPO, line, 'product');
  const markdownFile = path.join(folder, 'PRODUCT.md');

  it('has a PRODUCT.md with its stages and exports', () => {
    expect(existsSync(markdownFile), `${line}/product/PRODUCT.md is missing`).toBe(true);
    const markdown = readFileSync(markdownFile, 'utf8');
    expect(listedNames(markdown, 'Stages'), 'no "## Stages" list').toBeTruthy();
    expect(listedNames(markdown, 'Exports'), 'no "## Exports" list').toBeTruthy();
  });

  it('lists exactly what index.js exports', () => {
    const exported = exportsOf(readFileSync(path.join(folder, 'index.js'), 'utf8'));
    expect(exported).toEqual(expect.arrayContaining(['createProduct', 'STAGES']));
    const listed = listedNames(readFileSync(markdownFile, 'utf8'), 'Exports');
    expect([...listed].sort()).toEqual([...exported].sort());
  });

  it('lists the stages of index.js, in order, as the line spec does', async () => {
    const { STAGES } = await import(/* @vite-ignore */ path.join(folder, 'index.js'));
    expect(listedNames(readFileSync(markdownFile, 'utf8'), 'Stages')).toEqual([...STAGES]);
    const specFile = path.join(REPO, line, 'line', 'line-spec.json');
    if (existsSync(specFile)) {
      const spec = JSON.parse(readFileSync(specFile, 'utf8'));
      expect(spec.product.stages.map((entry) => entry.stage)).toEqual([...STAGES]);
    }
  });

  it('makes every stage of the line spec, named and disposable (productRules.js)', async () => {
    const specFile = path.join(REPO, line, 'line', 'line-spec.json');
    const module = await import(/* @vite-ignore */ path.join(folder, 'index.js'));
    const spec = existsSync(specFile) ? JSON.parse(readFileSync(specFile, 'utf8')) : null;
    const stages = spec ? spec.product.stages.map((entry) => entry.stage) : [...module.STAGES];
    expect(productDocProblems(readFileSync(markdownFile, 'utf8'), readFileSync(path.join(folder, 'index.js'), 'utf8'), stages)).toEqual([]);
    if (spec) expect(productProblems(module, { id: spec.product.id, stages })).toEqual([]);
  });
});
