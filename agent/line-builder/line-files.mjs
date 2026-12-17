/*
 * The line's own folder, written by the program, not by an agent (D40 point 2, step 1.4 of the line
 * builder): once the product and every station of a line are built, this writes
 *
 *   src/station/generated/<line>/line/manifest.js   the line's scene: the kit's ProductionLine with
 *                                                    the stations the builder wrote, their ports and
 *                                                    footprints, the layout, the belt and the run
 *                                                    size, all taken from the approved specs
 *   src/station/generated/<line>/line/line.json     the numbers the simulation model needs (#47):
 *                                                    each station's place and cycle, each belt's
 *                                                    length, capacity and travel time
 *   src/station/generated/<line>/line/line-spec.json  the approved line spec, and line/stations/<code>.json
 *                                                    each station's approved spec (written first, before
 *                                                    the product step: the product builder names its
 *                                                    parts from them, each station builder reads the
 *                                                    others'; both are mounted read-only)
 *
 * The manifest looks like the hand-written example line's (src/station/examples/line-demo/line/
 * manifest.js): only the numbers differ. The numbers come from the specs, which the builder must
 * build exactly (handbook section 14.1), so the line never reads them from the stations' code.
 *
 *   lineSlug(lineSpec, model, taken)     → { slug, tag }   the line's folder name, e.g. toy-car-line-sonnet
 *   stationFolder(code)                  → 'st1'           a station's folder inside the line
 *   stationId(slug, code)                → 'toy-car-line-sonnet-st1'   its manifest id
 *   findStationClass(folder)             → { file, className } of the StationController the builder wrote
 *   lineManifestSource(options)          → the manifest's text
 *   lineData(lineSpec, stationSpecs)     → line.json
 *   expectedRunSeconds(lineSpec, stationSpecs)  how long the run may take before the line check fails
 *   changedBelt(files, belt)             → the manifest and line.json of a built line with another width or
 *                                          other colours of its belts (the part editor)
 *   writeLineSpec(lineFolder, lineSpec, stationSpecs)  writes line-spec.json and stations/ (first)
 *   writeLineFiles(lineFolder, options)  writes manifest.js and line.json (last)
 *
 * Used by agent/server/pipeline.mjs (the line build, step 1.4). Tested in line-files.test.mjs.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { layoutLine } from '../../src/station/kit/LineLayout.js';
import { trapezoidDuration } from '../../src/station/kit/Motion.js';
import { footprintBox, layoutOptions, layoutStations } from '../../src/spec/validateLineSpec.js';

/** The belt's acceleration ramp (s), as ProductionLine's default. */
const BELT_RAMP = 0.3;

/** The line's folder name: <line id>-<model>, with a number added when that folder is taken. */
export function lineSlug(lineSpec, model, taken = () => false) {
  const base = `${lineSpec.meta.id}-${model}`;
  if (!taken(base)) return { slug: base, tag: '' };
  for (let tag = 2; tag < 100; tag += 1) {
    if (!taken(`${base}-${tag}`)) return { slug: `${base}-${tag}`, tag: String(tag) };
  }
  throw new Error(`Too many builds of the line ${lineSpec.meta.id} already exist in src/station/generated/.`);
}

/** A station's folder inside its line: its code in lower case ('ST1' → 'st1'). */
export const stationFolder = (code) => String(code).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** A station's manifest id: the line's folder name and the station's folder. */
export const stationId = (slug, code) => `${slug}-${stationFolder(code)}`;

/**
 * The station class the builder wrote: the file in the station's folder with an exported class
 * that extends the kit's StationController (handbook section 3, `<Name>Station.js`). Null when
 * there is none.
 */
export function findStationClass(folder) {
  if (!existsSync(folder)) return null;
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.js') && !name.endsWith('.test.js')).sort()) {
    const match = readFileSync(path.join(folder, file), 'utf8').match(/^export\s+class\s+(\w+)\s+extends\s+StationController\b/m);
    if (match) return { file, className: match[1] };
  }
  return null;
}

/** A station's cycle in seconds: its unit interval (kpis), else its simulation phases, else null. */
export function cycleSeconds(spec) {
  const interval = spec?.kpis?.find((kpi) => kpi.id === 'unitInterval')?.target;
  if (Number.isFinite(interval) && interval > 0) return interval;
  const phases = spec?.simulation?.phases ?? [];
  const total = phases.reduce((sum, phase) => sum + (Number(phase.typical) || 0), 0);
  return total > 0 ? total : null;
}

const round = (value, digits = 3) => Number(value.toFixed(digits));

/** The layout of the line, as the line will run it (the same layoutLine() the kit's ProductionLine calls). */
export function lineLayout(lineSpec, stationSpecs) {
  return layoutLine(layoutStations(lineSpec, stationSpecs), layoutOptions(lineSpec));
}

/**
 * line.json, for the simulation model (D11, #47): where each station stands and its cycle, and
 * each belt between two stations with its length, its capacity (the buffer: how many products fit
 * at the belt's pitch) and its empty travel time. The numbers are the ones ProductionLine uses.
 */
export function lineData(lineSpec, stationSpecs, { slug = null } = {}) {
  const layout = lineLayout(lineSpec, stationSpecs);
  const { belt } = lineSpec;
  return {
    format: 'twingen-line',
    formatVersion: 1,
    line: slug ?? lineSpec.meta.id,
    name: lineSpec.meta.name,
    template: lineSpec.layout.template,
    runSize: lineSpec.runSize,
    product: { id: lineSpec.product.id, stages: lineSpec.product.stages.map((entry) => entry.stage) },
    belt: { height: belt.height, width: belt.width, speed: belt.speed, pitch: belt.pitch },
    stations: lineSpec.stations.map((entry, i) => ({
      id: entry.id,
      code: entry.code,
      name: entry.name,
      takes: entry.takes,
      gives: entry.gives,
      position: layout.stations[i]?.position.map((value) => round(value)) ?? null,
      headingDeg: layout.stations[i] ? round((layout.stations[i].heading * 180) / Math.PI, 1) : null,
      cycleSeconds: cycleSeconds(stationSpecs[entry.id]),
    })),
    belts: layout.joins.map((join, i) => ({
      from: lineSpec.stations[i].id,
      to: lineSpec.stations[i + 1].id,
      length: round(join.travel.length),
      capacity: Math.max(1, Math.floor(join.travel.length / belt.pitch + 1e-9)),
      travelSeconds: round(trapezoidDuration(join.travel.length, belt.speed, BELT_RAMP), 2),
    })),
    bounds: layout.bounds ? Object.fromEntries(Object.entries(layout.bounds).map(([key, value]) => [key, round(value)])) : null,
    problems: layout.problems,
    expectedRunSeconds: expectedRunSeconds(lineSpec, stationSpecs),
  };
}

/**
 * How long the whole run may take, in simulated seconds, before the line check says it doesn't
 * finish: the first unit through every station and belt, then the rest at the slowest station's
 * pace, with half as much again for slack, plus 30 s.
 */
export function expectedRunSeconds(lineSpec, stationSpecs) {
  const cycles = lineSpec.stations.map((entry) => cycleSeconds(stationSpecs[entry.id]) ?? 30);
  let travel;
  try {
    travel = lineLayout(lineSpec, stationSpecs).joins.reduce((sum, join) => sum + trapezoidDuration(join.travel.length, lineSpec.belt.speed, BELT_RAMP), 0);
  } catch {
    travel = lineSpec.stations.length * 10;
  }
  const first = cycles.reduce((sum, value) => sum + value, 0) + travel;
  const rest = (Math.max(1, lineSpec.runSize) - 1) * Math.max(...cycles);
  return Math.ceil(((first + rest) * 1.5 + 30) / 10) * 10;
}

const js = (value) => JSON.stringify(value);

/** The belts between the stations, as the manifest's one line about them. */
const beltSource = ({ width, speed, pitch, looks }) => `      belt: { width: ${js(width)}, speed: ${js(speed)}, pitch: ${js(pitch)}${looks ? `, looks: ${js(looks)}` : ''} },`;
const BELT_LINE = /^ {6}belt: \{.*\},$/gm;

/**
 * The line's own two files with other belts between its stations: { manifest, data }, as texts.
 * Only what is said about the belts changes, so an edited line keeps its name.
 */
export function changedBelt({ manifest, data }, belt) {
  if (manifest.match(BELT_LINE)?.length !== 1) throw new Error("the line's manifest doesn't say what its belts are like");
  const parsed = JSON.parse(data);
  parsed.belt.width = belt.width;
  return { manifest: manifest.replace(BELT_LINE, () => beltSource(belt)), data: `${JSON.stringify(parsed, null, 2)}\n` };
}

/**
 * The line's manifest.js. `stations`: in line order, [{ code, name, folder, file, className, spec }],
 * `folder` being the station's folder inside the line and `file`/`className` what findStationClass
 * found there.
 */
export function lineManifestSource({ slug, lineSpec, stations }) {
  const names = stations.map((station) => `${station.code} ${station.name}`);
  const imports = stations.map((station) => `import('../${station.folder}/${station.file}')`);
  const entries = stations.map((station, i) => {
    const ports = station.spec.layout.ports;
    const footprint = footprintBox(station.spec.layout.footprint);
    return [
      '      {',
      `        id: ${js(station.code)},`,
      `        name: STATIONS[${i}],`,
      `        Station: modules[${i}].${station.className},`,
      `        ports: { input: { at: ${js(ports.input.at)}, edge: ${js(ports.input.edge)} }, output: { at: ${js(ports.output.at)}, edge: ${js(ports.output.edge)} } },`,
      `        footprint: { center: ${js(footprint.center)}, size: ${js(footprint.size)} },`,
      '      },',
    ].join('\n');
  });
  const layout = layoutOptions(lineSpec);
  const type = `Generated line: ${stations.length} station${stations.length === 1 ? '' : 's'} joined by the kit (${lineSpec.layout.template})`;
  return `import { defineStation } from '../../../kit/StationManifest.js';
import { lineFields } from '../../../kit/Line.js';

// Written by the program from the approved line spec (line-spec.json beside this file) and the
// stations' approved specs, after the builder built the product and every station (step 1.4 of the
// line builder, agent/line-builder/line-files.mjs). Don't edit it by hand: a new build writes it again.
const STATIONS = ${js(names)};

export default defineStation({
  id: ${js(slug)},
  name: ${js(lineSpec.meta.name)},
  type: ${js(type)},
  description: ${js(lineSpec.meta.summary)},
  async create({ scene, renderer, cameraManager, controls }) {
    const [{ ProductionLine, lineRuntime }, product, ...modules] = await Promise.all([
      import('../../../kit/Line.js'),
      import('../product/index.js'),
      ${imports.join(',\n      ')},
    ]);
    const line = new ProductionLine({
      scene,
      renderer,
      name: ${js(lineSpec.meta.name)},
      stations: [
${entries.join('\n')}
      ],
      layout: ${js(layout)},
      product: { create: product.createProduct, stage: ${js(lineSpec.stations[0].takes)} },
      runSize: ${js(lineSpec.runSize)},
${beltSource(lineSpec.belt)}
    });
    return lineRuntime(line, { cameraManager, controls });
  },
  fields: lineFields(STATIONS),
});
`;
}

/**
 * Writes line/manifest.js and line/line.json into the line's folder. Each station's folder must
 * hold its StationController (the builder's `<Name>Station.js`); a station without one is named in
 * the error, and nothing is written.
 */
export function writeLineFiles(lineFolder, { slug, lineSpec, stationSpecs }) {
  const stations = lineSpec.stations.map((entry) => {
    const folder = stationFolder(entry.code);
    const found = findStationClass(path.join(lineFolder, folder));
    return { code: entry.code, name: entry.name, folder, spec: stationSpecs[entry.id], ...found, found: Boolean(found) };
  });
  const missing = stations.filter((station) => !station.found);
  if (missing.length) throw new Error(`no station class (a class that extends StationController) in ${missing.map((station) => `${station.folder}/`).join(', ')}`);
  const out = path.join(lineFolder, 'line');
  mkdirSync(out, { recursive: true });
  const data = lineData(lineSpec, stationSpecs, { slug });
  writeFileSync(path.join(out, 'manifest.js'), lineManifestSource({ slug, lineSpec, stations }));
  writeFileSync(path.join(out, 'line.json'), `${JSON.stringify(data, null, 2)}\n`);
  return { manifest: path.join(out, 'manifest.js'), data };
}

/**
 * The approved line spec into line/line-spec.json, and each station's approved spec into
 * line/stations/<code>.json (st1.json, …), before the product step.
 */
export function writeLineSpec(lineFolder, lineSpec, stationSpecs = {}) {
  const out = path.join(lineFolder, 'line');
  mkdirSync(path.join(out, 'stations'), { recursive: true });
  writeFileSync(path.join(out, 'line-spec.json'), `${JSON.stringify(lineSpec, null, 2)}\n`);
  lineSpec.stations.forEach((entry) => {
    if (stationSpecs[entry.id]) writeFileSync(path.join(out, 'stations', `${stationFolder(entry.code)}.json`), `${JSON.stringify(stationSpecs[entry.id], null, 2)}\n`);
  });
}
