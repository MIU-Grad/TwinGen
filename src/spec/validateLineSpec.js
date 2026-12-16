import Ajv2020 from 'ajv/dist/2020.js';
import schema from './line-spec.schema.json';
import { resolvePointer } from './validateSpec.js';
import { LINE_TEMPLATES, layoutLine } from '../station/kit/LineLayout.js';

/*
 * Checks a line spec (line-spec.schema.json; D40, docs/STATION_BUILDER_AGENT.md section 26) in
 * three layers, in the style of validateSpec.js:
 *   1. its shape, against the schema;
 *   2. the chain: every station takes the stage the one before it gives, starting from the
 *      product's first stage, so the product can travel the whole line;
 *   3. given the line's station specs, that they fit the line: each spec names this line and its
 *      place in it, works on the line's product at the right stages, points at its real
 *      neighbours, has its belt and ports at the line's belt height, and the stations laid out
 *      by the template (layoutLine() of src/station/kit/LineLayout.js) neither overlap nor
 *      leave the floor.
 *
 *   validateLineSpec(line, { stations }) → { valid, errors: [{ path, message }], warnings: [...] }
 *
 *   stations   optional: { [station id]: station spec }. Without it only layers 1 and 2 run
 *              (the spec writer writes the line spec before the station specs).
 *
 * `path` is a JSON Pointer into the line spec. Each station spec is still checked on its own by
 * validateSpec(); layer 3 reads only the fields that join it to the line, and is careful with
 * specs that are not finished yet. Plain code, no three.js: it runs in Node and in the browser.
 */

const ajv = new Ajv2020({ allErrors: true, allowUnionTypes: true, strict: true, strictRequired: false });
const checkShape = ajv.compile(schema);

/** Metres two heights may differ by and still count as one belt height (Line.js allows 5 mm). */
const HEIGHT_SLACK = 0.005;

export const LINE_SPEC_SCHEMA = schema;

export function validateLineSpec(line, { stations = null } = {}) {
  const errors = [];
  const warnings = [];
  if (!checkShape(line)) {
    checkShape.errors.forEach((error) => errors.push({ path: error.instancePath, message: describeSchemaError(error) }));
    // The later layers assume the shape is right; with shape errors they would only add noise.
    return { valid: false, errors, warnings };
  }
  const report = {
    error: (path, message) => errors.push({ path, message }),
    warn: (path, message) => warnings.push({ path, message }),
  };
  checkIds(line, report);
  checkChain(line, report);
  checkTemplate(line, report);
  checkAssumptions(line, report);
  if (stations) {
    checkStationSpecs(line, stations, report);
    // The layout needs every station's footprint and ports, so it runs only once all are there.
    if (line.stations.every((station) => stations[station.id])) checkLayout(line, stations, report);
  }
  return { valid: errors.length === 0, errors, warnings };
}

function describeSchemaError(error) {
  const { keyword, params, message } = error;
  if (keyword === 'additionalProperties') return `unknown field '${params.additionalProperty}'`;
  if (keyword === 'required') return `missing '${params.missingProperty}'`;
  if (keyword === 'enum') return `must be one of: ${params.allowedValues.join(', ')}`;
  if (keyword === 'const') return `must be ${JSON.stringify(params.allowedValue)}`;
  return message;
}

// ---- Layer 2: ids and the chain of stages --------------------------------------------------------

function checkIds(line, { error }) {
  const seen = { id: new Map(), code: new Map() };
  line.stations.forEach((station, i) => {
    ['id', 'code'].forEach((key) => {
      if (seen[key].has(station[key])) error(`/stations/${i}/${key}`, `'${station[key]}' is also station ${seen[key].get(station[key]) + 1}'s ${key}; every station needs its own`);
      else seen[key].set(station[key], i);
    });
  });
  const stages = new Set();
  line.product.stages.forEach(({ stage }, i) => {
    if (stages.has(stage)) error(`/product/stages/${i}/stage`, `stage '${stage}' appears twice`);
    stages.add(stage);
  });
}

/**
 * The product must be able to travel the whole line: the first station takes the first stage,
 * each station takes what the one before it gives, and no station hands on an earlier stage than
 * it took (a station that only checks gives the same stage it takes).
 */
function checkChain(line, { error, warn }) {
  const order = line.product.stages.map((entry) => entry.stage);
  const first = order[0];
  line.stations.forEach((station, i) => {
    const at = `/stations/${i}`;
    ['takes', 'gives'].forEach((key) => {
      if (!order.includes(station[key])) error(`${at}/${key}`, `'${station[key]}' is not one of the product's stages (${order.join(', ')})`);
    });
    if (order.indexOf(station.gives) < order.indexOf(station.takes)) error(`${at}/gives`, `${station.code} gives '${station.gives}', an earlier stage than the '${station.takes}' it takes`);
    if (i === 0 && station.takes !== first) error(`${at}/takes`, `the first station must take the product's first stage, '${first}' (it takes '${station.takes}')`);
    if (i > 0) {
      const before = line.stations[i - 1];
      if (station.takes !== before.gives) error(`${at}/takes`, `${station.code} takes '${station.takes}', but ${before.code} before it gives '${before.gives}'`);
    }
  });
  const last = line.stations.at(-1);
  if (last && last.gives !== order.at(-1)) warn(`/stations/${line.stations.length - 1}/gives`, `the last station gives '${last.gives}', not the product's last stage '${order.at(-1)}': the later stages are never reached`);
}

function checkTemplate(line, { error }) {
  const { template, turnAfter } = line.layout;
  const count = line.stations.length;
  if (!LINE_TEMPLATES.includes(template)) return; // the schema has already said so
  if (template === 'straight') return;
  if (count < 2) error('/layout/template', `an ${template} line needs at least two stations (this line has ${count}); use straight`);
  else if (turnAfter !== undefined && turnAfter > count - 2) error('/layout/turnAfter', `the turn must come after one of stations 1 to ${count - 1} (0 to ${count - 2}); it is ${turnAfter}`);
}

function checkAssumptions(line, { error }) {
  line.assumptions.forEach((assumption, a) => assumption.refs.forEach((ref, r) => {
    if (resolvePointer(line, ref) === undefined) error(`/assumptions/${a}/refs/${r}`, `'${ref}' points at nothing`);
  }));
}

// ---- Layer 3: the station specs fit the line ------------------------------------------------------

function checkStationSpecs(line, stations, { error }) {
  const beltHeight = line.belt.height;
  line.stations.forEach((entry, i) => {
    const at = `/stations/${i}`;
    const spec = stations[entry.id];
    if (!spec) return error(at, `${entry.code} (${entry.id}) has no station spec yet`);
    const name = `${entry.code}'s spec`;

    // Its place in this line.
    if (spec.meta?.id !== entry.id) error(`${at}/id`, `${name} has meta.id '${spec.meta?.id}', not '${entry.id}'`);
    const place = spec.meta?.line;
    if (!place || place.id !== line.meta.id || place.order !== i + 1) {
      error(at, `${name} must have meta.line = { id: '${line.meta.id}', order: ${i + 1} } (it has ${place ? `{ id: '${place.id}', order: ${place.order} }` : 'none'})`);
    }

    // The line's product, at the stages the line gives this station.
    const product = (spec.products ?? []).find((candidate) => candidate.id === line.product.id);
    if (!product) error(at, `${name} has no product '${line.product.id}' (the line's product)`);
    else {
      if (product.arrives?.stage !== entry.takes) error(`${at}/takes`, `${name} has the product arrive at stage '${product.arrives?.stage}', but the line gives it '${entry.takes}'`);
      if (product.leaves?.stage !== entry.gives) error(`${at}/gives`, `${name} has the product leave at stage '${product.leaves?.stage}', but the line expects '${entry.gives}'`);
      if (product.madeHere) error(at, `${name} makes the product itself (madeHere), but in a line it arrives from the line`);
    }

    // Its neighbours are the stations before and after it in this line.
    const before = line.stations[i - 1] ?? null;
    const after = line.stations[i + 1] ?? null;
    const neighbour = (side, expected, stage) => {
      const actual = spec.connections?.[side] ?? null;
      if (!expected && actual) error(at, `${name} has connections.${side} '${actual.station}', but it is the ${side === 'upstream' ? 'first' : 'last'} station of the line (null)`);
      if (expected && actual?.station !== expected.id) error(at, `${name} must have connections.${side}.station '${expected.id}' (${expected.code}); it has ${actual ? `'${actual.station}'` : 'none'}`);
      if (expected && actual && actual.stage !== stage) error(at, `${name}'s connections.${side}.stage is '${actual.stage}'; the product crosses there at '${stage}'`);
    };
    neighbour('upstream', before, entry.takes);
    neighbour('downstream', after, entry.gives);

    // One belt height for the whole line: the interface and both ports.
    const heights = [
      ['connections.interface.height', spec.connections?.interface?.height],
      ['layout.ports.input.at', spec.layout?.ports?.input?.at?.[1]],
      ['layout.ports.output.at', spec.layout?.ports?.output?.at?.[1]],
    ];
    heights.forEach(([field, height]) => {
      if (typeof height === 'number' && Math.abs(height - beltHeight) > HEIGHT_SLACK) error(at, `${name}'s ${field} is at ${height} m; the line's belts are at ${beltHeight} m`);
    });
  });
}

/** A footprint of any shape (station-spec.schema.json) as the box layoutLine() places. */
export function footprintBox(footprint) {
  if (footprint?.shape === 'rectangle') return { center: footprint.center, size: footprint.size };
  if (footprint?.shape === 'circle') return { center: footprint.center, size: [2 * footprint.radius, 2 * footprint.radius] };
  if (footprint?.shape === 'polygon') {
    const xs = footprint.points.map((point) => point[0]);
    const zs = footprint.points.map((point) => point[1]);
    const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    return { center: [(minX + maxX) / 2, (minZ + maxZ) / 2], size: [maxX - minX, maxZ - minZ] };
  }
  return null;
}

/** The line's stations as layoutLine() takes them: { footprint, input, output } in station frames. */
export function layoutStations(line, stations) {
  return line.stations.map((entry) => {
    const spec = stations[entry.id];
    return { footprint: footprintBox(spec.layout?.footprint), input: spec.layout?.ports?.input, output: spec.layout?.ports?.output };
  });
}

/** The layout options of a line spec, as layoutLine() takes them. */
export function layoutOptions(line) {
  const { template, gap, radius, aisle, turnAfter } = line.layout;
  return { template, gap, radius, aisle, ...(turnAfter === undefined ? {} : { turnAfter }) };
}

/**
 * Lays the stations out by the template (the same code the line runs) and reports what the
 * layout itself finds (overlaps, a station that can't be placed) and whether the line fits the
 * floor. The spec writer gets these back as problems to repair, so a bad layout is fixed in the
 * spec, never built.
 */
function checkLayout(line, stations, { error }) {
  const placed = layoutStations(line, stations);
  const missing = line.stations.filter((entry, i) => !placed[i].footprint || !placed[i].input || !placed[i].output);
  if (missing.length) return error('/layout', `can't lay the line out: ${missing.map((entry) => entry.code).join(', ')} ${missing.length === 1 ? 'has' : 'have'} no footprint or ports yet`);
  const result = layoutLine(placed, layoutOptions(line));
  result.problems.forEach((problem) => error('/layout', `the ${line.layout.template} layout doesn't work: ${problem}`));
  if (!result.bounds || !line.layout.floor) return;
  const size = [result.bounds.maxX - result.bounds.minX, result.bounds.maxZ - result.bounds.minZ].map((value) => Math.round(value * 100) / 100);
  const [length, depth] = line.layout.floor;
  if (size[0] > length || size[1] > depth) {
    error('/layout/floor', `the ${line.layout.template} line needs ${size[0]} × ${size[1]} m of floor, more than the ${length} × ${depth} m it has; try another template, smaller gaps or smaller stations`);
  }
}
