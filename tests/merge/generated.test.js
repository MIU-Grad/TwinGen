import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { registry } from '../../src/station/library/components/index.js';
import '../../src/station/library/products/index.js';
import '../../src/station/library/ops/index.js';
import { compileLineSpecs, compileStationSpec } from '../../src/compiler/emitTwinGen.js';
import { validateLineSpec, validateSpec } from '../../src/spec/validateSpec.js';
import { manifestProblems } from '../../src/station/kit/StationManifest.js';
import { LibraryLine, LibraryStation, typesOf } from '../../src/station/library/runtime/LibraryStation.js';
import { preloadComponentAssets } from '../../src/station/library/core/assets.js';

// The generated test lines (npm run compile -- --import …): their spec.json files are the source,
// so what is committed must be exactly what the compiler writes from them, and every scene must
// play through the standard station interface.
const OUT = 'src/station/generated';
const read = (path) => readFileSync(path, 'utf8');
const json = (path) => JSON.parse(read(path));
// Every generated line: the imported test lines and any line the Station Builder wrote.
const LINES = readdirSync(OUT, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(OUT, d.name, 'line.spec.json'))).map((d) => d.name).sort();

const lineSources = (folder) => {
  const lineSpec = json(join(OUT, folder, 'line.spec.json'));
  const specs = Object.fromEntries(lineSpec.stations.map((s) => [s.folder, json(join(OUT, folder, s.folder, 'spec.json'))]));
  return { lineSpec, specs };
};

describe('generated folders', () => {
  it.each(LINES)('%s: the committed files are what the compiler writes from the specs', (folder) => {
    const { lineSpec, specs } = lineSources(folder);
    expect(validateLineSpec(lineSpec, specs).errors).toEqual([]);
    for (const spec of Object.values(specs)) expect(validateSpec(spec).errors).toEqual([]);
    const compiled = compileLineSpecs(registry, lineSpec, specs);
    for (const file of compiled.files) expect(read(join(OUT, file.path)), file.path).toBe(file.content);
    // Nothing else generated is lying around in the folder.
    const onDisk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? onDisk(join(dir, d.name)) : [join(dir, d.name)]));
    const js = onDisk(join(OUT, folder)).filter((p) => p.endsWith('.js')).map((p) => p.slice(OUT.length + 1)).sort();
    expect(js).toEqual(compiled.files.map((f) => f.path).sort());
  });

  it('compiles the same bytes twice (deterministic)', () => {
    const { lineSpec, specs } = lineSources('printer-line-gen');
    const a = compileLineSpecs(registry, lineSpec, specs).files;
    const b = compileLineSpecs(registry, lineSpec, specs).files;
    expect(a).toEqual(b);
  });

  it('emitted code imports only three, kit/ and library/ and its own folder', () => {
    const { lineSpec, specs } = lineSources('lubricant-line-gen');
    for (const file of compileLineSpecs(registry, lineSpec, specs).files) {
      const from = [...file.content.matchAll(/(?:from |import\()'([^']+)'/g)].map((m) => m[1]);
      for (const path of from) expect(path, `${file.path}: ${path}`).toMatch(/^(three|\.\/[a-z0-9/-]+\.js|(\.\.\/)+(kit|library)\/)/);
    }
  });

  it('a station spec compiles alone into one folder with its manifest', () => {
    const { specs } = lineSources('printer-line-gen');
    const { files } = compileStationSpec(registry, specs.st2, { folder: 'draft-st2' });
    expect(files.map((f) => f.path)).toEqual(['draft-st2/manifest.js', 'draft-st2/station.js']);
    expect(files[0].content).toContain("import('../../library/runtime/LibraryStation.js')");
    expect(files[0].content).not.toContain('line:');
  });

  it('every generated manifest is valid', async () => {
    for (const folder of LINES) {
      const { lineSpec } = lineSources(folder);
      const paths = [join(folder, 'manifest.js'), ...lineSpec.stations.map((s) => join(folder, s.folder, 'manifest.js'))];
      for (const path of paths) {
        const { default: manifest } = await import(`../../${OUT}/${path}`);
        expect(manifestProblems(manifest), path).toEqual([]);
      }
    }
  });
});

describe('library runtime (standard station interface)', () => {
  beforeAll(() => preloadComponentAssets(registry)); // the lubricant line's robot model

  it('finds the component types a compiled build() creates (what libraryStation preloads)', async () => {
    const module = await import('../../src/station/generated/lubricant-line-gen/palletizing/station.js');
    expect(typesOf(module.build)).toContain('abbIrb6760');
  });

  const context = () => ({ scene: new THREE.Scene(), renderer: null, cameraManager: null, controls: null });
  const run = (runtime, seconds, step = 1 / 30) => {
    const seen = new Set();
    runtime.setCycleUpdateHandler(({ status }) => seen.add(`${status.state}|${status.step}`));
    runtime.show();
    runtime.startCycle();
    runtime.setCycleSpeed(4);
    for (let t = 0; t < seconds; t += step) runtime.update(step);
    return seen;
  };

  it('plays a compiled station alone, then resets and hides', async () => {
    const module = await import('../../src/station/generated/lubricant-line-gen/filling/station.js');
    const station = new LibraryStation({ module, ...context() });
    const seen = run(station, 60);
    expect(seen.size).toBeGreaterThan(3);
    expect(station.status().completed).toBeGreaterThan(0);
    expect(station.root.visible).toBe(true);
    station.hide();
    expect(station.root.visible).toBe(false);
    expect(station.status().completed).toBe(0);
    station.dispose();
  }, 60000);

  it('plays a compiled line: units leave it and the status names the stations', async () => {
    const module = await import('../../src/station/generated/lubricant-line-gen/line.js');
    const line = new LibraryLine({ module, ...context() });
    run(line, 120);
    const status = line.status();
    expect(status.released).toBeGreaterThan(0);
    expect(status.completed).toBeGreaterThan(0);
    expect(Object.keys(status.byStation)).toEqual(expect.arrayContaining(['filling']));
    expect(typeof status.step).toBe('string');
    line.dispose();
  }, 60000);
});

it('the generated root has no stray folders', () => {
  // _preview-<run>: the Station Builder's 3D preview of a station waiting for approval (git-ignored,
  // removed when its line is written).
  for (const d of readdirSync(OUT, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('_preview-'))) {
    const dir = join(OUT, d.name);
    expect(existsSync(join(dir, 'line.spec.json')) || existsSync(join(dir, 'spec.json')), dir).toBe(true);
  }
});
