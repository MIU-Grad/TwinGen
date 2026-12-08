import { StationRun, plainStatus } from './StationChecks.js';

/*
 * Checks a running station against its spec's acceptance criteria (section 8 of the spec).
 *
 *   runAcceptance(runtime, spec, { readStatus }) drives the station at speed 1 in fixed steps
 *   (StationRun) until enough units have left, recording its status every frame, then
 *   evaluateAcceptance(spec, recording) judges each criterion.
 *
 * Each result: { id, text, checkedBy, result: 'pass' | 'fail' | 'notChecked', detail }.
 * 'reviewer' criteria are left to the visual reviewer; 'partPlacement' is not checked by code yet.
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
  let increments = 0;
  let last = samples[0].status[counter];
  while (run.time < limit - 1e-9 && (counter === null || increments < UNITS_NEEDED)) {
    run.advance(run.step);
    const status = plainStatus(readStatus());
    samples.push({ time: Number(run.time.toFixed(4)), status });
    if (counter !== null && status[counter] !== last) {
      if (typeof status[counter] === 'number' && status[counter] > (last ?? 0)) increments += 1;
      last = status[counter];
    }
  }
  return evaluateAcceptance(spec, { samples, report: run.report() });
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

export function evaluateAcceptance(spec, { samples, report }) {
  return spec.acceptance.map((criterion) => {
    const base = { id: criterion.id, text: criterion.text, checkedBy: criterion.checkedBy };
    if (criterion.checkedBy !== 'code') return { ...base, result: 'notChecked', detail: 'for the visual reviewer' };
    return { ...base, ...judge(criterion.check, samples, report, unitCounter(spec, samples)) };
  });
}

function judge(check, samples, report, counter) {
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
    default:
      return { result: 'notChecked', detail: `'${check.kind}' is not checked by code yet` };
  }
}

/** The counter that marks units: the one the spec's criteria use, else `completed` if the status has it. */
function unitCounter(spec, samples) {
  return countersOf(spec)[0] ?? (typeof samples.at(-1)?.status.completed === 'number' ? 'completed' : null);
}
