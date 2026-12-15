import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { IMPORT_ROOTS, folderRole, importProblems, importsOf } from './importRules.js';

// The import rules of generated code (importRules.js). Every station, product and line in the
// generated and example folders must keep them: they are what the builder copies.

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('importsOf', () => {
  it('finds static, re-exported, side-effect and dynamic imports', () => {
    const source = [
      "import * as THREE from 'three';",
      "import { group, box } from '../../kit/Geometry.js';",
      "import './side-effect.js';",
      "export { STAGES } from './Stages.js';",
      "const Station = await import('./Station.js');",
    ].join('\n');
    expect(importsOf(source)).toEqual(['three', '../../kit/Geometry.js', './side-effect.js', './Stages.js', './Station.js']);
  });
});

describe('importProblems', () => {
  const check = (file, ...targets) => importProblems(file, targets.map((target) => `import x from '${target}';`).join('\n'));

  it('lets a station import the kit, its own folder and three', () => {
    expect(check('src/station/generated/press/PressCycle.js', 'three', '../../kit/Motion.js', './PressDefinition.js')).toEqual([]);
  });

  it('refuses another station, the app and a line product for a station on its own', () => {
    const problems = check('src/station/generated/press/PressCycle.js', '../st2/St2Cycle.js', '../../../motion/Rig.js', '../product/index.js');
    expect(problems).toHaveLength(3);
    expect(problems[0]).toMatch(/^imports \.\.\/st2\/St2Cycle\.js: a station may import only/);
  });

  it("lets a station of a line import its line's product, and nothing else of the line", () => {
    expect(check('src/station/generated/pizza/oven/OvenCycle.js', '../../../kit/Motion.js', '../product/index.js', './OvenEquipment.js')).toEqual([]);
    expect(check('src/station/generated/pizza/oven/OvenCycle.js', '../topping/ToppingCycle.js', '../product/Dough.js')).toHaveLength(2);
    expect(check('src/station/generated/pizza/oven/OvenCycle.js', '../../kit/Motion.js')[0]).toMatch(/a station of a line may import only/);
  });

  it("keeps the line's product to the kit, its own folder and three", () => {
    expect(check('src/station/generated/pizza/product/index.js', '../../../kit/Geometry.js', './Dough.js', 'three')).toEqual([]);
    expect(check('src/station/generated/pizza/product/index.js', '../oven/OvenDefinition.js')[0]).toMatch(/a line's product may import only/);
  });

  it("lets the line's scene import its own stations and product", () => {
    expect(check('src/station/generated/pizza/line/manifest.js', '../../../kit/Line.js', '../oven/OvenStation.js', '../product/index.js')).toEqual([]);
    expect(check('src/station/generated/pizza/line/manifest.js', '../../other-line/oven/OvenStation.js')).toHaveLength(1);
  });

  it('refuses import paths built at run time, and folders nested deeper', () => {
    expect(importProblems('src/station/generated/press/manifest.js', 'const m = await import(`./${name}.js`);')[0]).toMatch(/must be a plain string/);
    expect(importProblems('src/station/generated/pizza/oven/parts/Lid.js', '')[0]).toMatch(/is 3 folders deep/);
  });

  it('leaves code outside the generated folders alone', () => {
    expect(folderRole('src/station/printer-line/st2-frame/St2Cycle.js')).toBeNull();
    expect(check('src/station/printer-line/st2-frame/St2Cycle.js', '../../motion/Rig.js')).toEqual([]);
  });
});

describe('the generated and example folders', () => {
  const files = IMPORT_ROOTS.flatMap((root) => readdirSync(path.join(REPO, root), { recursive: true })
    .map((file) => `${root}${String(file).split(path.sep).join('/')}`)
    .filter((file) => file.endsWith('.js') && !file.endsWith('.test.js') && statSync(path.join(REPO, file)).isFile()));

  it('keep the import rules', () => {
    expect(files.length).toBeGreaterThan(10);
    files.forEach((file) => expect(importProblems(file, readFileSync(path.join(REPO, file), 'utf8')), file).toEqual([]));
  });
});
