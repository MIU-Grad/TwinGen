import { lineFactory, OP_PHASES, standaloneFactory } from '../spec/buildIr.js';
import { review } from './library/deterministic.js';

/*
 * The library checks (merged from DT_station_gen's deterministic reviewer, design notes 21.6) in
 * TwinGen's report format. Plain code, no AI: they read the spec, plan every op dry, and (with
 * `geometry` / `play`) build the station headless to look for clashes and play a run.
 *
 *   libraryStationProblems(registry, spec, options)                 one library station's spec.json
 *   libraryLineProblems(registry, lineSpec, specsByFolder, options) a whole generated line
 *   → { ok, problems: [{ check, severity, message, file, path, hint? }], timing }
 *
 * `path` is a JSON Pointer into `file` (spec.json, or <folder>/spec.json, or line.spec.json), the
 * same pointers validateSpec gives, so the Spec writer and the Fixer can show and patch the field.
 * options: { geometry = true, play = true } (both build three.js scenes; off for a quick check).
 * The checks themselves live in src/verify/library/ and know no component by name.
 */

/** How each check is described in reports. */
export const LIBRARY_CHECKS = Object.freeze({
  schema: 'The build data has the library format',
  catalog: 'Every machine, shell, product and op exists, with valid parameters',
  ops: 'Every op plans: machines, items and motions exist, values in range',
  graph: 'The line hangs together: edges, ports, layout',
  edges: 'Every edge joins an output to an input of the same flow type',
  placeholder: 'No stand-in machines left',
  takt: 'The line meets its takt target',
  opSupport: 'Each op runs on a machine made for it',
  geometry: 'No machines, stations or transfers clash',
  play: 'A run plays to the end: every target reachable, no alarm, no lost unit',
});

const PATH_PART = /\.?([A-Za-z_$][\w$]*)|\[(\d+)\]/g;

/** 'stations[1].process[0].to.lower' → ['stations', 1, 'process', 0, 'to', 'lower']. */
export function pathParts(path) {
  if (!path || path.startsWith('(')) return [];
  return [...path.matchAll(PATH_PART)].map((m) => (m[2] !== undefined ? Number(m[2]) : m[1]));
}

const escape = (part) => String(part).replace(/~/g, '~0').replace(/\//g, '~1');
const pointer = (parts) => (parts.length ? `/${parts.map(escape).join('/')}` : '');

/** Where in a station spec a path inside its library station (the build IR) lives. */
export function stationPointer(spec, parts) {
  const [key, index, ...rest] = parts;
  if (key === undefined) return '/build/station';
  if (OP_PHASES.includes(key)) return pointer(['process', 'ops', key, ...(index !== undefined ? [index, ...rest] : [])]);
  const library = spec.equipment.map((item, at) => ({ item, at })).filter(({ item }) => item.kind === 'library' && item.component);
  if (key === 'shell') {
    const shell = library.find(({ item }) => item.component.shell);
    return shell ? pointer(['equipment', shell.at, 'component', ...[index, ...rest].filter((p) => p !== undefined)]) : '/equipment';
  }
  if (key === 'equipment' && Number.isInteger(index)) {
    const own = library.filter(({ item }) => !item.component.shell)[index];
    if (!own) return '/equipment';
    const [field, ...deeper] = rest;
    if (field === 'position') return pointer(['equipment', own.at, 'position', ...deeper]);
    if (field === undefined) return pointer(['equipment', own.at]);
    return pointer(['equipment', own.at, 'component', field, ...deeper]);
  }
  return pointer(['build', 'station', ...parts]);
}

function convert(findings, place) {
  return findings.map(({ check, severity, path, message, hint }) => ({
    check,
    severity,
    message,
    ...place(pathParts(path), path),
    ...(hint ? { hint } : {}),
  }));
}

const summary = (result, problems) => ({ ok: !problems.some((p) => p.severity === 'error'), problems, timing: result.timing ?? null });

/** The library checks on one library station built alone (its spec.json). */
export function libraryStationProblems(registry, spec, { geometry = true, play = true } = {}) {
  const result = review(registry, standaloneFactory(spec), { geometry, play });
  const problems = convert(result.findings, ([key, index, ...rest]) => {
    if (key === 'stations' && index === 0) return { file: 'spec.json', path: stationPointer(spec, rest) };
    if (key === 'product') return { file: 'spec.json', path: '/products/0/library' };
    if (key === 'line') return { file: 'spec.json', path: pointer(['build', 'line', ...[index, ...rest].filter((p) => p !== undefined)]) };
    return { file: 'spec.json', path: '' };
  });
  return summary(result, problems);
}

/** The library checks on a whole generated line (line.spec.json and every station's spec.json). */
export function libraryLineProblems(registry, lineSpec, specsByFolder, { geometry = true, play = true } = {}) {
  const result = review(registry, lineFactory(lineSpec, specsByFolder), { geometry, play });
  const problems = convert(result.findings, ([key, index, ...rest]) => {
    if (key === 'stations' && Number.isInteger(index)) {
      const { folder } = lineSpec.stations[index];
      return { file: `${folder}/spec.json`, path: stationPointer(specsByFolder[folder], rest) };
    }
    // graph.edges[0].to → /edges/0/to (the line spec keeps the edges at its top level)
    if (key === 'graph') return { file: 'line.spec.json', path: pointer([index, ...rest].filter((p) => p !== undefined)) };
    if (key === 'line' || key === 'product') return { file: 'line.spec.json', path: pointer([key, ...[index, ...rest].filter((p) => p !== undefined)]) };
    return { file: 'line.spec.json', path: '' };
  });
  return summary(result, problems);
}
