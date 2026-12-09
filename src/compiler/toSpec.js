/*
 * The library's build data → spec.json (the inverse of src/spec/buildIr.js).
 *
 * Used twice: to import a line written in the prototype's format (the printer and lubricant
 * regression lines), and to write the Builder's answers into a station's spec. The library parts go
 * where buildIr.js reads them back (equipment[].component, process.ops, build); everything the ten
 * spec sections need besides is worked out here from a dry run of the station (steps, states,
 * timings) and from its machines' footprints (the station's footprint), so the spec passes
 * validateSpec and the simulation reads the same times the 3D cycle plays.
 *
 *   specsFromFactory(registry, factory, { lineId, lineName, order, summary, source }) →
 *     { lineSpec, stations: [{ folder, spec }] }
 *   stationSpecFromIr(...)   one station (see below)
 *   folderOf(stationId)      'canTransfer' → 'can-transfer'
 */
import { checkFactory } from './expand.js';
import { STANDALONE_STEPS } from './timing.js';
import { OP_PHASES, SHELL_ID } from '../spec/buildIr.js';
import schema from '../spec/station-spec.schema.json';

// The spec's transport kinds between stations: [pallet conveyor, belt conveyor, manual, robot hand-over].
const [PALLET, BELT, , HANDOVER] = schema.$defs.connections.properties.interface.properties.kind.enum;

export const folderOf = (id) => id.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
const DEGREES = 180 / Math.PI;
const round = (value, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
const words = (text) => String(text).replace(/_/g, ' ').toLowerCase();
const clip = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);
const stageName = (value) => String(value).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^[^a-z]+/, '').slice(0, 32) || 'unit';

const STATE_MEANING = {
  IDLE: 'Stopped, waiting for Start.',
  INFEED: 'A unit is coming in.',
  OUTPUT: 'The finished unit is leaving.',
  WAITING: 'Nothing to work on: waiting for the station upstream.',
  HOLDING: 'Finished, but the station downstream is not ready.',
  ALARM: 'Stopped by a fault (shown in Current Step).',
};
const STATE_COLOR = { IDLE: '#f2a516', WAITING: '#f2a516', HOLDING: '#f2a516', ALARM: '#d7332b', INFEED: '#2c8fd6', OUTPUT: '#2c8fd6' };

/** Floor extent of a station from its machines' footprints (station frame). */
function extentOf(registry, station, ctx) {
  const box = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, maxY: 0 };
  station.equipment.forEach((entry) => {
    const spec = registry.componentSpec(entry.type, entry.params ?? {}, entry.beltHeight !== undefined ? { ...ctx, beltHeight: entry.beltHeight } : ctx);
    const { x, z, height } = spec.footprint;
    const angle = entry.rotationY ?? 0;
    const [px, py, pz] = entry.position ?? [0, 0, 0];
    x.forEach((fx) => z.forEach((fz) => {
      const wx = px + fx * Math.cos(angle) + fz * Math.sin(angle);
      const wz = pz - fx * Math.sin(angle) + fz * Math.cos(angle);
      box.minX = Math.min(box.minX, wx);
      box.maxX = Math.max(box.maxX, wx);
      box.minZ = Math.min(box.minZ, wz);
      box.maxZ = Math.max(box.maxZ, wz);
    }));
    box.maxY = Math.max(box.maxY, (py ?? 0) + (height ?? 0));
  });
  return box;
}

/** A spec equipment entry for a library machine. */
function equipmentEntry(entry, extra = {}) {
  const rotationY = entry.rotationY ?? 0;
  return {
    id: entry.id,
    name: clip(entry.params?.name ? String(entry.params.name) : words(entry.id).replace(/^\w/, (c) => c.toUpperCase()), 120),
    kind: 'library',
    position: (entry.position ?? [0, 0, 0]).map((v) => v),
    ...(Math.abs(rotationY) > 1e-12 ? { yaw: round(rotationY * DEGREES, 4) } : {}),
    component: {
      type: entry.type,
      params: structuredClone(entry.params ?? {}),
      ...(entry.rotationY !== undefined ? { rotationY: entry.rotationY } : {}),
      ...(entry.beltHeight !== undefined ? { beltHeight: entry.beltHeight } : {}),
      ...extra,
    },
  };
}

/**
 * One station's spec.
 *   station        the station in the library's format (as written: not expanded)
 *   expanded       the same station expanded (shell machines included), from expandFactory
 *   row            its timing row (compiler/timing.js lineTiming: rows, cycleTime…)
 *   product        the line's product (library format)
 *   line           { id (folder / menu id), name, order, settings (library line settings) }
 *   neighbours     { upstream: { station, name, stage } | null, downstream: … | null }
 *   stages         { arrives, leaves }
 *   interfaceKind  one of the spec's connections.interface.kind values
 */
export function stationSpecFromIr({ station, row, product, line, neighbours, stages, interfaceKind, extent, beltHeight, conventions, status = 'approved', source = null, order }) {
  const id = `${line.id}-${folderOf(station.id)}`;
  const code = (station.code ?? `S${order}`).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || `S${order}`;
  const steps = row.rows.map((step, index) => ({
    id: `${step.phase}-${index + 1}`,
    phase: step.phase === 'process' ? 'work' : step.phase,
    state: step.state,
    name: clip(step.label || step.state, 120),
    action: step.state === 'WAITING' ? 'wait' : 'custom',
    duration: round(step.duration, 4),
    ...(STANDALONE_STEPS.includes(step.label) ? { standAloneOnly: true } : {}),
  }));
  if (!steps.length) steps.push({ id: 'work-1', phase: 'work', state: station.workState ?? 'WORKING', name: 'Process complete', action: 'custom', duration: 0 });
  const inLine = (phase) => steps.filter((step) => step.phase === phase && !step.standAloneOnly).reduce((sum, step) => sum + step.duration, 0);
  const allSteps = steps.reduce((sum, step) => sum + step.duration, 0);

  const stateIds = [...new Set(['IDLE', ...steps.map((step) => step.state), 'WAITING', 'HOLDING', 'ALARM'])];
  const statusExtra = Object.keys(station.status ?? {});
  const shell = station.shell ? [{
    id: SHELL_ID,
    name: clip(`Station shell (${station.shell.type})`, 120),
    kind: 'library',
    position: [0, 0, 0],
    component: { type: station.shell.type, params: structuredClone(station.shell.params ?? {}), shell: true },
  }] : [];
  const machines = station.equipment.map((entry) => equipmentEntry(entry));
  const equipment = [...shell, ...machines];
  const margin = 0.3;
  const footprint = {
    shape: 'rectangle',
    center: [round((extent.minX + extent.maxX) / 2), round((extent.minZ + extent.maxZ) / 2)],
    size: [round(extent.maxX - extent.minX + 2 * margin), round(extent.maxZ - extent.minZ + 2 * margin)],
  };
  const inX = (x) => Math.min(Math.max(x, extent.minX - margin + 0.01), extent.maxX + margin - 0.01);
  const portAt = (x) => [round(inX(x)), beltHeight, 0];
  const resourceEquipment = (machines.length ? machines : shell).map((item) => item.id);
  const phases = ['intake', 'work', 'output']
    .filter((phase) => steps.some((step) => step.phase === phase && !step.standAloneOnly))
    .map((phase) => ({ phase, resource: 'cell', distribution: 'fixed', min: round(inLine(phase), 4), typical: round(inLine(phase), 4), max: round(inLine(phase), 4) }));
  const firstWork = steps.find((step) => step.phase === 'work')?.state ?? station.workState ?? 'WORKING';
  const productName = product.kind === 'catalog' ? product.type : product.kind === 'glb' ? product.file : String(product.params?.shape ?? 'unit');
  const ops = {};
  OP_PHASES.forEach((phase) => { if (station[phase]) ops[phase] = structuredClone(station[phase]); });
  if (!ops.process) ops.process = [];
  const { equipment: _e, shell: _s, ...rest } = station;
  OP_PHASES.forEach((phase) => delete rest[phase]);
  const build = { ir: 1, station: structuredClone(rest) };
  if (line.standalone) build.line = structuredClone(line.settings);

  return {
    $schema: line.standalone ? '../../../spec/station-spec.schema.json' : '../../../../spec/station-spec.schema.json',
    format: 'twingen-station-spec',
    formatVersion: 1,
    meta: {
      id,
      code,
      name: clip(station.title, 120),
      summary: clip(`${station.title}: ${equipment.length} library machine${equipment.length === 1 ? '' : 's'} working each ${productName} in ${steps.length} steps, about ${round(row.cycleTime, 1)} s per unit.`, 600),
      status,
      revision: 1,
      ...(line.standalone ? {} : { line: { id: line.id, name: clip(line.name, 120), order } }),
      units: { length: 'm', time: 's', angle: 'deg' },
      notes: [
        'A library station (D28): its machines are library components and its process library ops; the compiler writes its code from this spec.',
        ...(source ? [clip(source, 600)] : []),
      ],
    },
    layout: {
      footprint,
      maxHeight: round(Math.max(extent.maxY, beltHeight) + 0.1),
      flowDirection: '+X',
      operatorSide: '+Z',
      workPosition: [0, beltHeight, 0],
      ports: {
        input: { at: portAt(conventions.ports.input), edge: portAt(conventions.conveyor.start) },
        output: { at: portAt(conventions.ports.output), edge: portAt(conventions.conveyor.end) },
      },
    },
    products: [{
      id: 'Product',
      name: clip(productName, 120),
      description: clip(`Every unit is a library product (${product.kind}${product.type ? ` ${product.type}` : ''}); the compiler builds it from products[0].library.`, 600),
      arrives: { stage: stages.arrives, description: clip(`Arrives as '${stages.arrives}'.`, 600) },
      leaves: { stage: stages.leaves, description: clip(`Leaves as '${stages.leaves}'.`, 600) },
      library: structuredClone(product),
      frame: { description: 'The product origin is the bottom centre of the unit; it sits on the conveyor at the work position.', originAtWork: [0, beltHeight, 0] },
      parts: [{ id: 'Unit', name: clip(productName, 120), size: [0.3, 0.3, 0.3], looks: 'Built by the library product; see products[0].library.', handledHere: false }],
    }],
    equipment,
    process: {
      summary: clip(`One unit per cycle: ${steps.filter((step) => step.phase === 'work').map((step) => step.name).slice(0, 6).join(', ') || 'no work steps'}.`, 600),
      recipes: {},
      steps,
      ops,
    },
    states: {
      list: stateIds.map((state) => ({ id: state, meaning: STATE_MEANING[state] ?? `Working: ${words(state)}.`, ...(STATE_COLOR[state] ? { color: STATE_COLOR[state] } : { color: '#2f9a4a' }), ...(state === 'HOLDING' || state === 'WAITING' ? { lineOnly: true } : {}) })),
      status: [
        { key: 'state', name: 'Process State', type: 'state' },
        { key: 'step', name: 'Current Step', type: 'text' },
        { key: 'unit', name: 'Unit', type: 'text' },
        { key: 'completed', name: 'Units Completed', type: 'count' },
        { key: 'cycles', name: 'Cycles', type: 'count' },
        { key: 'conveyor', name: 'Conveyor', type: 'text' },
        { key: 'speed', name: 'Speed', type: 'number' },
        { key: 'alarm', name: 'Alarm', type: 'text' },
        ...statusExtra.filter((key) => /^[a-z][A-Za-z0-9]{0,31}$/.test(key) && !['state', 'step', 'unit', 'completed', 'cycles', 'conveyor', 'speed', 'alarm'].includes(key))
          .map((key) => ({ key, name: clip(words(key).replace(/^\w/, (c) => c.toUpperCase()), 120), type: typeof station.status[key] === 'number' ? 'count' : 'text' })),
      ],
      panel: { title: clip(`${code} · ${station.title.toUpperCase()}`, 120), rows: [{ label: 'Unit', show: '{unit}' }, { label: 'Step', show: '{step}' }, { label: 'Completed', show: '{completed}' }] },
      sidebar: [
        { label: 'Process State', show: '{state}' },
        { label: 'Current Step', show: '{step}' },
        { label: 'Unit', show: '{unit}' },
        { label: 'Units Completed', show: '{completed}' },
      ],
      stackLight: { off: 'Stopped', run: 'Running', wait: 'WAITING or HOLDING', alarm: 'ALARM' },
    },
    connections: {
      upstream: neighbours.upstream,
      downstream: neighbours.downstream,
      interface: { kind: interfaceKind, height: beltHeight },
      handshake: 'One unit at a time: the station takes a unit only when upstream offers one (otherwise WAITING) and sends it on only when downstream has room (otherwise HOLDING).',
      standAlone: 'Without neighbours a new unit is fed at the input each cycle and the finished one is taken away at the output.',
    },
    kpis: [
      { id: 'throughput', name: 'Units per hour (in a line, never starved)', unit: '1/h', target: round(3600 / Math.max(inLine('intake') + inLine('work') + inLine('output'), 0.001), 1), headline: true, how: '3600 ÷ the time of one cycle without the stand-alone-only steps.' },
      { id: 'cycleTime', name: 'Cycle time', unit: 's', target: round(allSteps, 2), headline: true, how: 'Sum of every step of one cycle, as the dry run of the library ops works it out.' },
    ],
    acceptance: [
      { id: 'AC-checks', text: 'The automatic checks find no problem (names, positions, floor, reach, jumps).', checkedBy: 'code', check: { kind: 'automaticChecks' } },
      { id: 'AC-budget', text: 'Within the station budget (150,000 triangles, 800 meshes).', checkedBy: 'code', check: { kind: 'budget', triangles: 150000, meshes: 800 } },
      { id: 'AC-work-state', text: `The station shows ${firstWork} while it works.`, checkedBy: 'code', check: { kind: 'statesSeen', states: [firstWork] } },
      { id: 'AC-looks', text: 'Every machine stands on the floor or on what carries it, and the unit visibly moves through the station.', checkedBy: 'reviewer', views: ['iso', 'front'], times: [round(Math.min(allSteps / 2, 30), 1)] },
    ],
    simulation: {
      resources: [{ id: 'cell', equipment: resourceEquipment, capacity: 1 }],
      phases: phases.length ? phases : [{ phase: 'work', resource: 'cell', distribution: 'fixed', min: 0, typical: 0, max: 0 }],
      breakdowns: [],
      scrapRate: 0,
      details: ['Each phase takes exactly what the 3D cycle shows (fixed times), in a line (stand-alone-only steps left out).'],
    },
    assumptions: [
      { id: 'A-times', text: 'The simulated times equal the 3D cycle; nobody has stated how much they vary.', refs: ['/simulation/phases'], confirmed: false },
      { id: 'A-reliability', text: 'No breakdowns and no scrap were stated, so none are simulated.', refs: ['/simulation/breakdowns', '/simulation/scrapRate'], confirmed: false },
    ],
    build,
  };
}

/** Stage name passed on each side of every station (first stage: its inputStage, or 'raw'). */
function stagesOf(factory) {
  const stations = factory.stations;
  const into = new Map();
  const outOf = new Map();
  factory.graph.edges.forEach((edge) => {
    const from = edge.from.split('.')[0];
    const to = edge.to.split('.')[0];
    if (!outOf.has(from)) outOf.set(from, to);
    if (!into.has(to)) into.set(to, from);
  });
  const byId = new Map(stations.map((station) => [station.id, station]));
  const arrives = (station) => stageName(station.inputStage ?? (into.has(station.id) ? `from-${folderOf(into.get(station.id))}` : 'raw'));
  const leaves = (station) => {
    const next = outOf.get(station.id);
    return next ? arrives(byId.get(next)) : 'finished';
  };
  return { arrives, leaves, into, outOf, byId };
}

/**
 * A whole line in the library's format → its line spec and one spec per station.
 * The line's stations must all be library stations (they are, in the prototype's format).
 */
export function specsFromFactory(registry, factory, { lineId, lineName = factory.line.title, order = 100, summary = null, source = null, status = 'approved' } = {}) {
  const checked = checkFactory(registry, factory);
  if (!checked.ok) throw new Error(`${lineId}: the line does not check: ${checked.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  const { expanded, timing } = checked;
  const { arrives, leaves, into, outOf, byId } = stagesOf(factory);
  const beltHeight = expanded.conventions.beltHeight;
  const interfaceFor = (stationId) => {
    const edge = factory.graph.edges.find((e) => e.from.startsWith(`${stationId}.`) || e.to.startsWith(`${stationId}.`));
    const type = edge?.transport?.type ?? '';
    if (edge?.transport?.kind === 'direct') return HANDOVER;
    return /pallet/i.test(type) || /pallet/i.test(JSON.stringify(factory.stations.find((s) => s.id === stationId)?.shell ?? '')) ? PALLET : BELT;
  };
  const stations = factory.stations.map((station, index) => {
    const expandedStation = expanded.line.stations.find((s) => s.id === station.id || s.copyOf === station.id);
    const row = timing.stations.find((r) => r.id === expandedStation.id);
    const neighbour = (otherId, stage) => (otherId ? { station: `${lineId}-${folderOf(otherId)}`, name: clip(byId.get(otherId).title, 120), stage } : null);
    const spec = stationSpecFromIr({
      station,
      expanded: expandedStation,
      row,
      product: factory.product,
      line: { id: lineId, name: lineName, standalone: false },
      neighbours: {
        upstream: neighbour(into.get(station.id), arrives(station)),
        downstream: neighbour(outOf.get(station.id), leaves(station)),
      },
      stages: { arrives: arrives(station), leaves: leaves(station) },
      interfaceKind: interfaceFor(station.id),
      extent: extentOf(registry, expandedStation, expanded.ctx),
      beltHeight,
      conventions: expanded.conventions,
      status,
      source,
      order: index + 1,
    });
    return { folder: folderOf(station.id), spec };
  });
  const lineSpec = {
    $schema: '../../../spec/line-spec.schema.json',
    format: 'twingen-line-spec',
    formatVersion: 1,
    meta: {
      id: lineId,
      name: clip(lineName, 120),
      summary: clip(summary ?? `${factory.stations.length} library stations, takt ${round(timing.takt, 2)} s (bottleneck ${timing.bottleneck.id}).`, 600),
      status,
      revision: 1,
      order,
      ...(source ? { source: clip(source, 600) } : {}),
    },
    line: structuredClone(factory.line),
    product: structuredClone(factory.product),
    stations: factory.stations.map((station) => ({ id: station.id, folder: folderOf(station.id) })),
    edges: structuredClone(factory.graph?.edges ?? []),
  };
  return { lineSpec, stations, timing };
}

/** A station built alone (no line): its spec, with the line settings it runs with in build.line. */
export function standaloneSpecFromIr(registry, factory, { id, status = 'draft', source = null } = {}) {
  const checked = checkFactory(registry, factory);
  if (!checked.ok) throw new Error(`${id}: the station does not check: ${checked.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  const { expanded, timing } = checked;
  const station = factory.stations[0];
  const expandedStation = expanded.line.stations[0];
  const spec = stationSpecFromIr({
    station,
    expanded: expandedStation,
    row: timing.stations[0],
    product: factory.product,
    line: { id, name: factory.line.title, standalone: true, settings: factory.line },
    neighbours: { upstream: null, downstream: null },
    stages: { arrives: stageName(station.inputStage ?? 'raw'), leaves: 'finished' },
    interfaceKind: BELT,
    extent: extentOf(registry, expandedStation, expanded.ctx),
    beltHeight: expanded.conventions.beltHeight,
    conventions: expanded.conventions,
    status,
    source,
    order: 1,
  });
  spec.meta.id = id;
  return { spec, timing };
}
