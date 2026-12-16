// Product check (step 1.4 of the line builder, D36): the checks a line's product must pass before
// the line's stations are built on it. The builder runs it in the product step; the pipeline reads
// its report.
//
//   npm run check:product -- <line folder> [--out <report.json>]
//     e.g. npm run check:product -- src/station/generated/toy-car-line-sonnet
//
// The line folder holds product/ (index.js, PRODUCT.md) and line/line-spec.json (written by the
// program before the product step). Checked (src/station/productRules.js, src/station/importRules.js):
//   - PRODUCT.md lists exactly what index.js exports, and the line spec's stages in order;
//   - index.js exports createProduct and STAGES (the line spec's stages, in order);
//   - every stage can be made: a port product whose root is named by the product's id, every
//     object named, within the product budget at its last stage, and dispose() works;
//   - the product's files keep the import rules (the kit, its own folder, three).
// Prints each problem. Exit code 0 when the product passes, 1 when it doesn't, 2 on a usage error.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkFolders } from './check-imports.mjs';
import { productDocProblems, productProblems } from '../src/station/productRules.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Every problem of the product in this line folder (relative to the repo or absolute). */
export async function checkProduct(lineFolder) {
  const folder = path.resolve(REPO, lineFolder);
  const specFile = path.join(folder, 'line', 'line-spec.json');
  const index = path.join(folder, 'product', 'index.js');
  if (!existsSync(specFile)) return { problems: [`no line spec at ${path.relative(REPO, specFile)}`], stages: [] };
  if (!existsSync(index)) return { problems: [`no product at ${path.relative(REPO, index)}`], stages: [] };
  const spec = JSON.parse(readFileSync(specFile, 'utf8'));
  const stages = spec.product.stages.map((entry) => entry.stage);
  const markdownFile = path.join(folder, 'product', 'PRODUCT.md');
  const problems = productDocProblems(existsSync(markdownFile) ? readFileSync(markdownFile, 'utf8') : null, readFileSync(index, 'utf8'), stages)
    .map((problem) => `PRODUCT.md / index.js: ${problem}`);
  try {
    const module = await import(pathToFileURL(index).href);
    problems.push(...productProblems(module, { id: spec.product.id, stages }).map((problem) => `product: ${problem}`));
  } catch (error) {
    problems.push(`product: index.js doesn't load: ${error.message}`);
  }
  problems.push(...checkFolders([path.relative(REPO, path.join(folder, 'product'))]).map(({ file, problem }) => `imports: ${file} ${problem}`));
  return { product: spec.product.id, stages, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const outAt = args.indexOf('--out');
  const out = outAt >= 0 ? args.splice(outAt, 2)[1] : null;
  if (args.length !== 1) {
    console.error('usage: npm run check:product -- <line folder> [--out <report.json>]');
    process.exit(2);
  }
  const result = await checkProduct(args[0]);
  const report = { line: path.basename(path.resolve(REPO, args[0])), ...result, passed: result.problems.length === 0, at: new Date().toISOString() };
  if (out) {
    mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  }
  report.problems.forEach((problem) => console.log(`  ✗ ${problem}`));
  console.log(report.passed ? `✓ product ${report.product}: every stage (${report.stages.join(' → ')}) made, named and disposed; PRODUCT.md matches.` : `✗ product: ${report.problems.length} problem(s).`);
  process.exit(report.passed ? 0 : 1);
}
