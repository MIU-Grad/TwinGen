import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PUCK_PRESSES } from '../station/examples/line-demo/press/PuckPressDefinition.js';
import { footprintBox, validateLineSpec } from './validateLineSpec.js';

// The line spec's checks (D40, section 26). The worked example is the handbook's example line,
// src/station/examples/line-demo/, described as a line spec in line/line-spec.json; its station
// specs here hold only the fields that join a station to its line, with the presses' real
// footprint, ports and belt height, so the layout check runs on real numbers.

const LINE = JSON.parse(readFileSync(new URL('../station/examples/line-demo/line/line-spec.json', import.meta.url), 'utf8'));
const copy = () => structuredClone(LINE);

/** The parts of a station spec that join it to the line, for station `index` of `line`. */
function stationSpec(line, index) {
  const entry = line.stations[index];
  const press = PUCK_PRESSES[index];
  const { minX, maxX, minZ, maxZ } = press.bounds;
  const before = line.stations[index - 1];
  const after = line.stations[index + 1];
  return {
    meta: { id: entry.id, line: { id: line.meta.id, name: line.meta.name, order: index + 1 } },
    layout: {
      footprint: { shape: 'rectangle', center: [(minX + maxX) / 2, (minZ + maxZ) / 2], size: [maxX - minX, maxZ - minZ] },
      ports: press.ports,
    },
    products: [{ id: line.product.id, arrives: { stage: entry.takes }, leaves: { stage: entry.gives } }],
    connections: {
      upstream: before ? { station: before.id, stage: entry.takes } : null,
      downstream: after ? { station: after.id, stage: entry.gives } : null,
      interface: { kind: 'beltConveyor', height: press.belt.height },
    },
  };
}
const specsOf = (line) => Object.fromEntries(line.stations.map((entry, i) => [entry.id, stationSpec(line, i)]));
const messages = (result) => result.errors.map((error) => `${error.path}: ${error.message}`).join('\n');

describe('a line spec on its own', () => {
  it('accepts the example line', () => {
    const result = validateLineSpec(copy());
    expect(messages(result)).toBe('');
    expect(result.warnings).toEqual([]);
  });

  it('checks the shape first', () => {
    const line = copy();
    line.layout.template = 'S';
    delete line.runSize;
    const text = messages(validateLineSpec(line));
    expect(text).toMatch(/\/layout\/template: must be one of: straight, L, U/);
    expect(text).toMatch(/missing 'runSize'/);
  });

  it('wants every station to take what the one before it gives', () => {
    const line = copy();
    line.stations[1].takes = 'two';
    line.stations[0].takes = 'one';
    const text = messages(validateLineSpec(line));
    expect(text).toMatch(/\/stations\/0\/takes: the first station must take the product's first stage, 'empty'/);
    expect(text).toMatch(/\/stations\/1\/takes: P2 takes 'two', but P1 before it gives 'one'/);
  });

  it('rejects unknown stages, stages going backwards, and shared ids', () => {
    const line = copy();
    line.stations[2].gives = 'four';
    line.stations[1].gives = 'one';
    line.stations[1].takes = 'two';
    line.stations[2].code = 'P1';
    const text = messages(validateLineSpec(line));
    expect(text).toMatch(/'four' is not one of the product's stages/);
    expect(text).toMatch(/gives 'one', an earlier stage than the 'two' it takes/);
    expect(text).toMatch(/\/stations\/2\/code: 'P1' is also station 1's code/);
  });

  it('warns when the last stages are never reached', () => {
    const line = copy();
    line.stations.pop();
    expect(validateLineSpec(line).warnings[0].message).toMatch(/never reached/);
  });

  it('keeps the template to what the line can do', () => {
    const one = copy();
    one.stations = one.stations.slice(0, 1);
    one.stations[0].gives = 'three';
    expect(messages(validateLineSpec(one))).toMatch(/an L line needs at least two stations/);
    const late = copy();
    late.layout.turnAfter = 2;
    expect(messages(validateLineSpec(late))).toMatch(/turn must come after one of stations 1 to 2/);
  });

  it('wants every assumption to point at something', () => {
    const line = copy();
    line.assumptions[0].refs = ['/layout/nothing'];
    expect(messages(validateLineSpec(line))).toMatch(/'\/layout\/nothing' points at nothing/);
  });
});

describe('a line spec with its station specs', () => {
  it('accepts the example line laid out in an L', () => {
    const line = copy();
    expect(messages(validateLineSpec(line, { stations: specsOf(line) }))).toBe('');
  });

  it('accepts every template on enough floor', () => {
    ['straight', 'L', 'U'].forEach((template) => {
      const line = copy();
      line.layout = { ...line.layout, template, floor: null };
      expect(messages(validateLineSpec(line, { stations: specsOf(line) })), template).toBe('');
    });
  });

  it('says when the line does not fit the floor', () => {
    const line = copy();
    line.layout.template = 'straight';
    line.layout.floor = [8, 3];
    expect(messages(validateLineSpec(line, { stations: specsOf(line) }))).toMatch(/\/layout\/floor: the straight line needs 10\.6 × 2\.3 m of floor, more than the 8 × 3 m/);
  });

  it('passes on what the layout itself finds', () => {
    const line = copy();
    line.layout.template = 'straight';
    const specs = specsOf(line);
    // P2's footprint reaches 3 m back from its input, into P1 on a straight line.
    specs['line-demo-p2'].layout.footprint.center = [-3, 0.05];
    const result = validateLineSpec(line, { stations: specs });
    expect(messages(result)).toMatch(/\/layout: the straight layout doesn't work: stations 1 and 2 overlap/);
  });

  it('wants each station spec to name its line, its place and its neighbours', () => {
    const line = copy();
    const specs = specsOf(line);
    specs['line-demo-p2'].meta.line.order = 3;
    specs['line-demo-p2'].connections.upstream = { station: 'bearing-press', stage: 'one' };
    specs['line-demo-p3'].connections.downstream = { station: 'line-demo-p1', stage: 'three' };
    const text = messages(validateLineSpec(line, { stations: specs }));
    expect(text).toMatch(/P2's spec must have meta.line = \{ id: 'line-demo', order: 2 \}/);
    expect(text).toMatch(/P2's spec must have connections.upstream.station 'line-demo-p1' \(P1\); it has 'bearing-press'/);
    expect(text).toMatch(/P3's spec has connections.downstream 'line-demo-p1', but it is the last station/);
  });

  it("wants the line's product at the line's stages", () => {
    const line = copy();
    const specs = specsOf(line);
    specs['line-demo-p1'].products[0].leaves.stage = 'two';
    specs['line-demo-p3'].products[0].id = 'Pallet';
    const text = messages(validateLineSpec(line, { stations: specs }));
    expect(text).toMatch(/P1's spec has the product leave at stage 'two', but the line expects 'one'/);
    expect(text).toMatch(/P3's spec has no product 'Tray'/);
  });

  it('wants one belt height for the whole line', () => {
    const line = copy();
    const specs = specsOf(line);
    specs['line-demo-p2'].connections.interface.height = 0.75;
    expect(messages(validateLineSpec(line, { stations: specs }))).toMatch(/P2's spec's connections.interface.height is at 0.75 m; the line's belts are at 0.9 m/);
  });

  it('names a station without a spec, and lays out only when all are there', () => {
    const line = copy();
    const specs = specsOf(line);
    delete specs['line-demo-p3'];
    const text = messages(validateLineSpec(line, { stations: specs }));
    expect(text).toMatch(/P3 \(line-demo-p3\) has no station spec yet/);
    expect(text).not.toMatch(/layout/);
  });
});

describe('footprintBox', () => {
  it('turns every footprint shape into the box the layout places', () => {
    expect(footprintBox({ shape: 'rectangle', center: [0, 0.05], size: [2.6, 2.3] })).toEqual({ center: [0, 0.05], size: [2.6, 2.3] });
    expect(footprintBox({ shape: 'circle', center: [1, 0], radius: 0.5 })).toEqual({ center: [1, 0], size: [1, 1] });
    expect(footprintBox({ shape: 'polygon', points: [[-1, -1], [2, -1], [2, 1], [-1, 1]] })).toEqual({ center: [0.5, 0], size: [3, 2] });
  });
});
