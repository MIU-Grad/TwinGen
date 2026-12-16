import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createKitMaterials } from '../station/kit/Materials.js';
import { createCartesianGantry, createScaraRobot, createSixAxisArm } from '../station/kit/Robots.js';
import { createStationBase } from '../station/kit/StationBase.js';
import { getBuiltInScene } from '../station/registry.js';
import { STATION_BUDGET, StationRun, budgetFor, lineRunCheck, plainStatus, sceneProblems, structureProblems } from './StationChecks.js';
import { readTestAddress, seedRandom } from './TestAddress.js';

// Stations draw labels on canvases; Node has none, so hand them one that draws nothing.
const context2d = new Proxy({}, {
  get: (target, key) => (key === 'measureText' ? () => ({ width: 10 }) : key in target ? target[key] : () => {}),
  set: (target, key, value) => { target[key] = value; return true; },
});
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => context2d }) };

const unitBox = (name, [x, y, z]) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshBasicMaterial());
  mesh.name = name;
  mesh.position.set(x, y, z);
  return mesh;
};

function station(...children) {
  const root = new THREE.Group();
  root.name = 'Station';
  const base = createStationBase({ materials: createKitMaterials(), bounds: { minX: -1, maxX: 1, minZ: -1, maxZ: 1 } });
  root.add(base.root, ...children);
  return root;
}

const checksOf = (problems) => problems.map((problem) => problem.check);

describe('station checks', () => {
  it('pass a tidy station', () => {
    const root = station(unitBox('Machine', [0, 0.1, 0]));
    expect(structureProblems(root).problems).toEqual([]);
    expect(sceneProblems(root)).toEqual([]);
  });

  it('find unnamed objects and name where they are', () => {
    const root = station(unitBox('Machine', [0, 0.1, 0]));
    root.getObjectByName('Machine').add(new THREE.Group());
    const [problem] = structureProblems(root).problems;
    expect(problem.check).toBe('unnamed');
    expect(problem.message).toContain('Station › Machine › (unnamed Group)');
  });

  it('count triangles and meshes against the budget', () => {
    const root = station(unitBox('Machine', [0, 0.1, 0]));
    const { problems, triangles, meshes } = structureProblems(root, { budget: { triangles: 10, meshes: 2 } });
    expect(triangles).toBeGreaterThan(10);
    expect(meshes).toBeGreaterThan(2);
    expect(checksOf(problems)).toEqual(['budget', 'budget']);
    expect(STATION_BUDGET).toEqual({ triangles: 150_000, meshes: 1_200 });
  });

  it('find invalid positions, things below the floor and outside the footprint', () => {
    const root = station(unitBox('Sunk', [0, 0.05, 0]), unitBox('Far', [1.5, 0.1, 0]), unitBox('Broken', [0, NaN, 0]));
    const found = sceneProblems(root).map((problem) => [problem.check, problem.object]);
    expect(found).toEqual(expect.arrayContaining([
      ['belowFloor', 'Station › Sunk'],
      ['outside', 'Station › Far'],
      ['invalid', 'Station › Broken'],
    ]));
    // The slab itself sits 2 cm into the floor on purpose (userData.floor).
    expect(found.some(([, object]) => object?.includes('Floor slab'))).toBe(false);
  });

  it('check positions in the station frame, wherever the station stands', () => {
    const root = station(unitBox('Machine', [0, 0.1, 0]));
    root.position.set(25, 0, -8);
    root.rotation.y = 1.2;
    expect(sceneProblems(root)).toEqual([]);
  });

  it('skip hidden objects', () => {
    const spare = unitBox('Spare', [0, -5, 0]);
    spare.visible = false;
    expect(sceneProblems(station(spare))).toEqual([]);
  });

  it('report robots sent out of reach (SCARA and gantry)', () => {
    const materials = createKitMaterials();
    const scara = createScaraRobot({ materials, position: [0, 0, -0.5] });
    const gantry = createCartesianGantry({ materials, x: [-0.4, 0.4], z: [-0.3, 0.3] });
    const root = station(scara.root, gantry.root);
    scara.setTool({ x: 0.3, y: 1, z: -0.3 });
    gantry.setTool({ x: 0.2, y: 1.2, z: 0.1 });
    expect(sceneProblems(root).filter((problem) => problem.check === 'unreachable')).toEqual([]);
    scara.setTool({ x: 0.01, y: 1, z: -0.5 }); // inside the ring it can't fold into
    gantry.setTool({ x: 0.6 }); // past the end of the X travel
    expect(sceneProblems(root).filter((problem) => problem.check === 'unreachable').map((problem) => problem.object)).toEqual(['ScaraRobot', 'CartesianGantry']);
  });

  it('report a six-axis arm sent out of reach, and one that jumped', () => {
    const arm = createSixAxisArm({ materials: createKitMaterials(), position: [0, 0, -0.5] });
    const root = station(arm.root);
    const checked = (check) => sceneProblems(root).filter((problem) => problem.check === check).map((problem) => problem.object);
    arm.setTool({ x: 1.0, y: 0.9, z: -0.5 });
    expect(checked('unreachable')).toEqual([]);
    arm.setTool({ x: 2.5, y: 0.9, z: -0.5 });
    expect(checked('unreachable')).toEqual(['SixAxisArm']);
    arm.setTool({ x: 1.0, y: 0.9, z: -0.5 });
    expect(checked('jump')).toEqual([]);
    arm.rig.setValues({ a4: 170 }); // the wrist flipped behind the solver's back
    arm.setTool({ x: 1.0, y: 0.91, z: -0.5 });
    expect(checked('jump')).toEqual(['SixAxisArm']);
  });

  it('keep only plain values of a status', () => {
    expect(plainStatus({ state: 'RUN', cycles: 3, running: true, mesh: new THREE.Mesh(), list: [1] })).toEqual({ state: 'RUN', cycles: 3, running: true });
  });

  it('notice a cycle that never moves', () => {
    const root = station(unitBox('Machine', [0, 0.1, 0]));
    const idle = { root, setSpeed() {}, start() {}, update() {} };
    const run = new StationRun(idle, { readStatus: () => ({ state: 'IDLE', step: 'Ready' }) });
    run.advanceTo(12);
    expect(checksOf(run.report().problems)).toEqual(['noProgress']);
  });

  it('judge the budget on the busiest moment, counting what the cycle makes', () => {
    const root = station(unitBox('Machine', [0, 0.1, 0]));
    let made = 0;
    // A cycle that makes one more product per second, then clears them all.
    const runtime = {
      root,
      setSpeed() {},
      start() {},
      update(delta) {
        made += delta;
        while (root.children.filter((child) => child.name === 'Product').length < Math.floor(made) && made < 4) root.add(unitBox('Product', [0, 0.1, 0]));
        if (made >= 4) root.children.filter((child) => child.name === 'Product').forEach((child) => child.removeFromParent());
      },
    };
    const start = structureProblems(root).meshes;
    const run = new StationRun(runtime, { readStatus: () => ({ state: 'RUN', step: `Step ${Math.floor(made)}` }), budget: { triangles: 1e9, meshes: start + 2 } });
    run.advanceTo(6);
    const report = run.report();
    expect(report.meshes).toBe(start + 3);
    expect(report.problems.filter((problem) => problem.check === 'budget')).toHaveLength(1);
    expect(report.problems.find((problem) => problem.check === 'budget').message).toContain('busiest moment');
  });
});

// The checks must not cry wolf: stations known to be right have to pass them. The budget (D20)
// applies to generated stations; the prototype's lubricant stations are older and more detailed, so
// they get a fixed allowance at their measured busiest moment instead.
const PROTOTYPE_ALLOWANCE = {
  'oil-station': { triangles: 250_000, meshes: 1_200 },
  'packing-station': { triangles: 175_000, meshes: 1_200 },
};

describe('the hand-written kit stations pass the checks', () => {
  ['oil-station', 'packing-station', 'printer-st1', 'printer-st2', 'printer-st3', 'printer-st4', 'printer-st5', 'printer-st6', 'pick-demo'].forEach((id) => {
    it(id, async () => {
      const runtime = await getBuiltInScene(id).create({ scene: new THREE.Scene(), renderer: null, cameraManager: { frameObject() {} }, controls: null });
      let latest = null;
      runtime.listen((status) => { latest = status; });
      await runtime.show();
      const run = new StationRun(runtime, { readStatus: () => latest, ...(PROTOTYPE_ALLOWANCE[id] ? { budget: PROTOTYPE_ALLOWANCE[id] } : {}) });
      run.advanceTo(90);
      const report = run.report();
      expect(report.problems).toEqual([]);
      expect(report.steps.length).toBeGreaterThan(10);
      // ~2 s alone, but slower when other test files run alongside: Vitest's default 5 s is too tight.
    }, 60_000);
  });
});

describe('test address', () => {
  it('reads the station, moment and view', () => {
    expect(readTestAddress('')).toBe(null);
    expect(readTestAddress('?station=printer-st2&t=12.5&cam=focus:ScaraRobot&env=hall&seed=1&clean=1')).toEqual({
      station: 'printer-st2', t: 12.5, cam: 'focus:ScaraRobot', env: 'hall', seed: 1, clean: true,
    });
    expect(readTestAddress('?station=x&t=-3&env=moon')).toMatchObject({ t: 0, cam: 'iso', env: null, seed: null, clean: false });
  });

  it('makes random numbers repeatable', () => {
    const original = Math.random;
    try {
      seedRandom(1);
      const first = [Math.random(), Math.random()];
      seedRandom(1);
      expect([Math.random(), Math.random()]).toEqual(first);
    } finally {
      Math.random = original;
    }
  });
});

describe('the line check (step 1.4)', () => {
  const fields = (state, completed) => [
    ['Line State', state],
    ['Latest Step', 'P3 Blue puck press: Pressing'],
    ['Units Released', '6 / 6'],
    ['P1 Red puck press', 'WAITING · Run complete'],
    ['P3 Blue puck press', 'HOLDING · Holding'],
    ['Belts (units / room)', '2/2 · 3/3'],
    ['In Process', 6 - completed],
    ['Completed / Rejected', `${completed} / 0`],
  ];

  it('passes a line that finished its run, and ignores a station', () => {
    expect(lineRunCheck(fields('FINISHED', 6), 120)).toMatchObject({ finished: true, completed: 6, runSize: 6, problem: null });
    expect(lineRunCheck([['Process State', 'RUNNING']], 60)).toBeNull();
  });

  it('fails a line still running at the end, naming what each station shows', () => {
    const { problem } = lineRunCheck(fields('RUNNING', 2), 120);
    expect(problem.check).toBe('lineRun');
    expect(problem.message).toBe("the run of 6 didn't finish in 120 s: 2 completed, 0 rejected, 6 released (P1 Red puck press: WAITING · Run complete; P3 Blue puck press: HOLDING · Holding)");
  });

  it('names units lost without a count when the line has gone quiet', () => {
    const quiet = [
      ['Line State', 'RUNNING'],
      ['Units Released', '20 / 20'],
      ['ST1 Drill', 'WAITING · Run complete: every unit released'],
      ['ST3 Check wheels', 'WAITING · Waiting for ST2'],
      ['Belts (units / room)', '0/23 · 0/22'],
      ['Completed / Rejected', '18 / 0'],
    ];
    const result = lineRunCheck(quiet, 630);
    expect(result.lost).toBe(2);
    expect(result.problem.message).toMatch(/^2 of the 20 units were lost: .*status\.rejects/);
  });

  it('does not call a finished line stalled', () => {
    let status = { state: 'RUNNING', step: 'Pushing car into bin' };
    const root = new THREE.Group();
    root.name = 'Line';
    const runtime = { root, setSpeed() {}, start() {}, update() {} };
    const run = new StationRun(runtime, { readStatus: () => status, sampleEvery: 1000 });
    run.advanceTo(5);
    status = { ...status, state: 'FINISHED' };
    run.advanceTo(200);
    expect(run.report().warnings).toEqual([]);
  });

  it("gives a line a station's budget for each station", () => {
    expect(budgetFor({ stationCount: 3 })).toEqual({ triangles: 3 * STATION_BUDGET.triangles, meshes: 3 * STATION_BUDGET.meshes });
    expect(budgetFor({})).toEqual({ ...STATION_BUDGET });
  });
});
