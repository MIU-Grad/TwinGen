import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { registry } from '../../src/station/library/components/index.js';
import '../../src/station/library/products/index.js';
import '../../src/station/library/ops/index.js';
import { preloadComponentAssets } from '../../src/station/library/core/assets.js';
import { LIBRARY_CHECKS, libraryLineProblems, libraryStationProblems, pathParts, stationPointer } from '../../src/verify/LibraryChecks.js';
import { resolvePointer, validateSpec } from '../../src/spec/validateSpec.js';

// The reviewer's deterministic checks, merged into src/verify: findings come back in TwinGen's
// format, pointing at the field of the spec.json they are about.
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const lineOf = (folder) => {
  const dir = join('src/station/generated', folder);
  const lineSpec = json(join(dir, 'line.spec.json'));
  return { lineSpec, specs: Object.fromEntries(lineSpec.stations.map((s) => [s.folder, json(join(dir, s.folder, 'spec.json'))])) };
};
const quick = { geometry: false, play: false };

beforeAll(() => preloadComponentAssets(registry));

describe('library checks in TwinGen format', () => {
  it('reads the prototype\'s finding paths', () => {
    expect(pathParts('stations[1].process[0].to.lower')).toEqual(['stations', 1, 'process', 0, 'to', 'lower']);
    expect(pathParts('(line)')).toEqual([]);
  });

  it('maps station paths onto the spec: ops, own equipment (the shell skipped), shell, the rest', () => {
    const { specs } = lineOf('printer-line-gen');
    const st2 = specs.st2;
    expect(stationPointer(st2, ['process', 3, 'machine'])).toBe('/process/ops/process/3/machine');
    expect(stationPointer(st2, ['equipment', 0, 'params', 'spanX'])).toBe('/equipment/1/component/params/spanX');
    expect(stationPointer(st2, ['equipment', 1, 'position', 0])).toBe('/equipment/2/position/0');
    expect(stationPointer(st2, ['shell', 'params'])).toBe('/equipment/0/component/params');
    expect(stationPointer(st2, ['ports', 'input'])).toBe('/build/station/ports/input');
    expect(resolvePointer(st2, '/equipment/1/component/params/spanX')).toBe(1.5);
  });

  it.each(['printer-line-gen', 'lubricant-line-gen'])('%s: no errors, with geometry and a played run', (folder) => {
    const { lineSpec, specs } = lineOf(folder);
    const result = libraryLineProblems(registry, lineSpec, specs);
    expect(result.problems.filter((p) => p.severity === 'error')).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.timing.takt).toBeGreaterThan(0);
    for (const p of result.problems) expect(Object.keys(LIBRARY_CHECKS).concat('compiled')).toContain(p.check);
  }, 120000);

  it('a broken op is reported at its field in that station\'s spec.json', () => {
    const { lineSpec, specs } = lineOf('printer-line-gen');
    specs.st2.process.ops.process[1] = { op: 'wait', seconds: -2 };
    const result = libraryLineProblems(registry, lineSpec, specs, quick);
    expect(result.ok).toBe(false);
    const error = result.problems.find((p) => p.severity === 'error');
    expect(error).toMatchObject({ file: 'st2/spec.json' });
    expect(error.path.startsWith('/process/ops/process/1')).toBe(true);
  });

  it('a bad machine parameter is reported at the component of the right equipment entry', () => {
    const { specs } = lineOf('printer-line-gen');
    const st2 = structuredClone(specs.st2);
    st2.equipment[1].component.params.spanX = 'wide';
    const result = libraryStationProblems(registry, st2, quick);
    expect(result.problems).toEqual(expect.arrayContaining([expect.objectContaining({ check: 'catalog', severity: 'error', file: 'spec.json' })]));
    expect(result.problems.find((p) => p.severity === 'error').path.startsWith('/equipment/1/component')).toBe(true);
  });

  it('validateSpec takes the library checks when they are passed in (and stays registry-free without)', () => {
    const { specs } = lineOf('printer-line-gen');
    const st2 = structuredClone(specs.st2);
    st2.process.ops.process[1] = { op: 'wait', seconds: -2 };
    expect(validateSpec(st2).valid).toBe(true); // shape and cross-checks alone can't see it
    const checked = validateSpec(st2, { library: (s) => libraryStationProblems(registry, s, quick) });
    expect(checked.valid).toBe(false);
    expect(checked.errors[0].path.startsWith('/process/ops/process/1')).toBe(true);
    expect(validateSpec(specs.st2, { library: (s) => libraryStationProblems(registry, s, quick) }).valid).toBe(true);
  });
});
