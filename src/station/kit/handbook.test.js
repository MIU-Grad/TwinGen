import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { manifestProblems } from './StationManifest.js';
import { StationRun } from '../../verify/StationChecks.js';

// The kit handbook (HANDBOOK.md) is what the Station Builder Agent reads instead of the code, so
// these tests keep it honest: every kit export is described, the example station's code in the
// handbook is exactly the code that runs, and that station follows the handbook's own rules.

const KIT = path.dirname(fileURLToPath(import.meta.url));
const EXAMPLE = path.join(KIT, '..', 'examples', 'pick-demo');
const handbook = readFileSync(path.join(KIT, 'HANDBOOK.md'), 'utf8');
const kitFiles = readdirSync(KIT).filter((file) => file.endsWith('.js') && !file.endsWith('.test.js'));
const exampleFiles = readdirSync(EXAMPLE).filter((file) => file.endsWith('.js'));

// Stations draw labels and screens on canvases; Node has none, so hand them a canvas that
// accepts every drawing call and draws nothing.
const context = new Proxy({}, {
  get: (target, key) => (key === 'measureText' ? () => ({ width: 10 }) : key in target ? target[key] : () => {}),
  set: (target, key, value) => { target[key] = value; return true; },
});
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => context }) };

describe('kit handbook', () => {
  it('describes every kit file and every kit export', () => {
    kitFiles.forEach((file) => expect(handbook, `kit/${file} is not in the handbook`).toContain(`\`${file}\``));
    kitFiles.forEach((file) => {
      const source = readFileSync(path.join(KIT, file), 'utf8');
      [...source.matchAll(/^export (?:async )?(?:function|class|const) (\w+)/gm)].forEach(([, name]) => {
        expect(handbook, `${file} exports ${name}, which the handbook doesn't mention`).toMatch(new RegExp(`\`${name}[\`(]`));
      });
    });
  });

  it('shows the example station exactly as it is in src/station/examples/pick-demo/', () => {
    const blocks = [...handbook.matchAll(/```js\r?\n\/\/ (src\/station\/examples\/pick-demo\/[\w.]+)\r*\n([\s\S]*?)```/g)];
    const shown = blocks.map(([, file]) => path.basename(file)).sort();
    expect(shown).toEqual([...exampleFiles].sort());
    blocks.forEach(([, file, code]) => {
      expect(code, `${file} in the handbook differs from the file`).toBe(readFileSync(path.join(EXAMPLE, path.basename(file)), 'utf8'));
    });
  });
});

// The example line (section 14): the handbook's copies are the files, and its folders keep the
// import rules of a generated line (D36): a station imports the kit, its own folder, three and
// its line's product; the product imports the kit and three only.
describe('the example line', () => {
  const LINE = path.join(KIT, '..', 'examples', 'line-demo');
  it('is shown in the handbook exactly as it is in src/station/examples/line-demo/', () => {
    const blocks = [...handbook.matchAll(/```js\r?\n\/\/ src\/station\/examples\/line-demo\/([\w./]+)\r*\n([\s\S]*?)```/g)];
    expect(blocks.map(([, file]) => file).sort()).toEqual(['line/manifest.js', 'press/PuckPressCycle.js', 'product/index.js']);
    blocks.forEach(([, file, code]) => expect(code, `${file} in the handbook differs from the file`).toBe(readFileSync(path.join(LINE, file), 'utf8')));
  });

  it('keeps the import rules of a line', () => {
    const rules = {
      product: (target) => target === 'three' || /^\.\.\/\.\.\/\.\.\/kit\/\w+\.js$/.test(target) || /^\.\/\w+\.js$/.test(target),
      press: (target) => target === 'three' || /^\.\.\/\.\.\/\.\.\/kit\/\w+\.js$/.test(target) || /^\.\/\w+\.js$/.test(target) || target === '../product/index.js',
    };
    Object.entries(rules).forEach(([folder, allowed]) => {
      readdirSync(path.join(LINE, folder)).filter((file) => file.endsWith('.js')).forEach((file) => {
        const source = readFileSync(path.join(LINE, folder, file), 'utf8');
        [...source.matchAll(/(?:from|import\()\s*'([^']+)'/g)].forEach(([, target]) => expect(allowed(target), `${folder}/${file} imports ${target}`).toBe(true));
      });
    });
  });
});

// The example stations: pick-demo is the handbook's worked example (section 13); arm-demo shows
// the six-axis arm. Each must follow the handbook's own rules and keep every check.
const EXAMPLES = {
  'pick-demo': { counted: (status) => status.picked >= 8 && status.totes >= 1 },
  'arm-demo': { counted: (status) => status.placed >= 6 && status.trays >= 1 },
};

describe.each(Object.keys(EXAMPLES))('example station %s follows the handbook rules', (slug) => {
  const folder = path.join(KIT, '..', 'examples', slug);
  const files = readdirSync(folder).filter((file) => file.endsWith('.js'));

  it('imports only from the kit, its own folder and three', () => {
    files.forEach((file) => {
      const source = readFileSync(path.join(folder, file), 'utf8');
      [...source.matchAll(/(?:from|import\()\s*'([^']+)'/g)].forEach(([, target]) => {
        const allowed = target === 'three' || /^\.\.\/\.\.\/kit\/\w+\.js$/.test(target) || /^\.\/\w+\.js$/.test(target);
        expect(allowed, `${file} imports ${target}`).toBe(true);
      });
    });
  });

  it('builds, runs its cycle and keeps every check', async () => {
    const { default: manifest } = await import(`../examples/${slug}/manifest.js`);
    expect(manifestProblems(manifest)).toEqual([]);
    expect(manifest.id).toBe(slug);

    const runtime = await manifest.create({ scene: new THREE.Scene(), renderer: null, cameraManager: null, controls: null });
    let latest = null;
    runtime.listen((status, running) => { latest = { status, running }; });
    runtime.show();

    // The same checks as the verification harness (npm run verify): names, budget, positions,
    // floor, footprint, reach, robot jumps. 120 simulated seconds: several parts and at least one
    // container swap.
    const run = new StationRun(runtime, { readStatus: () => latest?.status });
    run.advanceTo(120);
    const report = run.report();
    expect(report.problems).toEqual([]);
    expect(report.warnings).toEqual([]);

    const { status, running } = latest;
    expect(running).toBe(true);
    expect(EXAMPLES[slug].counted(status), JSON.stringify(status)).toBe(true);
    manifest.fields.forEach(([label, read]) => {
      const text = String(read(status));
      expect(text, label).not.toMatch(/undefined|NaN/);
    });

    runtime.reset();
    expect(Object.values(latest.status).filter((value) => typeof value === 'number' && value > 0).length).toBeLessThanOrEqual(2);
    expect(runtime.root.children.some((child) => child.name.startsWith('Part '))).toBe(false);
  });
});
