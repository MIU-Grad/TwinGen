import * as THREE from 'three';
import { robotOf } from '../station/kit/Robots.js';

/*
 * Automatic station checks: plain code, no AI. They run the same in the tests (Node) and in the
 * app (the test address, src/verify/TestAddress.js), and catch most mistakes before anyone looks
 * at a screenshot.
 *
 *   structureProblems(root)   once: every object named (the run counts triangles and meshes at every
 *                             sample and judges the budget on the busiest moment, D20)
 *   sceneProblems(root)       at one moment: invalid positions, below the floor, outside the
 *                             station's footprint, robots asked for targets they can't reach,
 *                             six-axis arms that jumped between configurations
 *   StationRun                drives a station's runtime with fixed time steps, samples
 *                             sceneProblems along the way and records the steps it went through
 *
 * A problem is { check, message, object? }. The checks that need a spec (cycle time, step order,
 * each part within 5 mm of its end pose) are in SpecChecks.js.
 */

/** Station budget (handbook "Quality bar", plan D20). */
export const STATION_BUDGET = Object.freeze({ triangles: 150_000, meshes: 1_200 });

/** The budget of what a runtime shows: a station's, or a line's (a station's for each of its stations, lineRuntime's stationCount). */
export function budgetFor(runtime) {
  const count = Math.max(1, Number(runtime?.stationCount) || 1);
  return { triangles: STATION_BUDGET.triangles * count, meshes: STATION_BUDGET.meshes * count };
}

/**
 * The line check of verify (step 1.4): a line's read-out (lineFields in kit/Line.js) at the end of
 * the checked run must say the line FINISHED its run: every unit released, and each one left the
 * last station or was rejected. A line that is still running then has a station that waits for
 * ever, holds for ever, or is far slower than its spec. `fields` are [[label, text], …] as the
 * test address gives them; null when they aren't a line's.
 */
export function lineRunCheck(fields, seconds) {
  const read = Object.fromEntries(fields ?? []);
  if (!('Line State' in read)) return null;
  const [released, runSize] = String(read['Units Released'] ?? '').split('/').map((value) => Number(value.trim()));
  const [completed, rejected] = String(read['Completed / Rejected'] ?? '').split('/').map((value) => Number(value.trim()));
  const finished = read['Line State'] === 'FINISHED';
  const result = { finished, state: read['Line State'], released, runSize, completed, rejected, seconds };
  if (finished) return { ...result, problem: null };
  const stations = fields.filter(([label]) => !['Line State', 'Latest Step', 'Units Released', 'Belts (units / room)', 'In Process', 'Completed / Rejected', 'Timeline'].includes(label));
  const where = stations.map(([label, text]) => `${label}: ${text}`).join('; ');
  // Everything released, the belts empty and every station waiting: the missing units were not
  // slow, they left the line uncounted (a reject bin whose station doesn't count `rejects`).
  const missing = released - completed - rejected;
  const beltsEmpty = String(read['Belts (units / room)'] ?? '').split('·').every((belt) => Number(belt.split('/')[0]) === 0);
  const allWaiting = stations.length > 0 && stations.every(([, text]) => String(text).startsWith('WAITING'));
  if (released >= runSize && missing > 0 && beltsEmpty && allWaiting) {
    return { ...result, lost: missing, problem: { check: 'lineRun', message: `${missing} of the ${runSize} units were lost: every unit was released, the belts are empty and every station is waiting, yet ${completed} completed and ${rejected} rejected. A station kept ${missing === 1 ? 'one' : 'them'} back (a reject bin?) without counting ${missing === 1 ? 'it' : 'them'} in status.rejects (handbook 14.1). (${where})`, time: seconds, count: 1 } };
  }
  return { ...result, problem: { check: 'lineRun', message: `the run of ${runSize} didn't finish in ${seconds} s: ${completed} completed, ${rejected} rejected, ${released} released (${where})`, time: seconds, count: 1 } };
}

/** How each check is described in reports. */
export const CHECKS = Object.freeze({
  unnamed: 'Every object has a name',
  budget: 'Within the triangle and mesh budget',
  invalid: 'No invalid (NaN or infinite) positions',
  belowFloor: 'Nothing below the floor',
  outside: 'Nothing outside the station footprint',
  unreachable: 'Every robot target is reachable',
  jump: 'No robot jumps between configurations',
  noProgress: 'The cycle runs',
  stalled: 'No step takes suspiciously long',
});

const MAX_LISTED = 8;

/** Where an object sits in the station: 'ScaraRobot › J1 › Link 1'. */
export function objectPath(object, root) {
  const names = [];
  for (let current = object; current && current !== root.parent; current = current.parent) {
    names.unshift(current.name || `(unnamed ${current.type})`);
  }
  return names.join(' › ');
}

function isShown(object, root) {
  for (let current = object; current && current !== root.parent; current = current.parent) {
    if (!current.visible) return false;
  }
  return true;
}

/** Triangles and meshes under root (hidden ones included: they still cost memory). */
export function countGeometry(root) {
  let triangles = 0;
  let meshes = 0;
  root.traverse((object) => {
    if (!object.isMesh || !object.geometry) return;
    meshes += 1;
    const { index, attributes } = object.geometry;
    triangles += Math.floor((index ? index.count : attributes.position?.count ?? 0) / 3) * (object.isInstancedMesh ? object.count : 1);
  });
  return { triangles, meshes };
}

/** Checks that need doing once: names and budget. */
export function structureProblems(root, { budget = STATION_BUDGET } = {}) {
  const problems = [];
  const unnamed = [];
  root.traverse((object) => {
    if (!object.name) unnamed.push(objectPath(object, root));
  });
  if (unnamed.length) {
    problems.push({
      check: 'unnamed',
      message: `${unnamed.length} object(s) without a name, e.g. ${unnamed.slice(0, MAX_LISTED).join('; ')}`,
    });
  }
  const { triangles, meshes } = countGeometry(root);
  if (triangles > budget.triangles) problems.push({ check: 'budget', message: `${triangles} triangles (budget ${budget.triangles})` });
  if (meshes > budget.meshes) problems.push({ check: 'budget', message: `${meshes} meshes (budget ${budget.meshes})` });
  return { problems, triangles, meshes };
}

/** The footprint a station declared (createStationBase keeps it), or null. */
export function findBounds(root) {
  let bounds = null;
  root.traverse((object) => {
    if (!bounds && object.userData?.stationBounds) bounds = object.userData.stationBounds;
  });
  return bounds;
}

/** The kit robots in a station (see robotOf in kit/Robots.js). */
export function findRobots(root) {
  const robots = [];
  root.traverse((object) => {
    const robot = robotOf(object);
    if (robot) robots.push({ name: object.name, robot });
  });
  return robots;
}

/**
 * Checks for one moment. Positions are in the station's own space (its root), so a station
 * placed anywhere in a line is checked the same way.
 *   floorY     the floor height (0)
 *   tolerance  how far below the floor a mesh may reach (sinking into the slab a little)
 *   bounds     the footprint { minX, maxX, minZ, maxZ }; found from createStationBase if left out
 *   margin     how far past the footprint a mesh may reach
 */
export function sceneProblems(root, { floorY = 0, tolerance = 0.005, bounds = findBounds(root), margin = 0.05 } = {}) {
  const problems = [];
  root.updateMatrixWorld(true);
  const toStation = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const matrix = new THREE.Matrix4();
  const box = new THREE.Box3();
  const position = new THREE.Vector3();

  root.traverse((object) => {
    object.getWorldPosition(position);
    if (!Number.isFinite(position.x + position.y + position.z)) {
      problems.push({ check: 'invalid', message: 'position is not a number', object: objectPath(object, root) });
      return;
    }
    if (!object.isMesh || !object.geometry || !isShown(object, root)) return;
    const geometry = object.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (geometry.boundingBox.isEmpty()) return;
    box.copy(geometry.boundingBox).applyMatrix4(matrix.multiplyMatrices(toStation, object.matrixWorld));
    const path = objectPath(object, root);
    if (!object.userData.floor && box.min.y < floorY - tolerance) {
      problems.push({ check: 'belowFloor', message: `reaches ${(floorY - box.min.y).toFixed(3)} m below the floor`, object: path });
    }
    if (bounds) {
      const over = Math.max(bounds.minX - box.min.x, box.max.x - bounds.maxX, bounds.minZ - box.min.z, box.max.z - bounds.maxZ);
      if (over > margin) problems.push({ check: 'outside', message: `reaches ${over.toFixed(3)} m past the station footprint`, object: path });
    }
  });

  findRobots(root).forEach(({ name, robot }) => {
    const { state } = robot;
    if (state?.reachable === false) {
      const target = ['x', 'y', 'z'].map((key) => state[key].toFixed(3)).join(', ');
      problems.push({ check: 'unreachable', message: `target (${target}) is out of reach`, object: name });
    }
    // Six-axis arms count the moves where a joint turned far more than the tool moved.
    if (state?.jumps > 0) {
      const { joint, degrees, at } = state.lastJump;
      const where = at.map((value) => value.toFixed(3)).join(', ');
      problems.push({ check: 'jump', message: `jumped ${state.jumps}× (last: ${joint} turned ${degrees}° in one move, near ${where})`, object: name });
    }
  });
  return problems;
}

/** A status object reduced to its plain values (a status may reference meshes: never copy it whole). */
export function plainStatus(status) {
  const plain = {};
  Object.entries(status ?? {}).forEach(([key, value]) => {
    if (['string', 'number', 'boolean'].includes(typeof value)) plain[key] = value;
  });
  return plain;
}

/**
 * Runs a station's runtime (from its manifest) with fixed time steps and keeps every check.
 *   readStatus     () => the latest status object (the app keeps it as runtime.latest)
 *   step           seconds per update (1/30, like a frame)
 *   sampleEvery    seconds between scene checks
 *   stallSeconds   a step showing longer than this is reported (as a warning)
 * Time starts at 0 when the run is made; the runtime is started at speed 1.
 */
export class StationRun {
  constructor(runtime, { readStatus, step = 1 / 30, sampleEvery = 0.5, stallSeconds = 60, budget = STATION_BUDGET, checks = {} } = {}) {
    this.runtime = runtime;
    this.readStatus = readStatus ?? (() => runtime.latest?.status);
    this.step = step;
    this.sampleEvery = sampleEvery;
    this.stallSeconds = stallSeconds;
    this.checks = checks;
    this.frame = 0;
    this.nextSample = 0;
    this.transitions = [];
    this.found = new Map();
    this.budget = budget;
    this.structure = structureProblems(runtime.root, { budget });
    // The budget is judged on the busiest moment (products are made during the cycle), in report().
    this.structure.problems.filter((problem) => problem.check !== 'budget').forEach((problem) => this.note(problem));
    this.peak = { triangles: this.structure.triangles, meshes: this.structure.meshes, time: 0 };
    runtime.setSpeed(1);
    runtime.start();
    this.record();
    this.sample();
  }

  /** Simulated seconds since the run started. */
  get time() {
    return this.frame * this.step;
  }

  /** Runs the station until `time` (never backwards). */
  advanceTo(time) {
    while (this.time < time - 1e-9) {
      this.runtime.update(this.step);
      this.frame += 1;
      this.record();
      if (this.time >= this.nextSample - 1e-9) this.sample();
    }
  }

  advance(seconds) {
    this.advanceTo(this.time + seconds);
  }

  // The same problem on the same object is kept once, with when it was first seen and how often.
  note(problem) {
    const key = `${problem.check}|${problem.object ?? ''}`;
    const known = this.found.get(key);
    if (known) known.count += 1;
    else this.found.set(key, { ...problem, time: Number(this.time.toFixed(2)), count: 1 });
  }

  sample() {
    this.nextSample = this.time + this.sampleEvery;
    sceneProblems(this.runtime.root, this.checks).forEach((problem) => this.note(problem));
    const { triangles, meshes } = countGeometry(this.runtime.root);
    if (triangles > this.peak.triangles || meshes > this.peak.meshes) {
      this.peak = { triangles: Math.max(triangles, this.peak.triangles), meshes: Math.max(meshes, this.peak.meshes), time: Number(this.time.toFixed(2)) };
    }
  }

  record() {
    const status = this.readStatus() ?? {};
    const state = status.state == null ? '' : String(status.state);
    const label = status.step == null ? '' : String(status.step);
    const last = this.transitions[this.transitions.length - 1];
    if (last && last.state === state && last.step === label) return;
    this.transitions.push({ time: Number(this.time.toFixed(2)), state, step: label });
  }

  /** Everything found so far, as plain data (safe to send out of the page or write to a file). */
  report() {
    const problems = [...this.found.values()];
    const { peak, budget } = this;
    if (peak.triangles > budget.triangles) problems.push({ check: 'budget', message: `${peak.triangles} triangles at the busiest moment (budget ${budget.triangles})`, time: peak.time, count: 1 });
    if (peak.meshes > budget.meshes) problems.push({ check: 'budget', message: `${peak.meshes} meshes at the busiest moment (budget ${budget.meshes})`, time: peak.time, count: 1 });
    const warnings = [];
    if (this.time >= 10 && this.transitions.length < 3) {
      problems.push({ check: 'noProgress', message: `only ${this.transitions.length} step(s) in ${this.time.toFixed(1)} s: the cycle doesn't seem to run`, time: 0, count: 1 });
    }
    this.transitions.forEach((entry, index) => {
      const end = this.transitions[index + 1]?.time ?? this.time;
      // A line that FINISHED its run rests on its last step: that is the end, not a stall.
      if (entry.state === 'FINISHED') return;
      if (end - entry.time > this.stallSeconds) {
        warnings.push({ check: 'stalled', message: `"${entry.step}" showed for ${(end - entry.time).toFixed(1)} s`, time: entry.time, count: 1 });
      }
    });
    return {
      time: Number(this.time.toFixed(2)),
      triangles: peak.triangles,
      meshes: peak.meshes,
      problems,
      warnings,
      steps: [...new Set(this.transitions.map((entry) => entry.step))],
      transitions: this.transitions,
      status: plainStatus(this.readStatus()),
    };
  }
}
