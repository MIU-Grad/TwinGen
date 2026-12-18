/*
 * The Sim validator (simulation crew, plain code; D46, docs/STATION_BUILDER_AGENT.md section 27):
 * is a line's model.py right? Nothing here asks a model; the Sim fixer gets its problems.
 *
 *   validateModel({ modelPath, params, twinLog, seeds, mode }) → {
 *     ok, problems, warnings,       problems: [{ check, where, message }]
 *     runs,                         the summaries of the runs it made
 *     conformance,                  the rows of the SimPy-vs-3D comparison (or null)
 *   }
 *   checkLog(log, params, { run }) → [problem]   the checks of one run's log (also used alone)
 *
 * 1. The lint (sim/twinsim/lint.py), before anything runs: only simpy, twinsim and math, no file
 *    or code access, a build(env, params, rec), no time or capacity typed in. An error stops here.
 * 2. Five runs of the model on params.json: seed A twice, seed B, seed A nominal (no
 *    variability, breakdowns or scrap), and one shift with seed A (`options.shift`). In the
 *    sandbox for an agent's model (`mode: 'sandbox'`).
 * 3. Each run's log: (1) twinlog v1, in time order; (2) every unit accounted for, never in two
 *    places; (3) no belt or station over its capacity; (4) every unit through the stations in line
 *    order, each station's phases in order; (5) every phase within the spec's min..max (exactly
 *    typical in the nominal run); (8) breakdowns and rejects only where params has them, each
 *    down repaired; (9) the run finishes; every station and belt used. The shift run also:
 *    (11) no station starts a new unit during a break, and nothing happens after the shift ends.
 * 4. (6) Determinism: seed A twice gives the same events, seed B other events when anything is
 *    random. (7) The bottleneck bound: steady throughput never above what the slowest station
 *    could do.
 * 5. (10) Conformance: the nominal run against the 3D line's own recorded run
 *    (src/sim/conformance.js, within 2 % or 0.6 s). Without a 3D log this is a warning.
 */
import { checkTwinlog } from '../../src/sim/twinlog.js';
import { compareRuns } from '../../src/sim/conformance.js';
import { lintModel, runModel } from './python.mjs';

const EPS = 1e-6;
const PHASES = ['intake', 'work', 'output'];
const NOMINAL = { variability: false, breakdowns: false, scrap: false };

const problem = (check, where, message) => ({ check, where, message });

/** Does anything in params draw random numbers (so two seeds must differ)? */
function hasRandomness(params) {
  return params.stations.some((station) => Object.values(station.phases).some((phase) => phase.distribution !== 'fixed' && phase.max > phase.min)
    || station.breakdowns.length > 0 || station.scrapRate > 0);
}

/** The most units an hour the line could make: its slowest station, working without a pause. */
export function throughputBound(params) {
  return Math.min(...params.stations.map((station) => {
    const cycle = PHASES.reduce((sum, phase) => sum + (station.phases[phase]?.min ?? 0), 0);
    const first = PHASES.find((phase) => station.phases[phase]);
    const capacity = station.resources[station.phases[first].resource]?.capacity ?? 1;
    return cycle > 0 ? (capacity * 3600) / cycle : Infinity;
  }));
}

export function checkLog(log, params, { run = 'run' } = {}) {
  const problems = [];
  const add = (check, message) => problems.push(problem(check, run, message));
  const shape = checkTwinlog(log);
  if (shape.length) {
    shape.slice(0, 5).forEach((message) => add('log', `not twinlog v1: ${message}`));
    return problems;
  }
  const order = params.stations.map((station) => station.id);
  const stationOf = new Map(params.stations.map((station) => [station.id, station]));
  const beltIds = params.belts.map((belt) => belt.id);
  const options = log.options;

  // (1) Time order.
  const back = log.events.findIndex((event, i) => i > 0 && event.t < log.events[i - 1].t - EPS);
  if (back >= 0) add('order', `event ${back} (${log.events[back].kind} at ${log.events[back].t} s) is earlier than the one before it`);

  const where = new Map();        // unit → station it is at
  const visits = new Map();       // unit → stations visited
  const released = new Set();
  const left = new Set();
  const atStation = new Map(order.map((id) => [id, 0]));
  const onBelt = new Map(beltIds.map((id) => [id, 0]));
  const usedBelts = new Set();
  const started = new Map();      // station:unit:phase → t
  const lastPhase = new Map();    // station:unit → index of the last phase started
  const downs = new Map(order.map((id) => [id, null]));
  const once = new Set();
  const report = (key, check, message) => {
    if (once.has(key)) return;
    once.add(key);
    add(check, message);
  };

  log.events.forEach((event) => {
    const { kind, unit, station } = event;
    const spec = stationOf.get(station);
    const name = spec?.label ?? station;
    const index = order.indexOf(station);
    if (station !== undefined && !spec) {
      report(`unknown:${station}`, 'stations', `${station} is not a station of the line`);
      return;
    }
    switch (kind) {
      case 'release':
        if (released.has(unit)) report(`rel:${unit}`, 'units', `unit ${unit} is released twice`);
        released.add(unit);
        if (index !== 0) report(`relat:${unit}`, 'route', `unit ${unit} is released at ${name}, not at the first station`);
        break;
      case 'arrive': {
        if (!released.has(unit)) report(`norel:${unit}`, 'units', `unit ${unit} arrives at ${name} without being released`);
        if (where.has(unit)) report(`two:${unit}`, 'units', `unit ${unit} arrives at ${name} while still at ${stationOf.get(where.get(unit))?.label}`);
        if (left.has(unit)) report(`gone:${unit}`, 'units', `unit ${unit} arrives at ${name} after it left the line`);
        const path = visits.get(unit) ?? [];
        if (index !== path.length) report(`route:${unit}`, 'route', `unit ${unit} arrives at ${name} after ${path.length ? path.map((id) => stationOf.get(id).label).join(', ') : 'no station'}: every unit goes through ${order.map((id) => stationOf.get(id).label).join(' → ')} in order`);
        visits.set(unit, [...path, station]);
        where.set(unit, station);
        atStation.set(station, atStation.get(station) + 1);
        const first = PHASES.find((phase) => spec.phases[phase]);
        const capacity = spec.resources[spec.phases[first]?.resource]?.capacity ?? 1;
        if (atStation.get(station) > capacity) report(`cap:${station}`, 'capacity', `${name} holds ${atStation.get(station)} units at ${event.t} s; its capacity is ${capacity}`);
        if (event.source !== 'source') {
          if (!onBelt.has(event.source)) report(`belt:${event.source}`, 'route', `unit ${unit} comes from '${event.source}', not a belt of the line`);
          else {
            onBelt.set(event.source, onBelt.get(event.source) - 1);
            if (onBelt.get(event.source) < 0) report(`neg:${event.source}`, 'units', `${event.source} hands on a unit it never had (unit ${unit})`);
            if (event.source !== beltIds[index - 1]) report(`from:${unit}:${station}`, 'route', `${name} takes unit ${unit} from ${event.source}, but its belt in is ${beltIds[index - 1] ?? 'none (it is the first station)'}`);
          }
        } else if (index !== 0) report(`src:${station}`, 'route', `${name} takes units from the supply, but only the first station does`);
        break;
      }
      case 'start': {
        const key = `${station}:${unit}`;
        if (where.get(unit) !== station) report(`notat:${key}:${event.phase}`, 'route', `${name} starts ${event.phase} on unit ${unit}, which is not at the station`);
        const phaseIndex = PHASES.indexOf(event.phase);
        if (phaseIndex <= (lastPhase.get(key) ?? -1)) report(`porder:${key}`, 'route', `${name} runs ${event.phase} on unit ${unit} out of order (intake, work, output)`);
        if (!spec.phases[event.phase]) report(`nophase:${station}:${event.phase}`, 'phases', `${name} has no ${event.phase} phase in params`);
        lastPhase.set(key, phaseIndex);
        started.set(`${key}:${event.phase}`, event.t);
        break;
      }
      case 'finish': {
        const key = `${station}:${unit}:${event.phase}`;
        const begun = started.get(key);
        if (begun === undefined) {
          report(`nostart:${key}`, 'route', `${name} finishes ${event.phase} on unit ${unit} without starting it`);
          break;
        }
        started.delete(key);
        const phase = spec.phases[event.phase];
        if (!phase) break;
        const took = event.t - begun;
        const low = options.variability === false ? phase.typical : phase.min;
        const high = options.variability === false ? phase.typical : phase.max;
        if (took < low - 1e-4) report(`fast:${station}:${event.phase}`, 'times', `${name} ${event.phase} took ${took.toFixed(3)} s for unit ${unit}: faster than its ${options.variability === false ? 'typical' : 'minimum'} ${low} s (the 3D line can't go faster than its own steps)`);
        if (took > high + 1e-4) report(`slow:${station}:${event.phase}`, 'times', `${name} ${event.phase} took ${took.toFixed(3)} s for unit ${unit}: longer than its ${options.variability === false ? 'typical' : 'maximum'} ${high} s (a breakdown belongs between phases, as down/up)`);
        break;
      }
      case 'block':
      case 'leave': {
        if (where.get(unit) !== station) report(`lv:${station}:${unit}`, 'route', `${name} hands on unit ${unit}, which is not at the station`);
        if (event.belt !== beltIds[index]) report(`lvb:${station}`, 'route', `${name} puts units on ${event.belt}, but its belt out is ${beltIds[index] ?? 'none (it is the last station)'}`);
        if (kind === 'leave') {
          where.delete(unit);
          atStation.set(station, atStation.get(station) - 1);
          if (onBelt.has(event.belt)) {
            onBelt.set(event.belt, onBelt.get(event.belt) + 1);
            usedBelts.add(event.belt);
            const belt = params.belts[beltIds.indexOf(event.belt)];
            if (onBelt.get(event.belt) > belt.capacity) report(`bcap:${event.belt}`, 'capacity', `${event.belt} holds ${onBelt.get(event.belt)} units at ${event.t} s; its capacity is ${belt.capacity}`);
          }
        }
        break;
      }
      case 'exit':
      case 'reject':
        if (where.get(unit) !== station) report(`out:${unit}`, 'route', `unit ${unit} leaves the line at ${name} without being there`);
        if (kind === 'exit' && index !== order.length - 1) report(`exitat:${station}`, 'route', `unit ${unit} leaves the line finished at ${name}, before the last station`);
        if (kind === 'reject' && (options.scrap === false || !(spec.scrapRate > 0))) report(`rej:${station}`, 'rejects', `${name} rejects unit ${unit}, but ${options.scrap === false ? 'scrap is off in this run' : 'its scrapRate is 0'}`);
        if (left.has(unit)) report(`left2:${unit}`, 'units', `unit ${unit} leaves the line twice`);
        left.add(unit);
        where.delete(unit);
        atStation.set(station, atStation.get(station) - 1);
        break;
      case 'down':
        if (options.breakdowns === false) report(`downoff:${station}`, 'breakdowns', `${name} breaks down although breakdowns are off in this run`);
        else if (!spec.breakdowns.some((entry) => entry.name === event.name)) report(`downname:${station}:${event.name}`, 'breakdowns', `${name} breaks down with '${event.name}', which is not one of its breakdowns in params`);
        if (downs.get(station)) report(`down2:${station}`, 'breakdowns', `${name} breaks down again before its last breakdown was repaired`);
        downs.set(station, event);
        break;
      case 'up':
        if (!downs.get(station)) report(`up:${station}`, 'breakdowns', `${name} is repaired without having broken down`);
        downs.set(station, null);
        break;
      default:
    }
  });

  // (11) A shift: no new unit started in a break, nothing after the shift's end.
  const { shift } = log;
  if (shift) {
    const late = log.events.find((event) => event.t > shift.end + EPS);
    if (late) add('shift', `${late.kind} at ${late.t} s, after the shift ended at ${shift.end} s`);
    const firstPhase = new Map(params.stations.map((station) => [station.id, PHASES.find((phase) => station.phases[phase])]));
    shift.breaks.forEach((pause) => {
      const early = log.events.find((event) => event.kind === 'start' && event.phase === firstPhase.get(event.station) && event.t > pause.start + EPS && event.t < pause.end - EPS);
      if (early) add('shift', `${stationOf.get(early.station)?.label ?? early.station} starts unit ${early.unit} at ${early.t} s, during the break '${pause.name}' (${pause.start}–${pause.end} s): a station finishes its unit, then waits for the break to end (params.calendar.hold)`);
    });
  }

  // (9) The run finished, and everything was used.
  const summary = log.summary ?? {};
  if (!shift && released.size !== params.runSize) add('units', `${released.size} units were released; the run is ${params.runSize}`);
  if (!summary.finished) add('finish', `the run did not finish: ${summary.exited ?? 0} out, ${summary.rejected ?? 0} rejected and ${summary.inProcess ?? '?'} still in the line at ${summary.makespan} s (something blocks, or a unit never leaves)`);
  order.forEach((id) => {
    if (!log.events.some((event) => event.kind === 'arrive' && event.station === id)) add('stations', `${stationOf.get(id).label ?? id} never takes a unit`);
  });
  beltIds.forEach((id) => { if (!usedBelts.has(id)) add('belts', `${id} never carries a unit`); });
  order.forEach((id) => { if (downs.get(id)) add('breakdowns', `${stationOf.get(id).label ?? id} breaks down at ${downs.get(id).t} s and is never repaired`); });

  // (7) The bottleneck bound.
  const bound = throughputBound(params);
  if (summary.steadyPerHour != null && summary.steadyPerHour > bound * 1.001 + EPS) {
    add('bound', `the line makes ${summary.steadyPerHour} units an hour once full, more than its slowest station can (${bound.toFixed(2)} an hour)`);
  }
  return problems;
}

const sameEvents = (a, b) => JSON.stringify(a.events) === JSON.stringify(b.events);

export async function validateModel({ modelPath, params, twinLog = null, seeds = [7, 8], mode = 'local', timeoutMs } = {}) {
  const problems = [];
  const warnings = [];
  const runs = {};

  // 1. The lint.
  const lint = await lintModel(modelPath, { mode });
  lint.forEach((item) => (item.severity === 'error' ? problems : warnings).push(problem(item.check, `model.py line ${item.line}`, item.message)));
  if (problems.length) return { ok: false, problems, warnings, runs, conformance: null };

  // 2. The runs.
  const [a, b] = seeds;
  const plan = [
    ['seed A', { seed: a }],
    ['seed A again', { seed: a }],
    ['seed B', { seed: b }],
    ['nominal', { seed: a, options: NOMINAL, scenario: 'nominal' }],
    ['shift', { seed: a, options: { shift: true }, scenario: 'shift' }],
  ];
  const logs = {};
  for (const [name, settings] of plan) {
    const result = await runModel({ modelPath, params, mode, timeoutMs, ...settings });
    if (result.error) {
      problems.push(problem('run', name, `the model failed: ${result.error}`));
      return { ok: false, problems, warnings, runs, conformance: null };
    }
    logs[name] = result.log;
    runs[name] = result.log.summary;
  }

  // 3. Each run's log (seed A again is checked by comparing it).
  ['seed A', 'seed B', 'nominal', 'shift'].forEach((name) => problems.push(...checkLog(logs[name], params, { run: name })));

  // 4. Determinism.
  if (!sameEvents(logs['seed A'], logs['seed A again'])) problems.push(problem('determinism', 'seed A', `two runs with seed ${a} give different events: draw randomness only from params.rng(name)`));
  if (hasRandomness(params) && sameEvents(logs['seed A'], logs['seed B'])) problems.push(problem('determinism', 'seed B', `seeds ${a} and ${b} give the same events although params has random times, breakdowns or scrap: use params.sample and params.rng`));

  // 5. Conformance with the 3D line.
  let conformance = null;
  if (twinLog) {
    const compared = compareRuns(logs.nominal, twinLog);
    conformance = compared.rows;
    compared.problems.forEach((message) => problems.push(problem('conformance', 'nominal vs 3D', message)));
  } else {
    warnings.push(problem('conformance', 'nominal vs 3D', 'no recorded 3D run to compare with (npm run sim -- <line> --record-3d)'));
  }
  return { ok: problems.length === 0, problems, warnings, runs, conformance };
}
