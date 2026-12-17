/*
 * The check of a part that was replaced by another kind of thing (D47, section 28): a gripper by
 * a suction tool, a drill by a laser. What the part does differently is the point of the edit, so
 * its own station may take other steps and other times. What must hold:
 *
 *   on the line     every other station does the same work, the same units come out, and each unit
 *                   leaves the edited station looking as it did before;
 *   on the station  (run alone) the approved criteria still pass; whatever the old part carried is
 *                   still carried, and the new part touches it; nothing the machine moves cuts into
 *                   anything else deeper than before; nothing hangs in the air or jumps;
 *   in the scene    the old part is gone, and nothing outside its machine changed.
 *
 *   checkReplace(input) → { problems, also, changed, lineSeconds, facts, known }   facts: for the agent and the
 *                         user; known: what it found out about the old line, to give with the next try
 *   measure(input)      → { moment, objects, between } for the agent at work
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { runAcceptance } from '../../src/verify/SpecChecks.js';
import { findRobots } from '../../src/verify/StationChecks.js';
import { between, solid } from './contact.mjs';
import { openAt } from './moment.mjs';
import { Run, STEP, openStation } from './run-line.mjs';
import { compare, scopeOf, targetOf } from './scene-diff.mjs';

const LONGEST = 3600; // seconds of line time
const WATCH = 120; // seconds of a station alone, at most, until two units have left
const EVERY = 3; // frames between two close looks
const TOUCHING = 0.003; // a held part may be this far from what holds it
const CUTS = 0.005; // and this deep in it (pads and cups give way)
const DEEPER = 0.003; // than before: how much deeper a machine may go into something else
const JUMP = 0.012; // metres in one frame
const MAX_LISTED = 6;
const mm = (metres) => `${(metres * 1000).toFixed(1)} mm`;
const s = (seconds) => `${seconds.toFixed(1)} s`;

const listed = (names) => {
  const unique = [...new Set(names)];
  return unique.slice(0, MAX_LISTED).join('; ') + (unique.length > MAX_LISTED ? `; and ${unique.length - MAX_LISTED} more` : '');
};

function isShown(object, root) {
  for (let node = object; node && node !== root.parent; node = node.parent) if (!node.visible) return false;
  return true;
}

/** An object's named path inside the station, as scene-diff.mjs counts it. */
function pathOf(object, root) {
  const steps = [];
  for (let node = object; node && node !== root; node = node.parent) {
    const index = node.parent.children.filter((child) => child.name === node.name).indexOf(node);
    steps.unshift({ name: node.name, index });
  }
  return steps;
}
const textOf = (steps) => steps.map((step) => step.name).join(' › ');
const keyOf = (steps) => steps.map(({ name, index }) => `${name}#${index}`).join('/');

/** Every mesh shown in a station now: what it belongs to, where it is. */
function meshesOf(root, { target, products }) {
  root.updateMatrixWorld(true);
  const found = [];
  root.traverseVisible((mesh) => {
    if (!mesh.isMesh || !mesh.geometry?.attributes.position || mesh.userData.floor) return;
    const steps = mesh.userData.benchPath ?? pathOf(mesh, root);
    const at = steps.findIndex((step) => products.has(step.name));
    found.push({
      mesh,
      steps,
      product: at >= 0 ? steps[at].name : null,
      mine: at < 0 && ['part', 'machine', 'also'].includes(scopeOf({ station: target.station, path: steps, product: false }, target)),
    });
  });
  return found;
}

/** The outermost shown objects of the product in a station: what is carried, placed or on a belt. */
function productsIn(root, products) {
  const found = [];
  const visit = (object) => {
    if (!object.visible) return;
    if (object !== root && products.has(object.name)) found.push(object);
    else object.children.forEach(visit);
  };
  visit(root);
  return found;
}

const centre = (object) => new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());

/** How a station does its work for two units: steps, what is carried and how, what cuts into what, jumps. */
async function watch(folder, { target, products, counter, changed = null }) {
  const { runtime, read } = await openStation(folder, target.station);
  const { root } = runtime;
  const steps = [];
  const exits = [];
  const held = new Map(); // product part → { gap, depth, by, step }
  const cuts = new Map(); // other thing → { depth, by, step, product }
  const jumps = new Map(); // product part → { count, step, distance }
  let lastPlaces = new Map();
  let lastLook = null;
  runtime.start();
  let count = Number(read()[counter]) || 0;
  for (let frame = 0; frame * STEP < WATCH && exits.length < 2; frame += 1) {
    const time = frame * STEP;
    const status = read();
    if (steps.at(-1)?.step !== status.step) steps.push({ step: String(status.step), at: time });
    root.updateMatrixWorld(true);

    const places = new Map(productsIn(root, products).map((object) => [object, object.getWorldPosition(new THREE.Vector3())]));
    const movers = [];
    const meshes = frame % EVERY === 0 ? meshesOf(root, { target, products }) : null;
    const mine = meshes?.filter((item) => item.mine).map((item) => ({ ...item, place: item.mesh.getWorldPosition(new THREE.Vector3()) }));
    if (meshes) {
      const before = lastLook?.places;
      mine.forEach((item) => {
        const was = lastLook?.mine.get(item.mesh);
        if (was) item.moved = item.place.clone().sub(was);
        if (item.moved?.length() > 0.004) movers.push(item);
      });
      // Carried: it moves as the machine moves, close to it.
      places.forEach((place, object) => {
        const was = before?.get(object);
        const moved = was && place.clone().sub(was);
        if (!moved || moved.length() < 0.004) return;
        const at = centre(object);
        const carriers = movers.filter((item) => item.moved.distanceTo(moved) < 0.0015 + moved.length() * 0.2);
        if (!carriers.some((item) => new THREE.Box3().setFromObject(item.mesh).distanceToPoint(at) < 0.15)) return;
        const seen = held.get(object.name);
        // Once well under way, and twice at most: every pair of surfaces is measured.
        if (seen && (seen.looks >= 2 || seen.step === status.step)) return;
        const best = { gap: Infinity, depth: 0, by: null };
        const parts = [];
        object.traverseVisible((mesh) => { if (mesh.isMesh) parts.push(solid(mesh)); });
        // Close first; how far off it is only matters when nothing is.
        for (const near of [0.005, 0.06]) carriers.forEach((item) => {
          if (near > 0.01 && best.gap < near) return;
          const tool = solid(item.mesh);
          parts.forEach((part) => {
            const found = between(tool, part, near);
            if (found.gap < best.gap) Object.assign(best, { gap: found.gap, by: item.steps.at(-1).name });
            if (found.depth > best.depth) Object.assign(best, { depth: found.depth, deepest: item.steps.at(-1).name });
          });
        });
        const worst = seen && seen.gap > best.gap ? seen : best;
        held.set(object.name, { ...worst, depth: Math.max(best.depth, seen?.depth ?? 0), deepest: best.depth >= (seen?.depth ?? 0) ? best.deepest : seen.deepest, step: status.step, looks: (seen?.looks ?? 0) + 1 });
      });

      // What the machine's moving parts and the changed ones reach into.
      const reach = mine.filter((item) => item.moved?.length() > 1e-4 || (frame === 0 && changed?.has(keyOf(item.steps))));
      const carried = new Set([...held].filter(([, { step }]) => step === status.step).map(([name]) => name));
      const others = meshes.filter((item) => !item.mine && !carried.has(item.product)).map((item) => ({ ...item, solid: solid(item.mesh) }));
      reach.forEach((item) => {
        const tool = solid(item.mesh);
        others.forEach((other) => {
          if (!tool.box.intersectsBox(other.solid.box)) return;
          const { depth } = between(tool, other.solid, 0);
          const name = other.product ? `${other.product} (${other.steps.at(-1).name})` : textOf(other.steps);
          if (depth > 0.002 && depth > (cuts.get(name)?.depth ?? 0)) cuts.set(name, { depth, by: item.steps.at(-1).name, step: status.step, product: Boolean(other.product) });
        });
      });
      lastLook = { places: new Map([...places].map(([object, place]) => [object, place.clone()])), mine: new Map(mine.map((item) => [item.mesh, item.place])) };
    }

    // A part of the product that jumps: it moves far in one frame, and nothing carries it.
    const drive = findRobots(root).map(({ robot }) => robot.tool?.getWorldPosition(new THREE.Vector3())).filter(Boolean);
    places.forEach((place, object) => {
      const was = lastPlaces.get(object);
      const distance = was ? place.distanceTo(was) : 0;
      if (distance < JUMP) return;
      const moved = place.clone().sub(was);
      const carried = drive.some((tool, i) => lastPlaces.drive?.[i] && tool.clone().sub(lastPlaces.drive[i]).distanceTo(moved) < distance * 0.4);
      if (carried) return;
      const seen = jumps.get(object.name) ?? { count: 0, distance: 0 };
      jumps.set(object.name, { count: seen.count + 1, distance: Math.max(seen.distance, distance), step: status.step });
    });
    lastPlaces = places;
    lastPlaces.drive = drive;

    runtime.update(STEP);
    const now = Number(read()[counter]) || 0;
    if (now > count) exits.push(time + STEP);
    count = now;
  }
  const unit = exits.length === 2 ? exits[1] - exits[0] : null;
  return {
    unit,
    steps: steps.map(({ step, at }, i) => ({ step, at, seconds: (steps[i + 1]?.at ?? null) && steps[i + 1].at - at })).filter((step) => !exits.length || step.at <= exits[0]),
    held, cuts, jumps,
  };
}

/** New pieces that touch nothing: every changed mesh must hang together with the rest of its machine or a neighbour. */
async function floating(folder, { target, products, changed }) {
  const { runtime } = await openStation(folder, target.station);
  const all = meshesOf(runtime.root, { target, products }).filter((item) => !item.product).map((item) => ({ ...item, solid: solid(item.mesh), fresh: changed.has(keyOf(item.steps)) }));
  const held = new Set(all.filter((item) => !item.fresh));
  let open = all.filter((item) => item.fresh);
  for (let grew = true; grew && open.length;) {
    const next = open.filter((item) => [...held].some((other) => between(item.solid, other.solid, TOUCHING).gap < TOUCHING));
    next.forEach((item) => held.add(item));
    open = open.filter((item) => !next.includes(item));
    grew = next.length > 0;
  }
  return open.map((item) => textOf(item.steps));
}

/** The steps a station does, without the waiting, which depends on the others. */
const work = (steps) => steps.map(({ step }) => String(step)).filter((step) => !/^(waiting|holding)\b/i.test(step)).filter((step, i, all) => step !== all[i - 1]);

/** How a unit looks on the belt after a station: its meshes in its own frame. */
function unitLook(object) {
  object.updateMatrixWorld(true);
  const back = new THREE.Matrix4().copy(object.matrixWorld).invert();
  const spot = new THREE.Vector3();
  const found = [];
  object.traverseVisible((mesh) => {
    if (!mesh.isMesh) return;
    mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox();
    mesh.geometry.boundingBox.getCenter(spot).applyMatrix4(mesh.matrixWorld).applyMatrix4(back);
    found.push({ name: mesh.name, at: spot.toArray(), color: [mesh.material].flat()[0].color?.getHexString() });
  });
  return found.sort((a, b) => a.name.localeCompare(b.name) || a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.at[2] - b.at[2]);
}

function unitDifference(before, after) {
  if (before.length !== after.length) return `it has ${after.length} visible pieces, it had ${before.length}`;
  const at = before.findIndex((piece, i) => piece.name !== after[i].name || piece.color !== after[i].color || piece.at.some((value, axis) => Math.abs(value - after[i].at[axis]) > 0.003));
  return at < 0 ? null : `its "${before[at].name}" is not as it was`;
}

/** Every unit the line puts on a belt, in order, with how it looks then. */
class UnitWatch {
  constructor(run, products) {
    Object.assign(this, { run, products, riding: new Set(), looks: [] });
  }

  note() {
    const riding = new Set(this.run.runtime.root.children.filter((child) => this.products.has(child.name)));
    riding.forEach((unit) => { if (!this.riding.has(unit)) this.looks.push(unitLook(unit)); });
    this.riding = riding;
  }
}

const counts = ({ status }) => `${status.completed} completed and ${status.rejected} rejected of ${status.released}`;

const finish = (run, units) => {
  while (!run.finished && run.time < LONGEST) {
    run.advance();
    units.note();
  }
};

/** Everything the check needs of the old line, as plain data: worked out once and handed back for the next try. */
async function knowOld(folder, { how, spec, judge, run }) {
  const was = await watch(folder, { ...how, changed: null });
  const failed = [...await judge(folder, spec)].filter(([, result]) => result.result === 'fail').map(([id]) => id);
  const units = new UnitWatch(run, how.products);
  finish(run, units);
  run.look();
  return {
    unit: was.unit, held: [...was.held], cuts: [...was.cuts], jumps: [...was.jumps],
    failed, seconds: run.time, counts: counts(run), steps: run.steps.map(work), looks: units.looks, found: [...run.found.keys()],
  };
}

export async function checkReplace({ before: beforeFolder, after: afterFolder, target: asked, stations, products: ids, known = null }) {
  const started = Date.now();
  const target = targetOf(asked);
  const products = new Set(ids);
  const specOf = (folder) => JSON.parse(readFileSync(path.join(folder, target.station, 'spec.json'), 'utf8'));
  const [oldSpec, newSpec] = [specOf(beforeFolder), specOf(afterFolder)];
  const counter = oldSpec.acceptance.map((criterion) => criterion.check?.counter).find(Boolean) ?? 'completed';
  const mine = stations.findIndex((station) => station.folder === target.station);
  const { code } = stations[mine];
  const problems = [];
  const notes = [];
  const fail = (message) => ({ problems: [message], also: [], changed: 0, facts: null, ms: Date.now() - started });

  // ---- The scene at rest: what is new, what is gone, what is not this machine's ----
  const before = new Run(beforeFolder, { stations, products });
  const after = new Run(afterFolder, { stations, products });
  await before.build();
  try {
    await after.build();
  } catch (error) {
    return fail(`The line can't be built any more: ${error.message}`);
  }
  const oldLook = before.look();
  const changes = compare(oldLook, after.look());
  const scopes = { part: [], machine: [], also: [], outside: [] };
  const changed = new Set();
  changes.forEach(({ where, what }) => {
    if (where.product && what.join() === 'position') return;
    const scope = scopeOf(where, target);
    scopes[scope].push({ where, what });
    if (scope !== 'outside' && !what.includes('removed')) changed.add(keyOf(where.path));
  });
  const nameOf = ({ where, what }) => `${[where.station, textOf(where.path)].filter(Boolean).join(' › ')} (${what.join(', ')})`;
  if (scopes.outside.length) problems.push(`These parts changed too, and they are neither the chosen part nor its machine, nor named in "also": ${listed(scopes.outside.map(nameOf))}`);
  const oldParts = [...oldLook.values()].filter(({ where }) => where.station === target.station && scopeOf(where, target) === 'part').length;
  const gone = [...scopes.part, ...scopes.machine].filter(({ what }) => what.includes('removed') || what.includes('shape')).length;
  if (oldParts && !gone) problems.push('The old part is still there in full: take what it consisted of out of the scene (removeFromParent), then build the new one in its place');
  const hidden = [...scopes.part, ...scopes.machine].filter(({ where, what }) => what.join() === 'material' && !after.look().get(`${where.station}/${keyOf(where.path)}`)?.material.endsWith('true'));
  if (hidden.length) problems.push(`These old pieces are only hidden; take them out with removeFromParent: ${listed(hidden.map(nameOf))}`);

  // ---- The station alone ----
  const how = { target, products, counter, changed };
  const judge = async (folder, spec) => {
    const { runtime, read } = await openStation(folder, target.station);
    return new Map(runAcceptance(runtime, spec, { readStatus: read }).map((result) => [result.id, result]));
  };
  const old = known ?? await knowOld(beforeFolder, { how, spec: oldSpec, judge, run: before });
  const was = { held: new Map(old.held), cuts: new Map(old.cuts), jumps: new Map(old.jumps) };
  let now;
  try {
    now = await watch(afterFolder, how);
  } catch (error) {
    return fail(`${code} stops with an error on its own: ${error.message}`);
  }
  was.held.forEach((_, name) => {
    if (!now.held.has(name)) problems.push(`${name} was carried by this machine and no longer is: it has to be picked up, carried and put down as before`);
  });
  now.held.forEach(({ gap, depth, by, deepest, step }, name) => {
    const earlier = was.held.get(name);
    if (gap > TOUCHING) problems.push(`During "${step}" ${name} floats: the nearest piece that moves with it (${by ?? 'none within 60 mm'}) is ${Number.isFinite(gap) ? mm(gap) : 'more than 60 mm'} away. What holds it must touch it`);
    if (depth > Math.max(CUTS, (earlier?.depth ?? 0) + 0.001)) problems.push(`During "${step}" ${deepest} is ${mm(depth)} inside ${name}, which it carries`);
  });
  now.cuts.forEach(({ depth, by, step, product }, name) => {
    const earlier = was.cuts.get(name)?.depth ?? 0;
    if (depth <= Math.max(CUTS, earlier + DEEPER)) return;
    const text = `During "${step}" ${by} goes ${mm(depth)} into ${name}${earlier ? ` (the old part: ${mm(earlier)})` : ''}`;
    // Carried parts are judged above. A drill belongs in the workpiece, so the agent judges that.
    if (!product) problems.push(text);
    else if (![...now.held.keys()].some((held) => name.startsWith(`${held} (`))) notes.push(`${text}. Right only if the new tool works inside the part`);
  });
  now.jumps.forEach(({ count, distance, step }, name) => {
    if (count > (was.jumps.get(name)?.count ?? 0)) problems.push(`${name} jumps ${mm(distance)} in one frame at "${step}", with nothing moving it`);
  });
  const loose = await floating(afterFolder, how);
  if (loose.length) problems.push(`These new pieces touch nothing, so they hang in the air: ${listed(loose)}`);

  // ---- The approved criteria, on the station alone ----
  try {
    (await judge(afterFolder, newSpec)).forEach((result, id) => {
      if (result.result === 'fail' && !old.failed.includes(id)) problems.push(`The station no longer meets "${result.text}": ${result.detail}`);
    });
  } catch (error) {
    return fail(`${code} stops with an error on its own: ${error.message}`);
  }

  // ---- The whole line ----
  const units = new UnitWatch(after, products);
  try {
    finish(after, units);
  } catch (error) {
    return fail(`The line stops with an error after ${after.time.toFixed(0)} s: ${error.message}`);
  }
  if (!after.finished) problems.push(`The line doesn't finish its run any more: after ${LONGEST} s it has ${counts(after)}`);
  else if (old.counts !== counts(after)) problems.push(`The run now ends with ${counts(after)}; it was ${old.counts}`);
  else {
    stations.forEach(({ code: other }, i) => {
      if (i === mine) return;
      const fresh = work(after.steps[i]);
      const at = old.steps[i].findIndex((step, n) => step !== fresh[n]);
      if (at >= 0) problems.push(`${other} no longer does the same work: it did "${old.steps[i][at]}", now "${fresh[at] ?? 'nothing'}"`);
    });
    // Units reach the belts in another order when the times differ, so each belt's looks are compared as a set.
    const sorted = (looks) => looks.map((look) => JSON.stringify(look.map(({ name, color }) => [name, color]))).sort();
    const [earlier, fresh] = [sorted(old.looks), sorted(units.looks)];
    if (earlier.join() !== fresh.join()) problems.push('The units on the belts no longer look as they did after each station');
    else {
      const unmatched = units.looks.find((look) => !old.looks.some((other) => !unitDifference(other, look)));
      if (unmatched) problems.push(`A unit leaves ${code} different from before: ${unitDifference(old.looks.find((other) => other.length === unmatched.length), unmatched)}`);
    }
  }
  after.look();
  after.found.forEach((problem, key) => {
    if (!old.found.includes(key)) problems.push(`${problem.object ? `${problem.object} ` : ''}${problem.message}`);
  });

  const round = (value) => (value == null ? null : Math.round(value * 10) / 10);
  return {
    problems,
    also: [...new Set(scopes.also.map(({ where }) => where.path.find((step) => target.also.includes(step.name))?.name))].filter(Boolean),
    changed: changes.length,
    lineSeconds: Math.round(after.time),
    facts: {
      station: code,
      unitSeconds: { before: round(old.unit), after: round(now.unit) },
      lineSeconds: { before: Math.round(old.seconds), after: Math.round(after.time) },
      carried: [...now.held].map(([name, { gap, depth, by, step }]) => `${name}, seen during "${step}": ${depth > 0 ? `${by} presses ${mm(depth)} into it` : `${by} is ${mm(gap)} from it`}`),
      steps: now.steps.map(({ step, seconds }) => (seconds == null ? step : `${step} (${s(seconds)})`)),
      notes,
    },
    known: old,
    ms: Date.now() - started,
  };
}

const list = (vector) => vector.toArray().map((value) => Number(value.toFixed(4)));

/** Where named things are at one moment of the station alone, in its own frame, and how close they come. */
export async function measure({ folder, target: asked, moment, objects, pairs = [] }) {
  const target = targetOf(asked);
  const { runtime, at } = await openAt(() => openStation(folder, target.station), moment);
  const { root } = runtime;
  root.updateMatrixWorld(true);
  const named = (name) => {
    const found = [];
    root.traverse((object) => { if (object.name === name) found.push(object); });
    return found.sort((a, b) => isShown(b, root) - isShown(a, root));
  };
  const toStation = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const result = objects.slice(0, 24).map((name) => {
    const found = named(name);
    if (!found.length) return { name, missing: true };
    return {
      name,
      ...(found.length > 1 ? { count: found.length } : {}),
      places: found.slice(0, 4).map((object) => {
        const box = new THREE.Box3().setFromObject(object).applyMatrix4(toStation);
        return {
          in: textOf(pathOf(object, root).slice(0, -1)) || '(the station)',
          shown: isShown(object, root),
          origin: list(object.getWorldPosition(new THREE.Vector3()).applyMatrix4(toStation)),
          ...(box.isEmpty() ? {} : { from: list(box.min), to: list(box.max), size: list(box.getSize(new THREE.Vector3())) }),
        };
      }),
    };
  });
  const solids = (name) => {
    const found = [];
    named(name).filter((object) => isShown(object, root)).forEach((object) => object.traverseVisible((mesh) => { if (mesh.isMesh) found.push(solid(mesh)); }));
    return found;
  };
  const apart = pairs.slice(0, 8).map(([a, b]) => {
    const best = { gap: Infinity, depth: 0 };
    solids(a).forEach((one) => solids(b).forEach((other) => {
      const { gap, depth } = between(one, other, 0.2);
      if (gap < best.gap) Object.assign(best, { gap, nearest: `${one.mesh.name} – ${other.mesh.name}` });
      if (depth > best.depth) Object.assign(best, { depth, deepest: `${one.mesh.name} – ${other.mesh.name}` });
    }));
    return { pair: [a, b], ...(best.depth > 0 ? { overlap: mm(best.depth), between: best.deepest } : { gap: Number.isFinite(best.gap) ? mm(best.gap) : 'more than 200 mm', between: best.nearest }) };
  });
  const tree = objects.length ? undefined : (() => {
    const names = [];
    const visit = (object, depth) => {
      if (names.length < 220) names.push(`${'  '.repeat(depth)}${object.name}${isShown(object, root) ? '' : ' (hidden)'}`);
      object.children.forEach((child) => visit(child, depth + 1));
    };
    root.traverse((object) => { if (object.name === target.machine && object.parent === root) visit(object, 0); });
    return names;
  })();
  return {
    moment: at,
    robots: findRobots(root).map(({ name, robot }) => ({ name, toolPoint: ['x', 'y', 'z'].map((key) => Number(robot.state[key].toFixed(4))), yaw: Number((robot.state.yaw ?? 0).toFixed(3)), reachable: robot.state.reachable !== false })),
    objects: result,
    ...(apart.length ? { between: apart } : {}),
    ...(tree ? { machine: tree } : {}),
  };
}

