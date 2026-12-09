// The compiler's TwinGen output (design notes 21.3, D28): spec.json → station folders the app finds.
//
// spec.json is the single source of truth. The build-IR adapter (src/spec/buildIr.js) turns the
// specs back into the library's build data, compiler/emit.js writes the code from fixed templates
// (no code ever comes from an LLM), and this module lays the files out the TwinGen way: every
// station a folder with its own manifest, so the app lists it and `npm run verify` can test it.
//
//   compileLineSpecs(registry, lineSpec, specsByFolder, { source })   a whole line
//   compileStationSpec(registry, spec, { folder, source })            one station alone
//   → { folder, files: [{ path, content }], timing }   (paths relative to src/station/generated/)
//
// A line:  generated/<line>/line.spec.json      (source, written by the importer or the Builder)
//          generated/<line>/line.js + manifest.js   (the full-line scene)
//          generated/<line>/<station>/spec.json     (source)
//          generated/<line>/<station>/station.js + manifest.js
// Alone:   generated/<slug>/spec.json + station.js + manifest.js
//
// Imports in emitted files: three, kit/ and library/ only (HANDBOOK.md, import rule).
// Deterministic: the same specs always give the same bytes.
import { compileFactory, GENERATED_MARK } from './emit.js';
import { jsString, toJs } from './jsLiteral.js';
import { lineFactory, standaloneFactory } from '../spec/buildIr.js';

export { GENERATED_MARK };

const HOW_TO_CHANGE = '// Do not edit: change spec.json and compile again (npm run compile).';

/** Emitted headers point at spec.json, not at the build artefact. */
const retarget = (content) => content.replace(/^\/\/ Do not edit: change the factory\.json.*$/m, HOW_TO_CHANGE);

/** Extra exports a station file needs to play alone (the product it is fed, the line conventions). */
function standaloneExports(expanded) {
  const conventions = JSON.parse(JSON.stringify(expanded.conventions));
  return [
    '',
    '/** The product fed when the station plays alone (catalog type and parameters). */',
    `export const product = ${toJs(expanded.line.product ?? null)};`,
    '',
    '/** Line conventions (metres, seconds) the station was compiled with. */',
    `export const conventions = ${toJs(conventions)};`,
    '',
  ].join('\n');
}

function manifestHeader(what) {
  return [`// ${what}`, `// ${GENERATED_MARK}: the app's menu entry.`, HOW_TO_CHANGE];
}

function stationManifest(spec, { up, line }) {
  const { meta } = spec;
  const name = [meta.code, meta.name].filter(Boolean).join(' · ');
  const steps = spec.process?.steps?.length ?? 0;
  const machines = spec.equipment?.filter((item) => item.kind === 'library').length ?? 0;
  const entry = {
    id: meta.id,
    name,
    type: `Generated library station · ${machines} machines, ${steps} steps`,
    description: meta.summary ?? name,
  };
  const lineEntry = line ? `  line: ${toJs({ id: line.id, tag: meta.code ?? meta.name, short: meta.name, order: meta.line?.order ?? 0 })},` : null;
  return [
    ...manifestHeader(`${name} (manifest)`),
    `import { defineStation } from '${up}kit/StationManifest.js';`,
    `import { STATION_FIELDS } from '${up}library/runtime/fields.js';`,
    '',
    'export default defineStation({',
    ...Object.entries(entry).map(([key, value]) => `  ${key}: ${jsString(value)},`),
    ...(lineEntry ? [lineEntry] : []),
    '  async create(context) {',
    '    const [{ libraryStation }, module] = await Promise.all([',
    `      import('${up}library/runtime/LibraryStation.js'),`,
    '      import(\'./station.js\'),',
    '    ]);',
    '    return libraryStation(module, context);',
    '  },',
    '  fields: STATION_FIELDS,',
    '});',
    '',
  ].join('\n');
}

function lineManifest(lineSpec, stations) {
  const { meta } = lineSpec;
  const up = '../../';
  const labels = stations.map(({ id, spec }) => ({ id, label: [spec.meta.code, spec.meta.name].filter(Boolean).join(' ') }));
  return [
    ...manifestHeader(`${meta.name} (full-line manifest)`),
    `import { defineStation } from '${up}kit/StationManifest.js';`,
    `import { lineFields } from '${up}library/runtime/fields.js';`,
    '',
    'export default defineStation({',
    `  id: ${jsString(meta.id)},`,
    `  name: ${jsString(`${meta.name} · Full line`)},`,
    `  type: ${jsString(`${stations.map(({ spec }) => spec.meta.code ?? spec.meta.name).join(' → ')}: generated from spec.json`)},`,
    `  description: ${jsString(meta.summary ?? meta.name)},`,
    `  line: ${toJs({ id: meta.id, name: `${meta.name} (generated)`, order: meta.order ?? 100, full: true })},`,
    '  async create(context) {',
    '    const [{ libraryLine }, module] = await Promise.all([',
    `      import('${up}library/runtime/LibraryStation.js'),`,
    '      import(\'./line.js\'),',
    '    ]);',
    '    return libraryLine(module, context);',
    '  },',
    `  fields: lineFields(${toJs(labels, { indent: 2 })}),`,
    '});',
    '',
  ].join('\n');
}

/**
 * A whole line from its line spec and the station specs it lists.
 * @param {object} registry       the library catalog
 * @param {object} lineSpec       line.spec.json
 * @param {object} specsByFolder  { folder: spec.json }
 * @param {object} [o]
 * @param {string} [o.source]     shown in file headers
 */
export function compileLineSpecs(registry, lineSpec, specsByFolder, { source = null } = {}) {
  const folder = lineSpec.meta.id;
  const factory = lineFactory(lineSpec, specsByFolder);
  const compiled = compileFactory(registry, factory, { source: source ?? `${folder}/line.spec.json`, libPath: '../../library' });
  const folderOfId = new Map(lineSpec.stations.map((s) => [s.id, s.folder]));
  // A parallel copy (copyOf) has no spec of its own: its code sits next to its original's.
  const placeOf = new Map(compiled.expanded.line.stations.map((s) => [
    s.id, folderOfId.get(s.id) ?? `${folderOfId.get(s.copyOf)}/copies/${s.id}`,
  ]));
  const extra = standaloneExports(compiled.expanded);
  const files = [];
  let lineJs = null;
  for (const file of compiled.files) {
    if (file.name === 'line.js') {
      lineJs = file.content;
      continue;
    }
    const id = file.name.replace(/\.js$/, '');
    const place = placeOf.get(id);
    files.push({ path: `${folder}/${place}/station.js`, content: retarget(file.content) + extra });
    if (folderOfId.has(id)) {
      const spec = specsByFolder[place];
      files.push({ path: `${folder}/${place}/manifest.js`, content: stationManifest(spec, { up: '../../../', line: { id: folder } }) });
    }
  }
  lineJs = retarget(lineJs).replace(/from '\.\/([A-Za-z0-9]+)\.js';/g, (_, id) => `from './${placeOf.get(id)}/station.js';`);
  files.push({ path: `${folder}/line.js`, content: lineJs });
  const stations = lineSpec.stations.map(({ id, folder: f }) => ({ id, spec: specsByFolder[f] }));
  files.push({ path: `${folder}/manifest.js`, content: lineManifest(lineSpec, stations) });
  return { folder, files: files.sort((a, b) => a.path.localeCompare(b.path)), timing: compiled.timing };
}

/**
 * One station built alone (a draft, or the Builder's single-station output).
 * @param {object} registry
 * @param {object} spec        spec.json of a library station
 * @param {object} o
 * @param {string} o.folder    generated/<folder>/
 * @param {string} [o.source]
 */
export function compileStationSpec(registry, spec, { folder, source = null }) {
  const compiled = compileFactory(registry, standaloneFactory(spec), { source: source ?? `${folder}/spec.json`, libPath: '../library' });
  const station = compiled.files.find((f) => f.name !== 'line.js');
  return {
    folder,
    files: [
      { path: `${folder}/manifest.js`, content: stationManifest(spec, { up: '../../', line: null }) },
      { path: `${folder}/station.js`, content: retarget(station.content) + standaloneExports(compiled.expanded) },
    ],
    timing: compiled.timing,
  };
}
