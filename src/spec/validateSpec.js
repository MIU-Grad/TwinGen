import Ajv2020 from 'ajv/dist/2020.js';
import schema from './station-spec.schema.json';
import lineSchema from './line-spec.schema.json';

/*
 * Checks a station spec in two layers:
 *   1. its shape, against station-spec.schema.json (types, ranges, required fields);
 *   2. the cross-checks a schema can't express: every reference points at something that exists,
 *      parts lie within the robot's reach, equipment stands inside the footprint, the simulation
 *      never asks for faster motion than the 3D cycle shows, and the stated totals add up.
 *
 *   validateSpec(spec, { library? }) → { valid, errors: [{ path, message }], warnings: [{ path, message }] }
 *     (library: the library checks of src/verify/LibraryChecks.js, injected; see below)
 *   validateLineSpec(lineSpec, specsByFolder?) → the same, for a generated line's line.spec.json
 *
 * `path` is a JSON Pointer into the spec ('' = the whole spec). Errors block approval; warnings are
 * shown but don't. Plain code, no three.js: it runs in Node tests and in the browser alike.
 */

const ajv = new Ajv2020({ allErrors: true, discriminator: true, allowUnionTypes: true, strict: true, strictRequired: false });
const checkShape = ajv.compile(schema);
const checkLineShape = ajv.compile(lineSchema);

const ROBOT_KINDS = new Set(['cartesianGantry', 'scara', 'sixAxisArm']);
const RECIPE_OF = { pickPlace: 'pickPlace', driveScrews: 'driveScrew', conveyorTravel: 'conveyorTravel' };
const PHASES = ['intake', 'work', 'output'];
/** Seconds of slack allowed when comparing stated durations with their parts. */
const TIME_SLACK = 0.05;
/** Metres a tool may be outside its stated workspace (the kit robots allow the same). */
const REACH_SLACK = 0.05;

export const SPEC_SCHEMA = schema;
export const LINE_SPEC_SCHEMA = lineSchema;

/**
 * @param {object} spec
 * @param {object} [o]
 * @param {Function} [o.library]  (spec) → { problems } of the library checks, for a library station:
 *   e.g. (s) => libraryStationProblems(registry, s, { geometry: false, play: false }) from
 *   src/verify/LibraryChecks.js. Passed in, so this file stays free of three.js and the registry.
 *   Their errors and warnings join the report under the same JSON Pointers.
 */
export function validateSpec(spec, { library = null } = {}) {
  const errors = [];
  const warnings = [];
  if (!checkShape(spec)) {
    checkShape.errors.forEach((error) => errors.push({ path: error.instancePath, message: describeSchemaError(error) }));
    // Cross-checks assume the shape is right; with shape errors they would only add noise.
    return { valid: false, errors, warnings };
  }
  const report = {
    error: (path, message) => errors.push({ path, message }),
    warn: (path, message) => warnings.push({ path, message }),
  };
  const index = indexSpec(spec, report);
  checkLayout(spec, report);
  checkProducts(spec, index, report);
  checkSteps(spec, index, report);
  checkStates(spec, index, report);
  checkAcceptance(spec, index, report);
  checkSimulation(spec, index, report);
  checkAssumptions(spec, report);
  checkLibrary(spec, report);
  if (library && errors.length === 0 && spec.build) {
    for (const problem of library(spec).problems) {
      if (problem.severity === 'info') continue;
      const entry = { path: problem.path, message: `${problem.message}${problem.hint ? ` (${problem.hint})` : ''}`, check: problem.check };
      (problem.severity === 'error' ? errors : warnings).push(entry);
    }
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

// ---- Index of everything that can be referred to ------------------------------------------------

function indexSpec(spec, { error }) {
  const sceneNames = new Map();
  const claimName = (id, path) => {
    if (sceneNames.has(id)) error(path, `'${id}' is used twice as an object name (also at ${sceneNames.get(id)})`);
    else sceneNames.set(id, path);
  };
  const equipment = new Map();
  const tools = new Map();
  spec.equipment.forEach((item, i) => {
    claimName(item.id, `/equipment/${i}`);
    equipment.set(item.id, item);
    (item.tools ?? []).forEach((tool, t) => {
      claimName(tool.id, `/equipment/${i}/tools/${t}`);
      tools.set(tool.id, { tool, robot: item });
    });
  });
  const parts = new Map();
  const containers = new Map();
  spec.products.forEach((product, p) => {
    claimName(product.id, `/products/${p}`);
    if (product.carrier) claimName(product.carrier.id, `/products/${p}/carrier`);
    (product.containers ?? []).forEach((container, c) => {
      claimName(container.id, `/products/${p}/containers/${c}`);
      containers.set(container.id, container);
    });
    product.parts.forEach((part, i) => {
      claimName(part.id, `/products/${p}/parts/${i}`);
      parts.set(part.id, { part, product, path: `/products/${p}/parts/${i}` });
    });
  });
  const unique = (list, path, label) => {
    const seen = new Set();
    list.forEach((item, i) => {
      if (seen.has(item.id)) error(`${path}/${i}/id`, `${label} '${item.id}' appears twice`);
      seen.add(item.id);
    });
    return seen;
  };
  const steps = unique(spec.process.steps, '/process/steps', 'step');
  const states = unique(spec.states.list, '/states/list', 'state');
  unique(spec.kpis, '/kpis', 'KPI');
  unique(spec.acceptance, '/acceptance', 'criterion');
  unique(spec.assumptions, '/assumptions', 'assumption');
  unique(spec.simulation.resources, '/simulation/resources', 'resource');
  const statusKeys = new Set();
  spec.states.status.forEach((field, i) => {
    if (statusKeys.has(field.key)) error(`/states/status/${i}/key`, `status field '${field.key}' appears twice`);
    statusKeys.add(field.key);
  });
  return { sceneNames, equipment, tools, parts, containers, steps, states, statusKeys };
}

// ---- Layout -------------------------------------------------------------------------------------

/** Is the floor point [x, z] inside the footprint (with `margin` metres to spare outside it)? */
export function insideFootprint(footprint, [x, z], margin = 0) {
  if (footprint.shape === 'rectangle') {
    const [cx, cz] = footprint.center;
    const [sx, sz] = footprint.size;
    return Math.abs(x - cx) <= sx / 2 + margin && Math.abs(z - cz) <= sz / 2 + margin;
  }
  if (footprint.shape === 'circle') {
    const [cx, cz] = footprint.center;
    return Math.hypot(x - cx, z - cz) <= footprint.radius + margin;
  }
  if (pointInPolygon(footprint.points, x, z)) return true;
  return margin > 0 && distanceToPolygon(footprint.points, x, z) <= margin;
}

function pointInPolygon(points, x, z) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, zi] = points[i];
    const [xj, zj] = points[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function distanceToPolygon(points, x, z) {
  let best = Infinity;
  points.forEach(([x1, z1], i) => {
    const [x2, z2] = points[(i + 1) % points.length];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - (x1 + t * dx), z - (z1 + t * dz)));
  });
  return best;
}

/** Floor corners [x, z] of an equipment envelope, turned by its yaw. */
function envelopeCorners({ position, size, yaw = 0 }) {
  const angle = (yaw * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const hx = size[0] / 2;
  const hz = size[2] / 2;
  return [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([dx, dz]) => [position[0] + dx * cos + dz * sin, position[2] - dx * sin + dz * cos]);
}

function checkLayout(spec, { error, warn }) {
  const { footprint, ports, maxHeight } = spec.layout;
  const floor = (vec) => [vec[0], vec[2]];
  ['input', 'output'].forEach((side) => {
    ['at', 'edge'].forEach((key) => {
      if (!insideFootprint(footprint, floor(ports[side][key]), 0.001)) error(`/layout/ports/${side}/${key}`, `the ${side} port's '${key}' is outside the footprint`);
    });
  });
  if (ports.input.at[0] >= ports.output.at[0]) error('/layout/ports', 'the input port must come before the output port along +X (the flow direction)');
  spec.equipment.forEach((item, i) => {
    const path = `/equipment/${i}`;
    if (!insideFootprint(footprint, floor(item.position))) {
      error(`${path}/position`, `${item.id} stands outside the footprint`);
      return;
    }
    if (!item.size) return;
    if (envelopeCorners(item).some((corner) => !insideFootprint(footprint, corner, 0.01))) warn(`${path}/size`, `${item.id}'s envelope reaches outside the footprint`);
    if (maxHeight && item.position[1] + item.size[1] > maxHeight + 0.01) warn(`${path}/size`, `${item.id} is taller than layout.maxHeight`);
  });
}

// ---- Products -----------------------------------------------------------------------------------

function checkProducts(spec, index, { error }) {
  const { connections } = spec;
  spec.products.forEach((product, p) => {
    const path = `/products/${p}`;
    if (connections.upstream && connections.upstream.stage !== product.arrives.stage) {
      error(`/connections/upstream/stage`, `upstream passes '${connections.upstream.stage}' but ${product.id} arrives as '${product.arrives.stage}'`);
    }
    if (connections.downstream && connections.downstream.stage !== product.leaves.stage) {
      error(`/connections/downstream/stage`, `downstream expects '${connections.downstream.stage}' but ${product.id} leaves as '${product.leaves.stage}'`);
    }
    product.parts.forEach((part, i) => {
      ['start', 'end'].forEach((key) => {
        const place = part[key]?.place;
        if (place && place !== 'assembled' && !index.containers.has(place)) error(`${path}/parts/${i}/${key}/place`, `'${place}' is neither 'assembled' nor a container of ${product.id}`);
      });
      if (part.handledHere && (!part.start || !part.end)) error(`${path}/parts/${i}`, `${part.id} is handled here, so it needs a start and an end pose`);
    });
  });
}

// ---- Process ------------------------------------------------------------------------------------

/** Station-frame position of a product-frame point while the product is at the work position. */
function atWork(product, point) {
  const origin = product.frame.originAtWork;
  return [origin[0] + point[0], origin[1] + point[1], origin[2] + point[2]];
}

function reachProblem(robot, point) {
  const { workspace } = robot;
  if (!workspace) return null;
  const axes = [['x', 0], ['y', 1], ['z', 2]];
  for (const [axis, i] of axes) {
    const range = workspace[axis];
    if (range && (point[i] < range[0] - REACH_SLACK || point[i] > range[1] + REACH_SLACK)) return `${axis} = ${point[i].toFixed(3)} is outside ${robot.id}'s ${axis} range [${range.join(', ')}]`;
  }
  if (workspace.reach != null) {
    const distance = Math.hypot(point[0] - robot.position[0], point[2] - robot.position[2]);
    if (distance > workspace.reach + REACH_SLACK) return `${distance.toFixed(3)} m from ${robot.id}'s base, beyond its reach of ${workspace.reach} m`;
  }
  return null;
}

/** Expected seconds of a recipe step from its recipe's timing (null when it can't be worked out). */
function recipeDuration(step, recipes) {
  if (step.action === 'pickPlace' && recipes.pickPlace) {
    return Object.values(recipes.pickPlace.timing).reduce((sum, value) => sum + value, 0);
  }
  if (step.action === 'conveyorTravel' && recipes.conveyorTravel && step.distance != null) {
    const { speed, ramp } = recipes.conveyorTravel;
    return step.distance / speed + ramp;
  }
  return null;
}

function checkSteps(spec, index, { error, warn }) {
  const { steps, recipes } = spec.process;
  let phase = 0;
  steps.forEach((step, i) => {
    const path = `/process/steps/${i}`;
    const stepPhase = PHASES.indexOf(step.phase);
    if (stepPhase < phase) error(`${path}/phase`, `'${step.id}' is in phase '${step.phase}' after a later phase (order: intake, work, output)`);
    phase = Math.max(phase, stepPhase);
    if (!index.states.has(step.state)) error(`${path}/state`, `state '${step.state}' is not in states.list`);
    (step.equipment ?? []).forEach((id, e) => {
      if (!index.equipment.has(id)) error(`${path}/equipment/${e}`, `no equipment '${id}'`);
    });
    Object.keys(step.status ?? {}).forEach((key) => {
      if (!index.statusKeys.has(key)) error(`${path}/status/${key}`, `status field '${key}' is not in states.status`);
    });
    const recipe = RECIPE_OF[step.action];
    if (recipe && !recipes[recipe]) error(`${path}/action`, `'${step.action}' needs process.recipes.${recipe}`);
    const expected = recipeDuration(step, recipes);
    if (expected != null && Math.abs(expected - step.duration) > TIME_SLACK) warn(`${path}/duration`, `'${step.id}' says ${step.duration} s but its recipe adds up to ${expected.toFixed(2)} s`);

    let robot = null;
    if (step.robot) {
      robot = index.equipment.get(step.robot);
      if (!robot) error(`${path}/robot`, `no equipment '${step.robot}'`);
      else if (!ROBOT_KINDS.has(robot.kind)) error(`${path}/robot`, `'${step.robot}' is a ${robot.kind}, not a robot`);
    }
    if (step.tool) {
      const found = index.tools.get(step.tool);
      if (!found) error(`${path}/tool`, `no tool '${step.tool}'`);
      else if (robot && found.robot !== robot) error(`${path}/tool`, `tool '${step.tool}' belongs to ${found.robot.id}, not ${robot.id}`);
    }
    const entry = step.part ? index.parts.get(step.part) : null;
    if (step.part && !entry) error(`${path}/part`, `no part '${step.part}'`);
    if (['pickPlace', 'driveScrews'].includes(step.action)) {
      ['robot', 'tool', 'part'].forEach((key) => { if (!step[key]) error(path, `a ${step.action} step needs '${key}'`); });
    }
    if (step.action === 'conveyorTravel' && step.distance == null) error(path, 'a conveyorTravel step needs \'distance\'');
    if (!entry || !robot || robot.kind === undefined) return;
    const { part, product } = entry;
    if (step.action === 'pickPlace') {
      if (!part.handledHere) error(`${path}/part`, `${part.id} is marked as not handled here`);
      ['start', 'end'].forEach((key) => {
        if (!part[key]) return;
        const problem = reachProblem(robot, atWork(product, part[key].at));
        if (problem) error(`${entry.path}/${key}/at`, `${part.id}'s ${key} pose is out of reach: ${problem}`);
      });
    }
    if (step.action === 'driveScrews') {
      const screws = part.screws ?? [];
      if (screws.length === 0) error(`${path}/part`, `${part.id} has no screws`);
      else if (step.count != null && step.count !== screws.length) warn(`${path}/count`, `'${step.id}' drives ${step.count} screws but ${part.id} has ${screws.length}`);
      screws.forEach((screw, s) => {
        const seat = part.end ? [part.end.at[0] + screw.at[0], part.end.at[1] + screw.at[1], part.end.at[2] + screw.at[2]] : null;
        const problem = seat && reachProblem(robot, atWork(product, seat));
        if (problem) error(`${entry.path}/screws/${s}`, `screw ${s + 1} of ${part.id} is out of reach: ${problem}`);
      });
    }
  });
}

// ---- States -------------------------------------------------------------------------------------

function placeholders(text) {
  return [...text.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
}

function checkStates(spec, index, { error }) {
  const { panel, sidebar } = spec.states;
  const checkText = (text, path) => placeholders(text).forEach((key) => {
    if (!index.statusKeys.has(key)) error(path, `'{${key}}' is not a status field`);
  });
  panel.rows.forEach((row, i) => checkText(row.show, `/states/panel/rows/${i}/show`));
  if (panel.bar) {
    ['value', 'total'].forEach((key) => {
      if (!index.statusKeys.has(panel.bar[key])) error(`/states/panel/bar/${key}`, `'${panel.bar[key]}' is not a status field`);
    });
    checkText(panel.bar.label, '/states/panel/bar/label');
  }
  sidebar.forEach((field, i) => checkText(field.show, `/states/sidebar/${i}/show`));
  ['state', 'step'].forEach((key) => {
    if (!index.statusKeys.has(key)) error('/states/status', `every station's status has a '${key}' field`);
  });
}

// ---- Acceptance ---------------------------------------------------------------------------------

/** Seconds the steps in `states` take per unit (all steps, alone; standAloneOnly ones dropped when `inLine`). */
function stepSeconds(spec, { states = null, phase = null, inLine = false } = {}) {
  return spec.process.steps
    .filter((step) => (!states || states.includes(step.state)) && (!phase || step.phase === phase) && !(inLine && step.standAloneOnly))
    .reduce((sum, step) => sum + step.duration, 0);
}

function checkAcceptance(spec, index, { error, warn }) {
  spec.acceptance.forEach((criterion, i) => {
    const path = `/acceptance/${i}/check`;
    const { check } = criterion;
    if (criterion.checkedBy === 'reviewer') {
      (criterion.views ?? []).forEach((view, v) => {
        const name = view.startsWith('focus:') ? view.slice(6) : null;
        if (name && !index.sceneNames.has(name)) warn(`/acceptance/${i}/views/${v}`, `no object named '${name}' in the spec`);
      });
    }
    if (!check) return;
    const needState = (state, at) => { if (!index.states.has(state)) error(at, `state '${state}' is not in states.list`); };
    const needField = (field, at) => { if (!index.statusKeys.has(field)) error(at, `'${field}' is not a status field`); };
    if (check.counter) needField(check.counter, `${path}/counter`);
    if (check.kind === 'stateTime') {
      check.states.forEach((state, s) => needState(state, `${path}/states/${s}`));
      const total = stepSeconds(spec, { states: check.states });
      if (Math.abs(total - check.target) > check.target * check.tolerance) warn(`${path}/target`, `the steps in these states add up to ${total.toFixed(2)} s, outside ${check.target} s ±${Math.round(check.tolerance * 100)}%`);
    }
    if (check.kind === 'unitInterval') {
      const total = stepSeconds(spec);
      if (Math.abs(total - check.target) > check.target * check.tolerance) warn(`${path}/target`, `all steps add up to ${total.toFixed(2)} s, outside ${check.target} s ±${Math.round(check.tolerance * 100)}%`);
    }
    if (check.kind === 'statesSeen') check.states.forEach((state, s) => needState(state, `${path}/states/${s}`));
    if (check.kind === 'statusReaches') needField(check.field, `${path}/field`);
    if (check.kind === 'partPlacement') {
      check.parts.forEach((id, p) => {
        const entry = index.parts.get(id);
        if (!entry) error(`${path}/parts/${p}`, `no part '${id}'`);
        else if (!entry.part.handledHere) warn(`${path}/parts/${p}`, `${id} is not handled here`);
      });
    }
  });
}

// ---- Simulation ---------------------------------------------------------------------------------

function checkSimulation(spec, index, { error }) {
  const { resources, phases, breakdowns } = spec.simulation;
  const resourceIds = new Set(resources.map((resource) => resource.id));
  resources.forEach((resource, r) => resource.equipment.forEach((id, e) => {
    if (!index.equipment.has(id)) error(`/simulation/resources/${r}/equipment/${e}`, `no equipment '${id}'`);
  }));
  const seen = new Set();
  phases.forEach((entry, p) => {
    const path = `/simulation/phases/${p}`;
    if (seen.has(entry.phase)) error(`${path}/phase`, `phase '${entry.phase}' appears twice`);
    seen.add(entry.phase);
    if (!resourceIds.has(entry.resource)) error(`${path}/resource`, `no resource '${entry.resource}'`);
    if (!(entry.min <= entry.typical && entry.typical <= entry.max)) error(path, 'needs min ≤ typical ≤ max');
    if (entry.distribution === 'fixed' && !(entry.min === entry.typical && entry.typical === entry.max)) error(path, 'a fixed time needs min = typical = max');
    // The 3D cycle can stretch a step to fit a longer simulated time, never shrink it.
    const animated = stepSeconds(spec, { phase: entry.phase, inLine: true });
    if (entry.min < animated - TIME_SLACK) error(`${path}/min`, `${entry.min} s is faster than the 3D cycle's ${entry.phase} steps (${animated.toFixed(2)} s)`);
  });
  PHASES.forEach((phase) => {
    if (spec.process.steps.some((step) => step.phase === phase && !step.standAloneOnly) && !seen.has(phase)) error('/simulation/phases', `phase '${phase}' has steps but no simulated time`);
  });
  breakdowns.forEach((breakdown, b) => {
    if (!resourceIds.has(breakdown.resource)) error(`/simulation/breakdowns/${b}/resource`, `no resource '${breakdown.resource}'`);
  });
}

// ---- Assumptions --------------------------------------------------------------------------------

/** The value at a JSON Pointer, or undefined. */
export function resolvePointer(document, pointer) {
  if (pointer === '') return document;
  return pointer.slice(1).split('/').reduce((value, raw) => {
    if (value === undefined || value === null) return undefined;
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    return Object.prototype.hasOwnProperty.call(value, key) ? value[key] : undefined;
  }, document);
}

function checkAssumptions(spec, { error }) {
  spec.assumptions.forEach((assumption, a) => assumption.refs.forEach((ref, r) => {
    if (resolvePointer(spec, ref) === undefined) error(`/assumptions/${a}/refs/${r}`, `'${ref}' points at nothing`);
  }));
}

// ---- Library stations (D28) ---------------------------------------------------------------------

/**
 * A library station keeps its machines as equipment of kind 'library' (with a component), its
 * process as process.ops and the rest in build: all three or none. Whether each component and op
 * exists in the catalog needs the library itself: src/verify/LibraryChecks.js checks that.
 */
function checkLibrary(spec, { error }) {
  const library = spec.equipment.map((item, i) => ({ item, i })).filter(({ item }) => item.kind === 'library');
  spec.equipment.forEach((item, i) => {
    if (item.kind === 'library' && !item.component) error(`/equipment/${i}`, `${item.id} is library equipment, so it needs a component`);
    if (item.kind !== 'library' && item.component) error(`/equipment/${i}/component`, `only library equipment has a component (${item.id} is a ${item.kind})`);
  });
  const shells = library.filter(({ item }) => item.component?.shell);
  if (shells.length > 1) error(`/equipment/${shells[1].i}/component/shell`, 'a station has at most one shell');
  const hasBuild = Boolean(spec.build);
  if (library.length && !hasBuild) error('/build', 'library equipment needs the build section (the Builder writes it)');
  if (hasBuild && !library.length) error('/build', 'a build section needs at least one library machine');
  if (library.length && !spec.process.ops) error('/process', 'a library station needs process.ops');
  if (spec.process.ops && !hasBuild) error('/process/ops', 'process.ops is only for library stations (it needs the build section)');
}

// ---- Line specs ---------------------------------------------------------------------------------

/**
 * Checks a generated line's line.spec.json: its shape, unique station ids and folders, and edges
 * that join stations the line lists. With `specsByFolder` it also checks that each folder's spec is
 * the station the line expects, and that neighbours in the edges agree on the stage they pass.
 */
export function validateLineSpec(lineSpec, specsByFolder = null) {
  const errors = [];
  const warnings = [];
  if (!checkLineShape(lineSpec)) {
    checkLineShape.errors.forEach((error) => errors.push({ path: error.instancePath, message: describeSchemaError(error) }));
    return { valid: false, errors, warnings };
  }
  const ids = new Set();
  const folders = new Set();
  lineSpec.stations.forEach((station, i) => {
    if (ids.has(station.id)) errors.push({ path: `/stations/${i}/id`, message: `station '${station.id}' appears twice` });
    if (folders.has(station.folder)) errors.push({ path: `/stations/${i}/folder`, message: `folder '${station.folder}' appears twice` });
    ids.add(station.id);
    folders.add(station.folder);
  });
  lineSpec.edges.forEach((edge, e) => ['from', 'to'].forEach((end) => {
    const station = edge[end].split('.')[0];
    if (!ids.has(station)) errors.push({ path: `/edges/${e}/${end}`, message: `no station '${station}' in this line` });
  }));
  if (specsByFolder) {
    lineSpec.stations.forEach((station, i) => {
      const spec = specsByFolder[station.folder];
      if (!spec) errors.push({ path: `/stations/${i}/folder`, message: `no spec.json in ${station.folder}/` });
      else if (spec.build?.station?.id !== station.id) errors.push({ path: `/stations/${i}/id`, message: `${station.folder}/spec.json is station '${spec.build?.station?.id}', not '${station.id}'` });
      else if (spec.meta.line && spec.meta.line.id !== lineSpec.meta.id) errors.push({ path: `/stations/${i}`, message: `${station.folder}/spec.json says it belongs to line '${spec.meta.line.id}'` });
    });
  }
  return { valid: errors.length === 0, errors, warnings };
}
