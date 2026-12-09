#!/usr/bin/env node
// Compiles the generated stations: every src/station/generated/<folder>/ from its spec.json files
// (spec.json is the source; the code, the manifests and the library's build data are artefacts).
//
//   npm run compile                                    every folder under src/station/generated/
//   npm run compile -- <folder> [...]                  only those
//   npm run compile -- --import x.factory.json --as <folder> [--order 100] [--name "…"]
//        turns a library factory.json (the prototype's format) into line.spec.json + one
//        spec.json per station, then compiles them (how the printer and lubricant test lines came in)
//
// The library loads its catalog through Vite (import.meta.glob), so this runs inside a Vite SSR
// module graph; nothing is served. Every spec is validated before anything is written.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, relative, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'src/station/generated');
const posix = (p) => p.split('\\').join('/');
const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args.splice(i, 2)[1] : null;
};
const importPath = option('import');
const as = option('as');
const order = Number(option('order') ?? 100);
const name = option('name');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  appType: 'custom',
  cacheDir: 'node_modules/.vite-compile',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, entries: [] },
});
let failed = 0;
try {
  const load = (path) => server.ssrLoadModule(path);
  const { registry } = await load('/src/station/library/components/index.js');
  await load('/src/station/library/products/index.js');
  await load('/src/station/library/ops/index.js');
  const { compileLineSpecs, compileStationSpec } = await load('/src/compiler/emitTwinGen.js');
  const { writeTwinGen, writeSpec } = await load('/src/compiler/writeTwinGen.js');
  const { specsFromFactory } = await load('/src/compiler/toSpec.js');
  const { validateSpec, validateLineSpec } = await load('/src/spec/validateSpec.js');

  const problems = (label, result) => {
    if (result.valid) return false;
    console.error(`${label}:\n${result.errors.map((e) => `  ${e.path || '/'} ${e.message}`).join('\n')}`);
    return true;
  };

  let folders = args.filter((a) => !a.startsWith('--'));
  if (importPath) {
    if (!as || !/^[a-z0-9][a-z0-9-]*$/.test(as)) throw new Error('--import needs --as <folder> (lower-case letters, digits, dashes)');
    const source = posix(relative(ROOT, resolve(ROOT, importPath)));
    const factory = readJson(resolve(ROOT, importPath));
    const { lineSpec, stations } = specsFromFactory(registry, factory, { lineId: as, order, ...(name ? { lineName: name } : {}), source });
    const byFolder = Object.fromEntries(stations.map((s) => [s.folder, s.spec]));
    const bad = stations.some(({ folder, spec }) => problems(`${as}/${folder}/spec.json`, validateSpec(spec)))
      || problems(`${as}/line.spec.json`, validateLineSpec(lineSpec, byFolder));
    if (bad) throw new Error(`${source}: the specs do not validate; nothing written`);
    writeSpec(join(OUT, as, 'line.spec.json'), lineSpec);
    for (const { folder, spec } of stations) writeSpec(join(OUT, as, folder, 'spec.json'), spec);
    console.log(`${source} → src/station/generated/${as}/: line.spec.json + ${stations.length} station specs`);
    folders = [as];
  }
  if (!folders.length) {
    folders = existsSync(OUT) ? readdirSync(OUT, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort() : [];
  }

  for (const folder of folders) {
    const dir = join(OUT, folder);
    try {
      let compiled;
      if (existsSync(join(dir, 'line.spec.json'))) {
        const lineSpec = readJson(join(dir, 'line.spec.json'));
        const specs = Object.fromEntries(lineSpec.stations.map((s) => [s.folder, readJson(join(dir, s.folder, 'spec.json'))]));
        const bad = Object.entries(specs).some(([f, spec]) => problems(`${folder}/${f}/spec.json`, validateSpec(spec)))
          || problems(`${folder}/line.spec.json`, validateLineSpec(lineSpec, specs));
        if (bad) throw new Error('the specs do not validate; nothing written');
        compiled = compileLineSpecs(registry, lineSpec, specs);
      } else if (existsSync(join(dir, 'spec.json'))) {
        const spec = readJson(join(dir, 'spec.json'));
        if (problems(`${folder}/spec.json`, validateSpec(spec))) throw new Error('the spec does not validate; nothing written');
        if (!spec.build) {
          console.log(`${folder}/: hand-written station spec (no build section), skipped`);
          continue;
        }
        compiled = compileStationSpec(registry, spec, { folder });
      } else {
        console.log(`${folder}/: no spec.json, skipped`);
        continue;
      }
      const r = writeTwinGen(compiled, OUT);
      console.log(`${folder}/: ${compiled.files.length} files (written ${r.written.length}, unchanged ${r.unchanged.length}, removed ${r.removed.length}); takt ${compiled.timing.takt.toFixed(2)} s`);
    } catch (error) {
      failed += 1;
      console.error(`${folder}/: ${error.message}`);
    }
  }
} catch (error) {
  failed += 1;
  console.error(error.message);
} finally {
  await server.close();
}
process.exit(failed ? 1 : 0);
