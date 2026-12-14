import * as THREE from 'three';
import { StationRun, plainStatus } from './StationChecks.js';

/*
 * Checks a running station against its spec's acceptance criteria (section 8 of the spec).
 *
 *   runAcceptance(runtime, spec, { readStatus }) drives the station at speed 1 in fixed steps
 *   (StationRun) until enough units have left, recording its status every frame, then
 *   evaluateAcceptance(spec, recording) judges each criterion.
 *
 * Each result: { id, text, checkedBy, result: 'pass' | 'fail' | 'notChecked', detail }.
 * 'reviewer' criteria are left to the visual reviewer.
 *
 * 'partPlacement' and 'objectNames' need the scene, not just the status. runAcceptance looks at
 * it when the work on a unit is done (the station leaves the states only work steps use), or, if
 * the spec's states can't tell, when the unit's counter goes up: then the product is at the work
 * position. A part is measured in its product's frame (the object named by the product's id), so
 * it doesn't matter where the carrier is. Names are looked up once, at the first such moment.
 * A "unit" is the time between two increments of the criterion's counter (e.g. `completed`), so
 * per-unit checks only judge full units, never the start-up.
 */

/** Units that must leave before per-unit checks can judge two full units. */
const UNITS_NEEDED = 3;

export function runAcceptance(runtime, spec, { readStatus, step, maxSeconds } = {}) {
  const run = new StationRun(runtime, { readStatus, ...(step ? { step } : {}) });
  const counter = countersOf(spec)[0] ?? null;
  const limit = maxSeconds ?? defaultSeconds(spec);
  const samples = [{ time: 0, status: plainStatus(readStatus()) }];
  const parts = placementParts(spec);
  const workStates = workOnlyStates(spec);
  const placements = parts.length ? [] : undefined;
  let names = null;
  // Ids missing when the work on the first unit starts. A name only counts as missing if it is also
  // missing when that work is done: a station may remove an object during the work (ST6 removes the
  // printer once its carton is closed).
  let missingAtStart = null;
  let measured = false;
  let previousState = samples[0].status.state;
  let increments = 0;
  let last = samples[0].status[counter];
  while (run.time < limit - 1e-9 && (counter === null || increments < UNITS_NEEDED)) {
    run.advance(run.step);
    const status = plainStatus(readStatus());
    const time = Number(run.time.toFixed(4));
    samples.push({ time, status });
    let counted = false;
    if (counter !== null && status[counter] !== last) {
      counted = typeof status[counter] === 'number' && status[counter] > (last ?? 0);
      if (counted) increments += 1;
      last = status[counter];
    }
    if (!missingAtStart && !workStates.has(previousState) && workStates.has(status.state)) missingAtStart = missingNames(runtime.root, spec);
    const workDone = workStates.has(previousState) && !workStates.has(status.state);
    if (workDone || (counted && !measured)) {
      placements?.push({ time, parts: measurePlacement(runtime.root, spec, parts) });
      names ??= { time, missing: missingNames(runtime.root, spec).filter((id) => !missingAtStart || missingAtStart.includes(id)) };
      measured = true;
    }
    if (counted) measured = false;
    previousState = status.state;
  }
  names ??= { time: Number(run.time.toFixed(4)), missing: missingNames(runtime.root, spec) };
  return evaluateAcceptance(spec, { samples, report: run.report(), placements, names });
}

/** Every id the spec says is also an object's name: equipment, tools, products, carriers, containers, parts. */
export function specObjectIds(spec) {
  return [
    ...spec.equipment.flatMap((item) => [item.id, ...(item.tools ?? []).map((tool) => tool.id)]),
    ...spec.products.flatMap((product) => [product.id, product.carrier?.id, ...(product.containers ?? []).map((container) => container.id), ...product.parts.map((part) => part.id)]),
  ].filter(Boolean);
}

/** The spec's object ids that name nothing in the scene. */
export function missingNames(root, spec) {
  const names = new Set();
  root.traverse((object) => names.add(object.name));
  return specObjectIds(spec).filter((id) => !names.has(id));
}

/** The parts named by the spec's partPlacement criteria. */
function placementParts(spec) {
  return [...new Set(spec.acceptance.flatMap((criterion) => (criterion.check?.kind === 'partPlacement' ? criterion.check.parts : [])))];
}

/** States only work-phase steps use: leaving them means the work on a unit is done. */
export function workOnlyStates(spec) {
  const phases = new Map();
  spec.process.steps.forEach((step) => {
    if (!phases.has(step.state)) phases.set(step.state, new Set());
    phases.get(step.state).add(step.phase);
  });
  return new Set([...phases].filter(([, used]) => used.size === 1 && used.has('work')).map(([state]) => state));
}

/**
 * Where each part sits against its end pose, in its product's frame:
 * { [part id]: { error: metres } | { missing: why } }. The product is the object named by the
 * product's id; with several in the scene (one leaving, the next arriving), the one nearest its
 * work position is measured. An end pose on a piece of equipment is in the station frame: there
 * the nearest object of the part's name is measured.
 */
export function measurePlacement(root, spec, ids) {
  root.updateMatrixWorld(true);
  const toStation = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const instances = new Map();
  const result = {};
  ids.forEach((id) => {
    const product = spec.products.find((candidate) => candidate.parts.some((part) => part.id === id));
    const part = product?.parts.find((candidate) => candidate.id === id);
    if (!part?.end) {
      result[id] = { missing: 'the spec gives no end pose' };
      return;
    }
    if ((spec.equipment ?? []).some((item) => item.id === part.end.place)) {
      const nearest = nearestNamed(root, id, new THREE.Vector3(...part.end.at), toStation);
      result[id] = nearest ? { error: Number(nearest.distance.toFixed(5)) } : { missing: `no object named '${id}'` };
      return;
    }
    if (!instances.has(product.id)) instances.set(product.id, nearestInstance(root, product, toStation));
    const instance = instances.get(product.id);
    const object = instance?.getObjectByName(id);
    if (!instance) result[id] = { missing: `no object named '${product.id}'` };
    else if (!object) result[id] = { missing: `no object named '${id}' in '${product.id}'` };
    else if (!shownWithin(object, instance)) result[id] = { missing: 'hidden' };
    else {
      const at = instance.worldToLocal(object.getWorldPosition(new THREE.Vector3()));
      result[id] = { error: Number(at.distanceTo(new THREE.Vector3(...part.end.at)).toFixed(5)) };
    }
  });
  return result;
}

function nearestInstance(root, product, toStation) {
  return nearestNamed(root, product.id, new THREE.Vector3(...product.frame.originAtWork), toStation)?.object ?? null;
}

/** The shown object named `name` nearest to a station-frame point: { object, distance } or null. */
function nearestNamed(root, name, point, toStation) {
  const position = new THREE.Vector3();
  let best = null;
  root.traverse((object) => {
    if (object.name !== name || !shownWithin(object, root)) return;
    const distance = object.getWorldPosition(position).applyMatrix4(toStation).distanceTo(point);
    if (!best || distance < best.distance) best = { object, distance };
  });
  return best;
}

function shownWithin(object, top) {
  for (let current = object; current && current !== top.parent; current = current.parent) {
    if (!current.visible) return false;
  }
  return true;
}

function countersOf(spec) {
  return [...new Set(spec.acceptance.map((criterion) => criterion.check?.counter).filter(Boolean))];
}

/** Long enough for UNITS_NEEDED units at the slowest stated pace, with room to spare. */
function defaultSeconds(spec) {
  const steps = spec.process.steps.reduce((sum, step) => sum + step.duration, 0);
  const targets = spec.acceptance.map((criterion) => (criterion.check?.kind === 'unitInterval' ? criterion.check.target : 0));
  return Math.ceil(Math.max(steps, ...targets) * (UNITS_NEEDED + 1) * 1.25);
}

/** Times (s) at which status[counter] went up. */
export function counterTimes(samples, counter) {
  const times = [];
  for (let i = 1; i < samples.length; i += 1) {
    const before = samples[i - 1].status[counter];
    const now = samples[i].status[counter];
    if (typeof now === 'number' && now > (typeof before === 'number' ? before : 0)) times.push(samples[i].time);
  }
  return times;
}

/** Samples of each full unit: [{ from, to, samples }] between consecutive counter increments. */
export function unitWindows(samples, counter) {
  const times = counterTimes(samples, counter);
  const windows = [];
  for (let i = 0; i + 1 < times.length; i += 1) {
    const from = times[i];
    const to = times[i + 1];
    windows.push({ from, to, samples: samples.filter((sample) => sample.time > from && sample.time <= to) });
  }
  return windows;
}

/** Seconds spent in `states` within a window (each sample stands for the time until the next). */
function secondsIn(window, states) {
  let total = 0;
  window.samples.forEach((sample, i) => {
    const next = window.samples[i + 1]?.time ?? window.to;
    if (states.includes(sample.status.state)) total += next - sample.time;
  });
  return total;
}

const within = (value, target, tolerance) => Math.abs(value - target) <= target * tolerance + 1e-9;
const fmt = (seconds) => `${seconds.toFixed(2)} s`;
const mm = (metres) => `${(metres * 1000).toFixed(1)} mm`;

/**
 * Judges the criteria on a recording: { samples, report, placements? }. Without `placements`
 * (a recording made without the scene), partPlacement criteria are left notChecked.
 */
export function evaluateAcceptance(spec, recording) {
  return spec.acceptance.map((criterion) => {
    const base = { id: criterion.id, text: criterion.text, checkedBy: criterion.checkedBy };
    if (criterion.checkedBy !== 'code') return { ...base, result: 'notChecked', detail: 'for the visual reviewer' };
    return { ...base, ...judge(criterion.check, recording, unitCounter(spec, recording.samples)) };
  });
}

function judgePlacement(check, placements) {
  if (!placements) return { result: 'notChecked', detail: 'needs the running station (runAcceptance)' };
  if (!placements.length) return { result: 'fail', detail: 'no unit finished its work' };
  const problems = new Set();
  let worst = null;
  const measured = placements.map(({ time, parts }) => {
    let unitWorst = 0;
    check.parts.forEach((id) => {
      const entry = parts[id] ?? { missing: 'not measured' };
      if (entry.missing) {
        problems.add(`${id}: ${entry.missing}`);
        unitWorst = Infinity;
        return;
      }
      unitWorst = Math.max(unitWorst, entry.error);
      if (!worst || entry.error > worst.error) worst = { id, error: entry.error, time };
      if (entry.error > check.tolerance + 1e-9) problems.add(`${id} is ${mm(entry.error)} from its end pose (at ${time} s)`);
    });
    return unitWorst;
  });
  if (problems.size) return { result: 'fail', detail: [...problems].slice(0, 8).join('; '), measured };
  return {
    result: 'pass',
    detail: `${check.parts.length} parts in ${placements.length} unit(s); worst ${worst.id}, ${mm(worst.error)} off (limit ${mm(check.tolerance)})`,
    measured,
  };
}

function judge(check, { samples, report, placements, names }, counter) {
  switch (check.kind) {
    case 'unitInterval': {
      const times = counterTimes(samples, check.counter);
      if (times.length < 2) return { result: 'fail', detail: `only ${times.length} unit(s) left in ${fmt(samples.at(-1).time)}` };
      const gaps = times.slice(1).map((time, i) => time - times[i]);
      const bad = gaps.filter((gap) => !within(gap, check.target, check.tolerance));
      return {
        result: bad.length ? 'fail' : 'pass',
        detail: `${gaps.map(fmt).join(', ')} between units (target ${check.target} s ±${Math.round(check.tolerance * 100)}%)`,
        measured: gaps,
      };
    }
    case 'stateTime': {
      const windows = unitWindows(samples, check.counter);
      if (windows.length === 0) return { result: 'fail', detail: 'no full unit to measure' };
      const values = windows.map((window) => secondsIn(window, check.states));
      const bad = values.filter((value) => !within(value, check.target, check.tolerance));
      return {
        result: bad.length ? 'fail' : 'pass',
        detail: `${values.map(fmt).join(', ')} per unit in ${check.states.join(', ')} (target ${check.target} s ±${Math.round(check.tolerance * 100)}%)`,
        measured: values,
      };
    }
    case 'stepOrder': {
      const windows = unitWindows(samples, counter);
      const runs = windows.length ? windows : [{ samples }];
      for (const window of runs) {
        const labels = window.samples.map((sample) => String(sample.status.step ?? ''));
        let from = 0;
        for (const text of check.contains) {
          const at = labels.findIndex((label, i) => i >= from && label.includes(text));
          if (at < 0) return { result: 'fail', detail: `'${text}' not seen${from > 0 ? ' after the step before it' : ''}` };
          from = at + 1;
        }
      }
      return { result: 'pass', detail: `${check.contains.length} steps in order, in ${runs.length} unit(s)` };
    }
    case 'statusReaches': {
      const windows = unitWindows(samples, counter);
      const runs = windows.length ? windows : [{ samples }];
      // A number is a counter: it must end the unit at exactly this value (passing through it on the
      // way to more is a fail). Text must be shown at some point.
      const reached = (window) => {
        const values = window.samples.map((sample) => sample.status[check.field]);
        if (typeof check.value !== 'number') return values.includes(check.value);
        const numbers = values.filter((value) => typeof value === 'number');
        return numbers.length > 0 && Math.max(...numbers) === check.value;
      };
      const missed = runs.filter((window) => !reached(window));
      return missed.length
        ? { result: 'fail', detail: `'${check.field}' did not reach exactly ${check.value} in ${missed.length} of ${runs.length} unit(s)` }
        : { result: 'pass', detail: `'${check.field}' reached ${check.value} in ${runs.length} unit(s)` };
    }
    case 'statesSeen': {
      const seen = new Set(samples.map((sample) => sample.status.state));
      const missing = check.states.filter((state) => !seen.has(state));
      return missing.length ? { result: 'fail', detail: `never shown: ${missing.join(', ')}` } : { result: 'pass', detail: `all ${check.states.length} shown` };
    }
    case 'automaticChecks':
      return report.problems.length
        ? { result: 'fail', detail: report.problems.map((problem) => `${problem.check}: ${problem.message}`).join('; ') }
        : { result: 'pass', detail: 'no problems found' };
    case 'budget': {
      const over = report.triangles > check.triangles || report.meshes > check.meshes;
      return { result: over ? 'fail' : 'pass', detail: `${report.triangles} triangles, ${report.meshes} meshes (limit ${check.triangles}, ${check.meshes})` };
    }
    case 'partPlacement':
      return judgePlacement(check, placements);
    case 'objectNames':
      if (!names) return { result: 'notChecked', detail: 'needs the running station (runAcceptance)' };
      return names.missing.length
        ? { result: 'fail', detail: `no object named ${names.missing.map((id) => `'${id}'`).join(', ')} (at ${names.time} s)` }
        : { result: 'pass', detail: 'every equipment, tool, product, carrier, container and part id names an object' };
    default:
      return { result: 'notChecked', detail: `'${check.kind}' is not checked by code yet` };
  }
}

/** The counter that marks units: the one the spec's criteria use, else `completed` if the status has it. */
function unitCounter(spec, samples) {
  return countersOf(spec)[0] ?? (typeof samples.at(-1)?.status.completed === 'number' ? 'completed' : null);
}
