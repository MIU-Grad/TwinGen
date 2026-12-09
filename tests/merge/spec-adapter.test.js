// The build-IR adapter (design notes 21.3): spec.json is the source of truth, the library's
// factory format is worked out from it. Every example line of the prototype goes to specs and back
// without losing anything, and every spec it gives passes validateSpec.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { registry } from '../../src/station/library/components/index.js';
import '../../src/station/library/products/index.js';
import '../../src/station/library/ops/index.js';
import { parseFactory } from '../../src/compiler/factory.schema.js';
import { specsFromFactory, standaloneSpecFromIr } from '../../src/compiler/toSpec.js';
import { lineFactory, standaloneFactory, stationIr, isLibraryStation } from '../../src/spec/buildIr.js';
import { validateSpec, validateLineSpec } from '../../src/spec/validateSpec.js';
import st2 from '../../src/station/printer-line/st2-frame/spec.json';

const example = (name) => JSON.parse(readFileSync(`src/compiler/examples/${name}.factory.json`, 'utf8'));

describe.each(['printer-line', 'lubricant-line', 'bottling-line'])('%s through spec.json and back', (name) => {
  const factory = example(name);
  const { lineSpec, stations } = specsFromFactory(registry, factory, { lineId: `${name}-gen`, order: 100 });
  const byFolder = Object.fromEntries(stations.map(({ folder, spec }) => [folder, spec]));

  it('gives a valid line spec and a valid spec per station', () => {
    expect(validateLineSpec(lineSpec, byFolder).errors).toEqual([]);
    stations.forEach(({ folder, spec }) => {
      const result = validateSpec(spec);
      expect(result.errors, folder).toEqual([]);
      expect(isLibraryStation(spec)).toBe(true);
    });
  });

  it('comes back as the same line', () => {
    const { $schema, ...original } = factory;
    expect($schema).toBeDefined();
    expect(parseFactory(lineFactory(lineSpec, byFolder))).toEqual(parseFactory(original));
  });
});

describe('a station built alone', () => {
  it('round-trips through its spec with its line settings', () => {
    const factory = example('bottling-line');
    const one = { ...factory, stations: [factory.stations[0]], graph: { edges: [] } };
    const { spec } = standaloneSpecFromIr(registry, one, { id: 'bottle-filler' });
    expect(validateSpec(spec).errors).toEqual([]);
    expect(spec.meta.id).toBe('bottle-filler');
    const back = parseFactory(standaloneFactory(spec));
    expect(back.stations).toEqual(parseFactory(one).stations);
    expect(back.product).toEqual(parseFactory(one).product);
    expect(back.line.conventions).toEqual(parseFactory(one).line.conventions);
    expect(stationIr(spec).id).toBe(one.stations[0].id);
  });
});

describe('the hand-written specs are untouched', () => {
  it('ST2 stays valid and is not a library station', () => {
    expect(validateSpec(st2).errors).toEqual([]);
    expect(isLibraryStation(st2)).toBe(false);
  });

  it('library parts are all-or-nothing', () => {
    const spec = structuredClone(st2);
    spec.equipment[0] = { ...spec.equipment[0], kind: 'library' };
    const { errors } = validateSpec(spec);
    expect(errors.map((e) => e.message)).toEqual(expect.arrayContaining([
      expect.stringContaining('needs a component'),
      expect.stringContaining('needs the build section'),
      expect.stringContaining('needs process.ops'),
    ]));
  });
});
