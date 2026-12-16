/*
 * The numbers a line's simulation model reads (simulation crew, #47; sim/FORMAT.md): params.json,
 * format twinsim-params v1, written by plain code from what the line builder already wrote:
 *
 *   src/station/generated/<line>/line/line.json        the run size, the belt, each belt's length
 *                                                       and capacity (ProductionLine.buffers)
 *   src/station/generated/<line>/line/stations/<st>.json  each station's approved spec: its
 *                                                       `simulation` section (resources, phases,
 *                                                       breakdowns, scrapRate)
 *
 * A model never types a number of its own, so a what-if (the analyst) or the optimizer (#49)
 * changes params.json, never model.py.
 *
 * It also writes the line's shift settings (`operations`) and money rates (`economics`), with
 * defaults marked `assumed: true` until the user sets them (sim/FORMAT.md, sim/KPIS.md): an
 * 8-hour shift with a 30-minute break, a target of 85 % of what the bottleneck could make (the
 * usual world-class OEE), and
 * one investment, a second machine at the bottleneck.
 *
 *   loadLine(lineFolder)                  → { lineJson, lineSpec, stationSpecs } read from disk
 *   buildParams({ lineJson, stationSpecs }) → params.json (an object)
 *   lineParams(slug)                      → params.json for src/station/generated/<slug>/
 *   applyOverrides(params, overrides)     → a copy with { '/json/pointer': value } applied
 *
 * Belt times follow the 3D line (src/station/kit/Line.js): a unit rides at `belt.speed` from the
 * moment it goes on (no ramp, ProductionLine.advanceBelt), and the next one may go on once the
 * last one has moved one `pitch`. line.json's own travelSeconds adds the 0.3 s ramp the belt
 * doesn't have, so it isn't used here.
 *
 * Tested in params.test.mjs; `npm run sim` uses it (scripts/sim.mjs).
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stationFolder } from '../line-builder/line-files.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '../..');
export const GENERATED = path.join(REPO, 'src/station/generated');

export const PARAMS_FORMAT = 'twinsim-params';
export const PARAMS_VERSION = 1;
const PHASES = ['intake', 'work', 'output'];

/** How much longer than the line's expected run the model may run before it stops (horizon). */
export const HORIZON_FACTOR = 10;

const round = (value, digits = 6) => Number(value.toFixed(digits));
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** The line builder's files for one line folder (src/station/generated/<line>). */
export function loadLine(lineFolder) {
  const lineDir = path.join(lineFolder, 'line');
  const lineFile = path.join(lineDir, 'line.json');
  if (!existsSync(lineFile)) throw new Error(`${path.relative(REPO, lineFolder)} has no line/line.json: build the line first.`);
  const lineJson = readJson(lineFile);
  const specFile = path.join(lineDir, 'line-spec.json');
  const lineSpec = existsSync(specFile) ? readJson(specFile) : null;
  const stationSpecs = Object.fromEntries(lineJson.stations.map((station) => {
    const file = path.join(lineDir, 'stations', `${stationFolder(station.code)}.json`);
    if (!existsSync(file)) throw new Error(`${path.relative(REPO, file)} is missing: the line's approved station specs are written before its build.`);
    return [station.id, readJson(file)];
  }));
  return { lineJson, lineSpec, stationSpecs };
}

/**
 * Which phase each of a station's step states belongs to, from its spec's process steps
 * (`{ INFEED: 'intake', DRILLING: 'work', … }`). The 3D log player and recorder read a running
 * step's phase from its state. A state used in two phases says nothing, so it is left out.
 */
export function stateToPhase(spec) {
  const seen = new Map();
  (spec?.process?.steps ?? []).forEach(({ state, phase }) => {
    if (!state || !PHASES.includes(phase)) return;
    seen.set(state, seen.has(state) && seen.get(state) !== phase ? null : phase);
  });
  return Object.fromEntries([...seen].filter(([, phase]) => phase));
}

/** The shift settings a line starts with (operations in params.json). */
export const DEFAULT_SHIFT = Object.freeze({ lengthHours: 8, breaks: [{ name: 'Break', afterHours: 4, minutes: 30 }] });
export const DEFAULT_RATES = Object.freeze({ currency: 'EUR', marginPerUnit: 5, scrapCostPerUnit: 2, downtimeCostPerHour: 200, machinePrice: 20000 });
/** The default target: world-class OEE (85 %) of what the bottleneck could make in the planned time. */
export const TARGET_SHARE = 0.85;

/** A station's ideal seconds per unit: its typical phases ÷ the capacity of its machine (sim/KPIS.md). */
export function idealCycle(station) {
  const phases = PHASES.map((phase) => station.phases[phase]).filter(Boolean);
  if (!phases.length) return 0;
  const capacity = station.resources[phases[0].resource]?.capacity ?? 1;
  return round(phases.reduce((sum, phase) => sum + phase.typical, 0) / Math.max(1, capacity));
}

/** Planned production seconds of a shift: its length without its breaks. */
export function plannedSeconds(shift) {
  return shift.lengthHours * 3600 - (shift.breaks ?? []).reduce((sum, item) => sum + item.minutes * 60, 0);
}

/** The shift settings: one shift, its breaks, the target (assumed until the user sets them). */
function operationsFor(stations) {
  const shift = structuredClone(DEFAULT_SHIFT);
  const slowest = Math.max(...stations.map(idealCycle));
  const perShift = slowest > 0 ? Math.floor((plannedSeconds(shift) / slowest) * TARGET_SHARE) : null;
  return { shift, shiftsPerWeek: 10, start: 'empty', warmupHours: 1, target: { perShift, assumed: true }, assumed: true };
}

/** The money rates and the investments the what-ifs can price (assumed until the user sets them). */
function economicsFor(stations) {
  const index = stations.reduce((best, station, i) => (idealCycle(station) > idealCycle(stations[best]) ? i : best), 0);
  const bottleneck = stations[index];
  const set = Object.fromEntries(Object.entries(bottleneck.resources).map(([id, resource]) => [`/stations/${index}/resources/${id}/capacity`, resource.capacity + 1]));
  const capacity = Math.max(...Object.values(bottleneck.resources).map((resource) => resource.capacity));
  const { machinePrice, ...rates } = DEFAULT_RATES;
  return {
    ...rates,
    investments: [{
      id: `${capacity === 1 ? 'second' : 'extra'}-${bottleneck.code.toLowerCase()}`,
      name: `${capacity === 1 ? 'Second' : 'Extra'} ${bottleneck.label} machine`,
      price: machinePrice,
      set,
    }],
    assumed: true,
  };
}

/** One station of params.json, from its line.json entry and its approved spec. */
function stationParams(entry, spec) {
  const simulation = spec?.simulation;
  if (!simulation) throw new Error(`${entry.id}: its spec has no simulation section`);
  const resources = Object.fromEntries(simulation.resources.map((resource) => [resource.id, { capacity: resource.capacity, equipment: resource.equipment }]));
  const phases = {};
  PHASES.forEach((phase) => {
    const found = simulation.phases.find((item) => item.phase === phase);
    if (found) phases[phase] = { resource: found.resource, distribution: found.distribution, min: found.min, typical: found.typical, max: found.max };
  });
  return {
    id: entry.id,
    code: entry.code,
    name: entry.name,
    // What the 3D line shows for this station ('ST1 Drill axle holes'): the waiting text below uses it.
    label: `${entry.code} ${entry.name}`,
    takes: entry.takes,
    gives: entry.gives,
    resources,
    phases,
    breakdowns: simulation.breakdowns.map(({ resource, name, mtbf, mttr }) => ({ resource, name, mtbf, mttr })),
    scrapRate: simulation.scrapRate ?? 0,
    stateToPhase: stateToPhase(spec),
  };
}

/** params.json for a line, from its line.json and its stations' approved specs (by station id). */
export function buildParams({ lineJson, stationSpecs }) {
  const { belt } = lineJson;
  const stations = lineJson.stations.map((entry) => stationParams(entry, stationSpecs[entry.id]));
  const label = Object.fromEntries(stations.map((station) => [station.id, station.label]));
  const expected = Number(lineJson.expectedRunSeconds) || 0;
  return {
    format: PARAMS_FORMAT,
    formatVersion: PARAMS_VERSION,
    line: lineJson.line,
    name: lineJson.name,
    runSize: lineJson.runSize,
    horizon: expected > 0 ? expected * HORIZON_FACTOR : 36000,
    options: { variability: true, breakdowns: true, scrap: true },
    operations: operationsFor(stations),
    economics: economicsFor(stations),
    product: lineJson.product,
    belt: { speed: belt.speed, pitch: belt.pitch, width: belt.width, height: belt.height },
    stations,
    belts: (lineJson.belts ?? []).map((item, index) => ({
      id: `belt-${index + 1}`,
      from: item.from,
      to: item.to,
      length: item.length,
      capacity: item.capacity,
      travelSeconds: round(item.length / belt.speed, 4),
      spacingSeconds: round(belt.pitch / belt.speed, 4),
      // The text the next station shows while it waits for this belt, as in the 3D line.
      waiting: `Waiting for ${label[item.from]}`,
    })),
    sources: {
      lineJson: `src/station/generated/${lineJson.line}/line/line.json`,
      stationSpecs: lineJson.stations.map((station) => `src/station/generated/${lineJson.line}/line/stations/${stationFolder(station.code)}.json`),
    },
  };
}

/** params.json for one generated line, by its folder name (e.g. 'toy-car-line-sonnet'). */
export function lineParams(slug) {
  return buildParams(loadLine(path.join(GENERATED, slug)));
}

/** A copy of params with each { '/json/pointer': value } set; the pointer must name something that exists. */
export function applyOverrides(params, overrides = {}) {
  const copy = structuredClone(params);
  Object.entries(overrides).forEach(([pointer, value]) => {
    if (!pointer.startsWith('/')) throw new Error(`'${pointer}' is not a JSON pointer (it must start with /)`);
    const keys = pointer.slice(1).split('/').map((key) => key.replace(/~1/g, '/').replace(/~0/g, '~'));
    let node = copy;
    keys.slice(0, -1).forEach((key) => {
      if (node == null || !(key in node)) throw new Error(`'${pointer}' names nothing in params.json`);
      node = node[key];
    });
    const last = keys.at(-1);
    if (node == null || !(last in node)) throw new Error(`'${pointer}' names nothing in params.json`);
    node[last] = value;
  });
  return copy;
}
