import { describe, expect, it, vi } from 'vitest';
import { BUILT_IN_SCENES, PRODUCTION_LINES, builtInPlace, collectStations, getBuiltInScene } from './registry.js';
import { defineStation, manifestProblems } from './kit/StationManifest.js';

const manifests = import.meta.glob('./**/manifest.js', { eager: true, import: 'default' });
// Compiled stations (src/station/generated/, npm run compile) come and go with their specs; the
// hand-written scenes and their menu stay pinned, and generated lines are listed after them.
const generatedIds = new Set(Object.entries(manifests).filter(([path]) => path.startsWith('./generated/')).map(([, m]) => m.id));
const handWritten = (ids) => ids.filter((id) => !generatedIds.has(id));

describe('station manifests', () => {
  it('every manifest in the project is valid', () => {
    expect(Object.keys(manifests).length).toBeGreaterThan(0);
    Object.entries(manifests).forEach(([path, manifest]) => expect(manifestProblems(manifest), path).toEqual([]));
  });

  it('finds every built-in scene, in menu order', () => {
    expect(handWritten(BUILT_IN_SCENES.map((entry) => entry.id))).toEqual([
      'factory', 'oil-station', 'packing-station', 'station-3',
      'printer-line', 'printer-st1', 'printer-st2', 'printer-st3', 'printer-st4', 'printer-st5', 'printer-st6',
      'arm-demo', 'pick-demo',
    ]);
  });

  it('builds the production lines for the scene menu', () => {
    expect(PRODUCTION_LINES.filter((line) => !generatedIds.has(line.full))).toEqual([
      {
        id: 'lubricant',
        name: 'Lubricant Line',
        full: 'factory',
        stations: [
          { id: 'oil-station', tag: 'S1', short: 'Oil Filling & Capping' },
          { id: 'packing-station', tag: 'S2', short: 'Jerry Can Case Packing' },
          { id: 'station-3', tag: 'S3', short: 'Palletizing & Wrapping' },
        ],
      },
      {
        id: 'printer',
        name: '3D Printer Assembly Line',
        full: 'printer-line',
        stations: [
          { id: 'printer-st1', tag: 'ST1', short: 'Component Kitting' },
          { id: 'printer-st2', tag: 'ST2', short: 'Frame Assembly' },
          { id: 'printer-st3', tag: 'ST3', short: 'Electronics Wiring' },
          { id: 'printer-st4', tag: 'ST4', short: 'Calibration & Testing' },
          { id: 'printer-st5', tag: 'ST5', short: 'Quality Inspection' },
          { id: 'printer-st6', tag: 'ST6', short: 'Packaging & Dispatch' },
        ],
      },
    ]);
  });

  it('lists the generated test lines after the hand-written ones', () => {
    const ids = PRODUCTION_LINES.map((line) => line.id);
    expect(ids.slice(0, 2)).toEqual(['lubricant', 'printer']);
    expect(ids).toEqual(expect.arrayContaining(['printer-line-gen', 'lubricant-line-gen']));
    expect(PRODUCTION_LINES.find((line) => line.id === 'printer-line-gen').stations.map((s) => s.tag)).toEqual(['ST1', 'ST2', 'ST3', 'ST4', 'ST5', 'ST6']);
    const scenes = BUILT_IN_SCENES.map((entry) => entry.id);
    expect(scenes.indexOf('printer-line-gen')).toBeGreaterThan(scenes.indexOf('printer-st6'));
  });

  it('keeps the scene flags the app relies on', () => {
    expect(BUILT_IN_SCENES.filter((entry) => entry.robot).map((entry) => entry.id)).toEqual(['factory', 'station-3']);
    expect(BUILT_IN_SCENES.filter((entry) => entry.debug).map((entry) => entry.id)).toEqual(['station-3']);
    expect(getBuiltInScene('printer-st2').fields.map(([label]) => label)).toEqual([
      'Process State', 'Current Step', 'Unit', 'Conveyor',
      'Gantry', 'Gripper', 'Parts Installed', 'Screws Driven', 'Adjustment',
      'Units Completed', 'Machine Cycles',
    ]);
    expect(builtInPlace('factory')).toMatchObject({ kind: 'line', line: { id: 'lubricant' } });
    expect(builtInPlace('printer-st4')).toMatchObject({ kind: 'station', station: { tag: 'ST4' } });
    expect(getBuiltInScene('missing')).toBeNull();
  });
});

describe('collectStations', () => {
  const station = (id, extra = {}) => defineStation({
    id, name: `Name ${id}`, type: 'Type', description: 'Description', create: vi.fn(), fields: [['State', (s) => s.state]], ...extra,
  });

  it('adds a station by its folder alone, without a line', () => {
    const { scenes, lines, problems } = collectStations({ './generated/bottle-filler/manifest.js': station('bottle-filler') });
    expect(scenes.map((entry) => entry.id)).toEqual(['bottle-filler']);
    expect(lines).toEqual([]);
    expect(problems).toEqual([]);
  });

  it('orders lines and their stations by `order`, not by folder name', () => {
    const { scenes, lines } = collectStations({
      './b/manifest.js': station('b-full', { line: { id: 'b', name: 'B', order: 1, full: true } }),
      './a/manifest.js': station('a-full', { line: { id: 'a', name: 'A', order: 2, full: true } }),
      './b/second/manifest.js': station('b-2', { line: { id: 'b', tag: 'B2', short: 'Second', order: 2 } }),
      './b/first/manifest.js': station('b-1', { line: { id: 'b', tag: 'B1', short: 'First', order: 1 } }),
      './loose/manifest.js': station('loose'),
    });
    expect(lines.map((line) => [line.id, line.full, line.stations.map((entry) => entry.id)])).toEqual([['b', 'b-full', ['b-1', 'b-2']], ['a', 'a-full', []]]);
    expect(scenes.map((entry) => entry.id)).toEqual(['b-full', 'b-1', 'b-2', 'a-full', 'loose']);
  });

  it('leaves out broken manifests and reports them instead of failing', () => {
    const { scenes, problems } = collectStations({
      './good/manifest.js': station('good'),
      './no-create/manifest.js': station('no-create', { create: undefined }),
      './bad-field/manifest.js': station('bad-field', { fields: [['Label']] }),
      './bad-id/manifest.js': station('Bad Id'),
      './empty/manifest.js': undefined,
      './z-copy/manifest.js': station('good'),
    });
    expect(scenes.map((entry) => entry.id)).toEqual(['good']);
    expect(problems).toHaveLength(5);
    expect(problems.find((problem) => problem.startsWith('./z-copy/'))).toMatch(/already used by \.\/good\/manifest\.js/);
  });

  it('lists a station whose line has no full-line scene as a loose scene', () => {
    const { scenes, lines, problems } = collectStations({ './x/manifest.js': station('x', { line: { id: 'nowhere', tag: 'X1', short: 'X', order: 1 } }) });
    expect(scenes.map((entry) => entry.id)).toEqual(['x']);
    expect(lines).toEqual([]);
    expect(problems[0]).toMatch(/has no full-line scene/);
  });
});
