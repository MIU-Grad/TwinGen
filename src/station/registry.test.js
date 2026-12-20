import { describe, expect, it, vi } from 'vitest';
import { BUILT_IN_SCENES, PRODUCTION_LINES, builtInPlace, collectStations, getBuiltInScene } from './registry.js';
import { defineStation, manifestProblems } from './kit/StationManifest.js';

const manifests = import.meta.glob(['./**/manifest.js', '!./drafts/**'], { eager: true, import: 'default' });

describe('station manifests', () => {
  it('every manifest in the project is valid', () => {
    expect(Object.keys(manifests).length).toBeGreaterThan(0);
    Object.entries(manifests).forEach(([path, manifest]) => expect(manifestProblems(manifest), path).toEqual([]));
  });

  it('finds every built-in scene, in menu order', () => {
    // Generated stations (src/station/generated/) come and go with agent runs; the hand-written
    // scenes and the examples are fixed.
    const generated = new Set(Object.entries(manifests).filter(([path]) => path.startsWith('./generated/')).map(([, manifest]) => manifest.id));
    expect(BUILT_IN_SCENES.map((entry) => entry.id).filter((id) => !generated.has(id))).toEqual([
      'factory', 'oil-station', 'packing-station', 'station-3',
      'printer-line', 'printer-st1', 'printer-st2', 'printer-st3', 'printer-st4', 'printer-st5', 'printer-st6',
      'arm-demo', 'line-demo', 'line-demo-press', 'pick-demo',
    ]);
  });

  it('builds the production lines for the scene menu', () => {
    // Generated lines (grouped by folder, below) come and go with agent runs.
    expect(PRODUCTION_LINES.filter((line) => !line.generated)).toEqual([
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

  it('groups a generated line by its folder: the full line, then its stations in folder order', () => {
    const named = (id, name) => station(id, { name });
    const { scenes, lines, problems } = collectStations({
      './generated/speaker-line/st10/manifest.js': named('speaker-line-st10', 'ST10 · Packing (speaker-line-st10)'),
      './generated/speaker-line/st2/manifest.js': named('speaker-line-st2', 'ST2 · Cap screwing (speaker-line-st2)'),
      './generated/speaker-line/line/manifest.js': named('speaker-line', 'Speaker line'),
      './generated/speaker-line/st1/manifest.js': named('speaker-line-st1', 'ST1 · Sound test & sorting (speaker-line-st1)'),
      './generated/speaker-line/product/manifest.js': named('odd', 'No tag here'),
      './generated/half-built/st1/manifest.js': named('half-built-st1', 'ST1 · Alone (half-built-st1)'),
      './generated/pizza/manifest.js': station('pizza'),
    });
    expect(problems).toEqual([]);
    expect(lines).toEqual([{
      id: 'speaker-line',
      name: 'Speaker line',
      full: 'speaker-line',
      generated: true,
      stations: [
        { id: 'odd', tag: 'PRODUCT', short: 'No tag here' },
        { id: 'speaker-line-st1', tag: 'ST1', short: 'Sound test & sorting' },
        { id: 'speaker-line-st2', tag: 'ST2', short: 'Cap screwing' },
        { id: 'speaker-line-st10', tag: 'ST10', short: 'Packing' },
      ],
    }]);
    // A line without its full-line scene (a build that stopped) leaves its stations loose.
    expect(scenes.map((entry) => entry.id)).toEqual(['speaker-line', 'odd', 'speaker-line-st1', 'speaker-line-st2', 'speaker-line-st10', 'half-built-st1', 'pizza']);
  });

  it('puts scenes of no line in folders (examples, a manifest\'s group) or among the single stations', () => {
    const { folders, singles, problems } = collectStations({
      './examples/pick/manifest.js': station('pick', { name: 'EX1 · Pick' }),
      './examples/arm/manifest.js': station('arm', { name: 'EX2 · Arm' }),
      './generated/pilot-b/manifest.js': station('pilot-b', { name: 'ST2 · B', group: 'Pilot runs' }),
      './generated/pilot-a/manifest.js': station('pilot-a', { name: 'ST2 · A', group: 'Pilot runs' }),
      './generated/pizza/manifest.js': station('pizza', { name: 'PZ1 · Pizza' }),
      './generated/bearing/manifest.js': station('bearing', { name: 'BP · Bearing' }),
    });
    expect(problems).toEqual([]);
    expect(folders).toEqual([
      { id: 'examples', name: 'Handbook examples', scenes: ['pick', 'arm'] },
      { id: 'group:Pilot runs', name: 'Pilot runs', scenes: ['pilot-a', 'pilot-b'] },
    ]);
    expect(singles).toEqual(['bearing', 'pizza']);
    expect(manifestProblems(station('x', { group: '' }))).toEqual(['group must be a non-empty string or left out']);
  });

  it('lists hand-written lines before generated ones', () => {
    const { lines } = collectStations({
      './generated/a-line/line/manifest.js': station('a-line'),
      './z/manifest.js': station('z-full', { line: { id: 'z', name: 'Z', order: 1, full: true } }),
    });
    expect(lines.map((line) => line.id)).toEqual(['z', 'a-line']);
  });

  it('lists a station whose line has no full-line scene as a loose scene', () => {
    const { scenes, lines, problems } = collectStations({ './x/manifest.js': station('x', { line: { id: 'nowhere', tag: 'X1', short: 'X', order: 1 } }) });
    expect(scenes.map((entry) => entry.id)).toEqual(['x']);
    expect(lines).toEqual([]);
    expect(problems[0]).toMatch(/has no full-line scene/);
  });
});
