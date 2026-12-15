/*
 * The rules of a line's product folder (D36, section 26 of docs/STATION_BUILDER_AGENT.md, handbook
 * section 14.2), as plain code, so a product written by the builder is checked instead of only
 * described. A line's product is `<line>/product/index.js` (the code every station of the line
 * imports) and `<line>/product/PRODUCT.md` (what the station builders read instead of that code).
 *
 *   productDocProblems(markdown, source, stages)  → what is wrong with PRODUCT.md against index.js
 *                                                   and the line spec's stages (empty when fine)
 *   productProblems(module, { id, stages })       → what is wrong with the running product: each
 *                                                   stage made, named, numbered and disposed
 *   listedNames(markdown, title), exportsOf(source)
 *
 * Used by src/station/product.test.js (every line in the repository) and by
 * scripts/check-product.mjs (npm run check:product), which the builder runs on the product it
 * writes in the line's product step (step 1.4). Plain code, no file system: it runs in Node.
 */

/** Triangles one product may have at its last stage: a line holds a whole run of them at once. */
export const PRODUCT_BUDGET = Object.freeze({ triangles: 20_000, meshes: 120 });

/** The `names` that start the items of one "## <title>" list in PRODUCT.md (null when there is no such list). */
export function listedNames(markdown, title) {
  const section = markdown.split(/^## /m).find((part) => part.startsWith(`${title}\n`));
  if (!section) return null;
  return [...section.matchAll(/^- `(\w[\w-]*)/gm)].map((match) => match[1]);
}

/** The names index.js exports (functions, classes, constants). */
export const exportsOf = (source) => [...source.matchAll(/^export (?:async )?(?:function|class|const|let) (\w+)/gm)].map((match) => match[1]);

/**
 * PRODUCT.md against the code and the line spec: a "## Stages" list equal to the line spec's
 * stages, in order; a "## Exports" list equal to what index.js exports, which includes
 * createProduct and STAGES.
 */
export function productDocProblems(markdown, source, stages = null) {
  const problems = [];
  const exported = exportsOf(source);
  for (const name of ['createProduct', 'STAGES']) {
    if (!exported.includes(name)) problems.push(`index.js doesn't export ${name}`);
  }
  if (markdown == null) return [...problems, 'PRODUCT.md is missing'];
  const listedStages = listedNames(markdown, 'Stages');
  const listedExports = listedNames(markdown, 'Exports');
  if (!listedStages) problems.push('PRODUCT.md has no "## Stages" list (one item per stage, starting - `stage`:)');
  if (!listedExports) problems.push('PRODUCT.md has no "## Exports" list (one item per export, starting - `name`)');
  if (listedExports) {
    const missing = exported.filter((name) => !listedExports.includes(name));
    const extra = listedExports.filter((name) => !exported.includes(name));
    if (missing.length) problems.push(`PRODUCT.md doesn't list these exports of index.js: ${missing.join(', ')}`);
    if (extra.length) problems.push(`PRODUCT.md lists exports index.js doesn't have: ${extra.join(', ')}`);
  }
  if (listedStages && stages && listedStages.join(',') !== stages.join(',')) {
    problems.push(`PRODUCT.md lists the stages ${listedStages.join(', ')}; the line spec's are ${stages.join(', ')}`);
  }
  return problems;
}

/** Triangles and meshes under a three.js object. */
function countOf(root) {
  let triangles = 0;
  let meshes = 0;
  root.traverse((object) => {
    if (!object.isMesh || !object.geometry) return;
    meshes += 1;
    const { index, attributes } = object.geometry;
    triangles += Math.round((index ? index.count : attributes.position?.count ?? 0) / 3);
  });
  return { triangles, meshes };
}

/**
 * The product running: for every stage of the line spec, createProduct({ stage, serial }) gives a
 * port product ({ root, serial, stage, data, dispose() }) whose root is named by the product's id,
 * whose objects all have names, within the product budget, and which disposes cleanly. STAGES is
 * the line spec's stages, in order.
 */
export function productProblems(module, { id, stages }) {
  const problems = [];
  if (typeof module.createProduct !== 'function') return ['createProduct is not a function'];
  const exported = Array.isArray(module.STAGES) ? [...module.STAGES] : null;
  if (!exported) problems.push('STAGES is not a list of the stage names');
  else if (exported.join(',') !== stages.join(',')) problems.push(`STAGES is ${exported.join(', ')}; the line spec's stages are ${stages.join(', ')}`);
  stages.forEach((stage, index) => {
    const serial = index + 7;
    let product;
    try {
      product = module.createProduct({ stage, serial });
    } catch (error) {
      problems.push(`createProduct({ stage: '${stage}' }) throws: ${error.message}`);
      return;
    }
    if (!product?.root?.isObject3D) {
      problems.push(`createProduct({ stage: '${stage}' }) gives no { root } with a three.js object (use the kit's productHandle)`);
      return;
    }
    if (product.root.name !== id) problems.push(`the product's root is named '${product.root.name}'; it must be the product's id, '${id}'`);
    if (product.stage !== stage) problems.push(`createProduct({ stage: '${stage}' }) gives a product at stage '${product.stage}'`);
    if (product.serial !== serial) problems.push(`createProduct({ serial: ${serial} }) gives serial ${product.serial}`);
    if (typeof product.dispose !== 'function') problems.push('a product has no dispose()');
    const unnamed = [];
    product.root.traverse((object) => { if (!object.name) unnamed.push(object.type); });
    if (unnamed.length) problems.push(`at stage '${stage}', ${unnamed.length} object(s) have no name (${[...new Set(unnamed)].join(', ')})`);
    if (index === stages.length - 1) {
      const { triangles, meshes } = countOf(product.root);
      if (triangles > PRODUCT_BUDGET.triangles) problems.push(`${triangles} triangles at stage '${stage}' (a product may have ${PRODUCT_BUDGET.triangles}: a line holds a whole run at once)`);
      if (meshes > PRODUCT_BUDGET.meshes) problems.push(`${meshes} meshes at stage '${stage}' (a product may have ${PRODUCT_BUDGET.meshes})`);
    }
    try {
      product.dispose?.();
    } catch (error) {
      problems.push(`dispose() throws: ${error.message}`);
    }
  });
  return problems;
}
