import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ProductionLine, lineFields, lineRuntime } from './Line.js';
import { manifestProblems } from './StationManifest.js';
import { StationRun } from '../../verify/StationChecks.js';
import { puckPress } from '../examples/line-demo/press/PuckPressStation.js';
import { PUCK_PRESSES } from '../examples/line-demo/press/PuckPressDefinition.js';
import * as product from '../examples/line-demo/product/index.js';

// Stations draw labels and screens on canvases; Node has none, so hand them a canvas that
// accepts every drawing call and draws nothing.
const context = new Proxy({}, {
  get: (target, key) => (key === 'measureText' ? () => ({ width: 10 }) : key in target ? target[key] : () => {}),
  set: (target, key, value) => { target[key] = value; return true; },
});
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => context }) };

const footprint = ({ bounds }) => ({ center: [0, (bounds.minZ + bounds.maxZ) / 2], size: [bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ] });

/** The example line (src/station/examples/line-demo/) in any template. */
function exampleLine(template, { runSize = 4, presses = PUCK_PRESSES, looks } = {}) {
  return new ProductionLine({
    scene: new THREE.Scene(),
    renderer: null,
    name: `Example line ${template}`,
    stations: presses.map((definition) => ({ id: definition.code, name: definition.title, Station: puckPress(definition), ports: definition.ports, footprint: footprint(definition) })),
    layout: { template, gap: 1.4, radius: 0.8, aisle: 1.5 },
    product: { create: product.createProduct, stage: product.STAGES[0] },
    runSize,
    belt: { width: 0.34, speed: 0.3, pitch: 0.42, looks },
  });
}

/** Runs a line in fixed frames, watching every belt; returns what it saw. */
function run(line, seconds) {
  const stages = [];
  const last = line.stations.at(-1).cycle.ports.output;
  const put = last.put;
  last.put = (unit) => { stages.push(unit.stage); put(unit); };
  let mostOnBelt = 0;
  line.start();
  for (let t = 0; t < seconds; t += 1 / 30) {
    line.update(1 / 30);
    line.belts.forEach((belt) => {
      expect(belt.items.length).toBeLessThanOrEqual(belt.capacity);
      mostOnBelt = Math.max(mostOnBelt, belt.items.length);
    });
    if (line.state === 'FINISHED') break;
  }
  return { stages, mostOnBelt };
}

describe('the example press on its own', () => {
  it('builds, runs on its stand-alone ports and keeps every check', async () => {
    const { default: manifest } = await import('../examples/line-demo/press/manifest.js');
    expect(manifestProblems(manifest)).toEqual([]);
    const runtime = await manifest.create({ scene: new THREE.Scene(), renderer: null, cameraManager: null, controls: null });
    let latest = null;
    runtime.listen((status, running) => { latest = { status, running }; });
    runtime.show();
    const checks = new StationRun(runtime, { readStatus: () => latest?.status });
    checks.advanceTo(60);
    const report = checks.report();
    expect(report.problems).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(latest.status.completed).toBeGreaterThanOrEqual(5);
    // Alone, the finished trays are removed: none is left in the scene but the one in work.
    expect(runtime.root.children.filter((child) => child.name === 'Tray').length).toBeLessThanOrEqual(1);
  });
});

describe.each(['straight', 'L', 'U'])('the example line, %s', (template) => {
  it('passes every tray through all three presses to the end', () => {
    const line = exampleLine(template);
    expect(line.problems).toEqual([]);
    line.build();
    line.root.visible = true;
    const { stages } = run(line, 240);
    expect(line.state).toBe('FINISHED');
    expect(line.completed).toBe(4);
    expect(stages).toEqual(['three', 'three', 'three', 'three']);
    // Every unit was taken off its belt and nothing is left in the line.
    line.belts.forEach((belt) => expect(belt.items).toEqual([]));
    expect(line.root.getObjectsByProperty('name', 'Tray')).toEqual([]);
  });
});

describe('a line', () => {
  it('holds a station while the belt after it is full (back-pressure)', () => {
    // The last press is three times slower, so trays queue on the belt before it.
    const slow = { ...PUCK_PRESSES[2], timing: { ...PUCK_PRESSES[2].timing, down: 4, up: 4 } };
    const line = exampleLine('straight', { runSize: 14, presses: [PUCK_PRESSES[0], PUCK_PRESSES[1], slow] });
    line.build();
    line.root.visible = true;
    let held = false;
    const middle = line.stations[1];
    line.start();
    for (let t = 0; t < 300; t += 1 / 30) {
      line.update(1 / 30);
      line.belts.forEach((belt) => expect(belt.items.length).toBeLessThanOrEqual(belt.capacity));
      if (middle.cycle.status.state === 'HOLDING') held = true;
    }
    expect(held).toBe(true);
    expect(Math.max(...line.belts.map((belt) => belt.capacity))).toBeGreaterThan(1);
  });

  it("counts each station's rejects, under either name", () => {
    const line = exampleLine('straight');
    line.build();
    line.stations[0].cycle.status.rejects = 1;
    line.stations[2].cycle.status.rejected = 2;
    expect(line.rejected).toBe(3);
    expect(line.status.inProcess).toBe(line.released - line.completed - 3);
  });

  it('gives each belt as a buffer for the simulation model', () => {
    const line = exampleLine('L');
    line.build();
    expect(line.buffers).toEqual([
      expect.objectContaining({ from: 'P1', to: 'P2', capacity: expect.any(Number), length: expect.any(Number), travelSeconds: expect.any(Number) }),
      expect.objectContaining({ from: 'P2', to: 'P3' }),
    ]);
    line.buffers.forEach((buffer) => expect(buffer.capacity).toBe(Math.floor(buffer.length / 0.42 + 1e-6)));
  });

  it('colours the belts between the stations, and only those, without changing the run', () => {
    const build = (looks) => {
      const line = exampleLine('L', { looks });
      line.build();
      const named = (name) => line.belts[0].conveyor.root.getObjectByName(name).material;
      return { line, belt: named('Belt'), rail: named('Side rail') };
    };
    const plain = build(null);
    const coloured = build({ belt: '#cc2222', frame: '#2255aa' });
    expect(plain.belt.color.getHexString()).toBe('ffffff');
    expect(coloured.belt.color.getHexString()).toBe('cc2222');
    expect(coloured.rail.color.getHexString()).toBe('2255aa');
    expect(coloured.line.materials.aluminium.color.getHexString()).toBe(plain.rail.color.getHexString());
    expect(coloured.line.buffers).toEqual(plain.line.buffers);
  });

  it('refuses stations whose belts are at different heights', () => {
    const low = { ...PUCK_PRESSES[1], ports: { input: { at: [-0.95, 0.8, 0], edge: [-1.3, 0.8, 0] }, output: { at: [0.95, 0.8, 0], edge: [1.3, 0.8, 0] } } };
    const line = exampleLine('straight', { presses: [PUCK_PRESSES[0], low] });
    expect(line.problems).toEqual([expect.stringContaining('not at one height')]);
    expect(() => line.build()).toThrow(/not at one height/);
  });

  it('runs as a scene through its runtime and keeps the automatic checks', async () => {
    const { default: manifest } = await import('../examples/line-demo/line/manifest.js');
    expect(manifestProblems(manifest)).toEqual([]);
    const runtime = await manifest.create({ scene: new THREE.Scene(), renderer: null, cameraManager: null, controls: null });
    let latest = null;
    runtime.listen((status, running) => { latest = { status, running }; });
    await runtime.show();
    const checks = new StationRun(runtime, { readStatus: () => latest?.status });
    checks.advanceTo(90);
    const report = checks.report();
    expect(report.problems).toEqual([]);
    expect(latest.status.completed).toBeGreaterThanOrEqual(1);
    manifest.fields.forEach(([label, read]) => expect(String(read(latest.status)), label).not.toMatch(/undefined|NaN/));
    expect(lineFields(['A']).map(([label]) => label)).toContain('A');
    expect(typeof lineRuntime).toBe('function');
  });
});
