import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { manifestProblems } from '../../src/station/kit/StationManifest.js';
import { importProblems } from '../../src/station/importRules.js';
import { cycleSeconds, expectedRunSeconds, findStationClass, lineData, lineManifestSource, lineSlug, stationFolder, stationId, writeLineFiles, writeLineSpec } from './line-files.mjs';

// The program-written line folder (step 1.4): a line made here from the handbook's example line,
// three puck presses in an L, laid out in a temporary folder the way the builder lays out a
// generated line (<line>/product, <line>/p1…p3, <line>/line). The manifest written for it must
// load, keep the manifest and import rules, and run the whole run to the end; line.json must give
// the numbers the running line itself reports.

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EXAMPLE = path.join(REPO, 'src/station/examples/line-demo');
const LINE_SPEC = JSON.parse(readFileSync(path.join(EXAMPLE, 'line/line-spec.json'), 'utf8'));

// Stations draw labels on canvases; Node has none (as in src/station/kit/Line.test.js).
const context = new Proxy({}, {
  get: (target, key) => (key === 'measureText' ? () => ({ width: 10 }) : key in target ? target[key] : () => {}),
  set: (target, key, value) => { target[key] = value; return true; },
});
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => context }) };

/** A station spec with what the line reads: footprint, ports, cycle (the example press's numbers). */
const pressSpec = (entry) => ({
  meta: { id: entry.id, code: entry.code, name: entry.name },
  layout: {
    footprint: { shape: 'rectangle', center: [0, 0.05], size: [2.6, 2.3] },
    ports: { input: { at: [-0.95, 0.9, 0], edge: [-1.3, 0.9, 0] }, output: { at: [0.95, 0.9, 0], edge: [1.3, 0.9, 0] } },
  },
  kpis: [{ id: 'unitInterval', target: 6 }],
});
const STATION_SPECS = Object.fromEntries(LINE_SPEC.stations.map((entry) => [entry.id, pressSpec(entry)]));

let root;
let lineFolder;
const SLUG = 'line-demo-test';

beforeAll(() => {
  // <tmp>/station/kit and examples are the real ones; <tmp>/station/generated/<line>/ is the line.
  root = mkdtempSync(path.join(os.tmpdir(), 'twingen-line-files-'));
  const station = path.join(root, 'station');
  mkdirSync(path.join(station, 'generated'), { recursive: true });
  symlinkSync(path.join(REPO, 'src/station/kit'), path.join(station, 'kit'), 'junction');
  symlinkSync(path.join(REPO, 'src/station/examples'), path.join(station, 'examples'), 'junction');
  lineFolder = path.join(station, 'generated', SLUG);
  mkdirSync(lineFolder);
  symlinkSync(path.join(EXAMPLE, 'product'), path.join(lineFolder, 'product'), 'junction');
  LINE_SPEC.stations.forEach((entry, i) => {
    const folder = path.join(lineFolder, stationFolder(entry.code));
    mkdirSync(folder);
    // What the builder writes is a <Name>Station.js whose class extends StationController. Here it
    // stands in for the example press (a constructor may return another object of its kind).
    writeFileSync(path.join(folder, `${entry.code}Station.js`), [
      "import { StationController } from '../../../kit/StationController.js';",
      "import { puckPress } from '../../../examples/line-demo/press/PuckPressStation.js';",
      "import { PUCK_PRESSES } from '../../../examples/line-demo/press/PuckPressDefinition.js';",
      `const Press = puckPress(PUCK_PRESSES[${i}]);`,
      `export class ${entry.code}Station extends StationController {`,
      '  constructor(options) { super(options); return new Press(options); }',
      '}',
      '',
    ].join('\n'));
  });
});

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('names in a line folder', () => {
  it('gives the line a folder per build and each station a short folder and an id', () => {
    expect(lineSlug(LINE_SPEC, 'sonnet')).toEqual({ slug: 'line-demo-sonnet', tag: '' });
    expect(lineSlug(LINE_SPEC, 'sonnet', (slug) => slug === 'line-demo-sonnet')).toEqual({ slug: 'line-demo-sonnet-2', tag: '2' });
    expect(stationFolder('ST1')).toBe('st1');
    expect(stationFolder('Oven 2')).toBe('oven-2');
    expect(stationId('toy-car-line-sonnet', 'ST2')).toBe('toy-car-line-sonnet-st2');
  });

  it('finds the station class the builder wrote, and says when there is none', () => {
    expect(findStationClass(path.join(lineFolder, 'p1'))).toEqual({ file: 'P1Station.js', className: 'P1Station' });
    expect(findStationClass(path.join(lineFolder, 'nowhere'))).toBeNull();
    expect(() => writeLineFiles(lineFolder, { slug: SLUG, lineSpec: { ...LINE_SPEC, stations: [...LINE_SPEC.stations, { id: 'x', code: 'P9', name: 'Missing', takes: 'three', gives: 'three' }] }, stationSpecs: STATION_SPECS }))
      .toThrow(/no station class .* in p9\//);
  });

  it("reads a station's cycle from its unit interval, else its simulation phases", () => {
    expect(cycleSeconds({ kpis: [{ id: 'unitInterval', target: 12 }] })).toBe(12);
    expect(cycleSeconds({ simulation: { phases: [{ typical: 3.6 }, { typical: 5.2 }, { typical: 3.2 }] } })).toBeCloseTo(12);
    expect(cycleSeconds({})).toBeNull();
  });
});

describe('the line folder the program writes', () => {
  let written;
  beforeAll(() => {
    writeLineSpec(lineFolder, LINE_SPEC, STATION_SPECS);
    written = writeLineFiles(lineFolder, { slug: SLUG, lineSpec: LINE_SPEC, stationSpecs: STATION_SPECS });
  });

  it('writes a manifest that keeps the import rules of a line folder', () => {
    const source = readFileSync(written.manifest, 'utf8');
    expect(importProblems(`src/station/generated/${SLUG}/line/manifest.js`, source)).toEqual([]);
    expect(source).toContain("import('../p2/P2Station.js')");
    expect(source).toContain('Station: modules[2].P3Station');
    expect(JSON.parse(readFileSync(path.join(lineFolder, 'line/line-spec.json'), 'utf8')).meta.id).toBe('line-demo');
    expect(JSON.parse(readFileSync(path.join(lineFolder, 'line/stations/p2.json'), 'utf8')).meta.code).toBe('P2');
  });

  it('loads as a manifest and runs the whole run to the end, within the expected time', async () => {
    const { default: manifest } = await import(pathToFileURL(written.manifest).href);
    expect(manifestProblems(manifest)).toEqual([]);
    expect(manifest.id).toBe(SLUG);
    expect(manifest.fields.map(([label]) => label)).toContain('P2 Yellow puck press');
    const runtime = await manifest.create({ scene: new THREE.Scene(), renderer: null, cameraManager: null, controls: null });
    let latest = null;
    runtime.listen((status) => { latest = status; });
    await runtime.show();
    runtime.start();
    const limit = expectedRunSeconds(LINE_SPEC, STATION_SPECS);
    let t = 0;
    for (; t < limit && latest?.state !== 'FINISHED'; t += 1 / 30) runtime.update(1 / 30);
    expect(latest.state).toBe('FINISHED');
    expect(latest.completed).toBe(LINE_SPEC.runSize);
    expect(t).toBeLessThan(limit);
  });

  it("gives line.json the numbers the running line reports (its belts' buffers)", async () => {
    const data = written.data;
    expect(data.stations.map((station) => station.code)).toEqual(['P1', 'P2', 'P3']);
    expect(data.stations[2].headingDeg).not.toBe(data.stations[0].headingDeg); // an L turns after the middle station
    expect(data.problems).toEqual([]);
    const { ProductionLine } = await import('../../src/station/kit/Line.js');
    const { puckPress } = await import('../../src/station/examples/line-demo/press/PuckPressStation.js');
    const { PUCK_PRESSES } = await import('../../src/station/examples/line-demo/press/PuckPressDefinition.js');
    const product = await import('../../src/station/examples/line-demo/product/index.js');
    const line = new ProductionLine({
      scene: new THREE.Scene(),
      renderer: null,
      stations: PUCK_PRESSES.map((definition, i) => ({ id: LINE_SPEC.stations[i].id, name: definition.title, Station: puckPress(definition), ports: definition.ports, footprint: { center: [0, 0.05], size: [2.6, 2.3] } })),
      layout: { template: 'L', gap: 1.4, radius: 0.8, aisle: 1.5 },
      product: { create: product.createProduct, stage: 'empty' },
      runSize: 6,
      belt: { width: 0.34, speed: 0.3, pitch: 0.42 },
    });
    line.build();
    expect(data.belts).toEqual(line.buffers);
  });

  it('builds the same line data from the line spec alone', () => {
    const again = lineData(LINE_SPEC, STATION_SPECS);
    expect(again.line).toBe('line-demo');
    expect(again.belts).toHaveLength(2);
    expect(again.expectedRunSeconds).toBeGreaterThan(6 * 5);
  });

  it('writes station numbers from the specs, not from the code', () => {
    const source = lineManifestSource({ slug: 'x', lineSpec: LINE_SPEC, stations: LINE_SPEC.stations.map((entry) => ({ code: entry.code, name: entry.name, folder: stationFolder(entry.code), file: 'A.js', className: 'A', spec: STATION_SPECS[entry.id] })) });
    expect(source).toContain('ports: { input: { at: [-0.95,0.9,0], edge: [-1.3,0.9,0] }');
    expect(source).toContain('footprint: { center: [0,0.05], size: [2.6,2.3] }');
    expect(source).toContain('runSize: 6,');
    expect(source).toContain("stage: \"empty\"");
  });
});
