/*
 * The build-IR adapter (D28, design notes 21.3): spec.json → the library's build data.
 *
 * spec.json is the single source of truth. A library station's spec holds its machines as
 * equipment entries of kind 'library' (each with a `component`), its process as `process.ops`
 * and the rest of what the library runtime needs in `build`. This module turns that back into the
 * library's station and line format (the prototype's factory.json, now an internal build artefact
 * nobody edits). Plain code, no three.js and no registry: it runs in Node and in the browser.
 *
 *   isLibraryStation(spec)                    does the spec describe a library station?
 *   stationIr(spec)                           → one station in the library's format
 *   standaloneFactory(spec)                   → a one-station line, for a station built alone
 *   lineFactory(lineSpec, specsByFolder)      → the whole line, stations in the line spec's order
 *
 * The inverse (library format → spec, for imports and the Builder's answers) is src/compiler/toSpec.js,
 * which needs the library registry to work out the steps and the footprint.
 */

export const IR_VERSION = 1;

/** Equipment id a shell preset gets in a spec (shells expand into several machines when built). */
export const SHELL_ID = 'StationShell';

/** The library's op phases, in the order a unit meets them. */
export const OP_PHASES = Object.freeze(['prepare', 'intake', 'process', 'output']);

const DEGREES = Math.PI / 180;

export const isLibraryStation = (spec) => Boolean(spec?.build && spec.equipment?.some((item) => item.kind === 'library'));

const libraryEquipment = (spec) => spec.equipment.filter((item) => item.kind === 'library' && item.component);

/** The station in the library's format: build.station + shell + equipment + ops. */
export function stationIr(spec) {
  if (!isLibraryStation(spec)) throw new Error(`${spec?.meta?.id ?? 'spec'}: not a library station (no build section or no library equipment)`);
  const station = structuredClone(spec.build.station);
  const shell = libraryEquipment(spec).find((item) => item.component.shell);
  if (shell) station.shell = { type: shell.component.type, params: structuredClone(shell.component.params) };
  station.equipment = libraryEquipment(spec)
    .filter((item) => !item.component.shell)
    .map((item) => {
      const { type, params, rotationY, beltHeight } = item.component;
      return {
        id: item.id,
        type,
        params: structuredClone(params),
        position: [...item.position],
        rotationY: rotationY ?? (item.yaw ?? 0) * DEGREES,
        ...(beltHeight !== undefined ? { beltHeight } : {}),
      };
    });
  const ops = spec.process.ops ?? { process: [] };
  OP_PHASES.forEach((phase) => {
    if (ops[phase]) station[phase] = structuredClone(ops[phase]);
  });
  return station;
}

/** The library product a spec's units are (products[0].library). */
export function productIr(spec) {
  const library = spec.products.find((product) => product.library)?.library;
  if (!library) throw new Error(`${spec.meta.id}: no product has a library entry`);
  return structuredClone(library);
}

/** A station built alone: a line of one station, with the line settings the spec carries. */
export function standaloneFactory(spec) {
  const station = stationIr(spec);
  const line = { id: station.id, title: spec.meta.name.slice(0, 60), ...structuredClone(spec.build.line ?? {}) };
  return { version: IR_VERSION, line, product: productIr(spec), stations: [station], graph: { edges: [] } };
}

/**
 * The whole line in the library's format.
 * @param {object} lineSpec        line.spec.json
 * @param {object} specsByFolder   { folder: spec.json } for every station the line spec lists
 */
export function lineFactory(lineSpec, specsByFolder) {
  const stations = lineSpec.stations.map(({ id, folder }) => {
    const spec = specsByFolder[folder];
    if (!spec) throw new Error(`line ${lineSpec.meta.id}: no spec.json in ${folder}/`);
    const station = stationIr(spec);
    if (station.id !== id) throw new Error(`line ${lineSpec.meta.id}: ${folder}/spec.json is station "${station.id}", the line spec says "${id}"`);
    return station;
  });
  return {
    version: IR_VERSION,
    line: structuredClone(lineSpec.line),
    product: structuredClone(lineSpec.product),
    stations,
    graph: { edges: structuredClone(lineSpec.edges) },
  };
}
