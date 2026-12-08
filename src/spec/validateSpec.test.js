import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { insideFootprint, resolvePointer, validateSpec } from './validateSpec.js';
import st2 from '../station/printer-line/st2-frame/spec.json';

const STATIONS = fileURLToPath(new URL('../station/', import.meta.url));
const specFiles = readdirSync(STATIONS, { recursive: true }).filter((file) => path.basename(file) === 'spec.json');

/** ST2's spec with one change made by `edit`. */
function changed(edit) {
  const spec = structuredClone(st2);
  edit(spec);
  return validateSpec(spec);
}

const errorAt = (result, at) => result.errors.find((error) => error.path === at);

describe('station specs in the repository', () => {
  it('include ST2', () => {
    expect(specFiles).toContain(path.join('printer-line', 'st2-frame', 'spec.json'));
  });

  specFiles.forEach((file) => {
    it(`${file} is valid, with no warnings`, () => {
      const result = validateSpec(JSON.parse(readFileSync(path.join(STATIONS, file), 'utf8')));
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
    });
  });
});

describe('shape errors (the schema)', () => {
  it('name a missing field and where it is missing', () => {
    const result = changed((spec) => { delete spec.meta.summary; });
    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual({ path: '/meta', message: "missing 'summary'" });
  });

  it('reject unknown fields, wrong units and out-of-range numbers', () => {
    const result = changed((spec) => {
      spec.meta.colour = '#ffffff';
      spec.meta.units.length = 'mm';
      spec.equipment[0].size[0] = -1;
    });
    expect(result.errors).toEqual(expect.arrayContaining([
      { path: '/meta', message: "unknown field 'colour'" },
      { path: '/meta/units/length', message: 'must be "m"' },
      expect.objectContaining({ path: '/equipment/0/size/0' }),
    ]));
  });

  it('judge a check by its kind', () => {
    const result = changed((spec) => { spec.acceptance[0].check = { kind: 'stateTime', target: 43 }; });
    expect(result.errors).toContainEqual({ path: '/acceptance/0/check', message: "missing 'states'" });
    expect(changed((spec) => { spec.acceptance[0].check.kind = 'cycleTime'; }).valid).toBe(false);
  });

  it('need views and times for reviewer criteria', () => {
    const at = st2.acceptance.findIndex((criterion) => criterion.checkedBy === 'reviewer');
    const result = changed((spec) => { delete spec.acceptance[at].times; });
    expect(result.errors).toContainEqual({ path: `/acceptance/${at}`, message: "missing 'times'" });
  });
});

describe('cross-checks', () => {
  const stepIndex = (id) => st2.process.steps.findIndex((step) => step.id === id);
  const partIndex = (id) => st2.products[0].parts.findIndex((part) => part.id === id);

  it('find a step in a state that does not exist', () => {
    const at = stepIndex('install-bed');
    const result = changed((spec) => { spec.process.steps[at].state = 'BED_FITTING'; });
    expect(errorAt(result, `/process/steps/${at}/state`).message).toContain("'BED_FITTING'");
  });

  it('find references to equipment, tools and parts that do not exist', () => {
    const at = stepIndex('screw-bed');
    const result = changed((spec) => {
      spec.process.steps[at].tool = 'NutRunner';
      spec.process.steps[at].part = 'Bedd';
      spec.simulation.resources[0].equipment.push('Robot9');
    });
    expect(errorAt(result, `/process/steps/${at}/tool`).message).toBe("no tool 'NutRunner'");
    expect(errorAt(result, `/process/steps/${at}/part`).message).toBe("no part 'Bedd'");
    expect(errorAt(result, '/simulation/resources/0/equipment/3').message).toBe("no equipment 'Robot9'");
  });

  it('find a part placed out of the robot\'s reach, and its screws', () => {
    const at = partIndex('Motor_Z');
    const result = changed((spec) => { spec.products[0].parts[at].end.at[0] = 1.4; });
    expect(errorAt(result, `/products/0/parts/${at}/end/at`).message).toContain("x = 1.090 is outside AssemblyGantry's x range");
    expect(errorAt(result, `/products/0/parts/${at}/screws/0`)).toBeTruthy();
  });

  it('refuse a simulated time faster than the 3D cycle', () => {
    const result = changed((spec) => {
      spec.simulation.phases[1].min = 40;
      spec.simulation.phases[1].typical = 41;
    });
    expect(errorAt(result, '/simulation/phases/1/min').message).toBe("40 s is faster than the 3D cycle's work steps (43.00 s)");
  });

  it('find equipment outside the footprint, and envelopes that overhang it', () => {
    const presenter = st2.equipment.findIndex((item) => item.id === 'ScrewPresenter');
    const result = changed((spec) => {
      spec.equipment[presenter].position = [3, 0, 0];
      spec.equipment[1].size[0] = 6;
    });
    expect(errorAt(result, `/equipment/${presenter}/position`).message).toBe('ScrewPresenter stands outside the footprint');
    expect(result.warnings).toContainEqual({ path: '/equipment/1/size', message: "MainConveyor's envelope reaches outside the footprint" });
  });

  it('find an object name used twice', () => {
    const result = changed((spec) => { spec.equipment.at(-1).id = 'Gripper'; });
    expect(result.errors.some((error) => error.message.startsWith("'Gripper' is used twice"))).toBe(true);
  });

  it('find a product stage that does not match the neighbours', () => {
    const result = changed((spec) => { spec.connections.downstream.stage = 'wired'; });
    expect(errorAt(result, '/connections/downstream/stage').message).toBe("downstream expects 'wired' but Printer leaves as 'framed'");
  });

  it('find unknown status fields in the panel, the sidebar and the steps', () => {
    const result = changed((spec) => {
      spec.states.panel.rows[0].show = '{serial}';
      spec.states.sidebar[0].show = '{mode}';
      spec.process.steps[0].status.belt = 'ON';
    });
    expect(errorAt(result, '/states/panel/rows/0/show').message).toBe("'{serial}' is not a status field");
    expect(errorAt(result, '/states/sidebar/0/show').message).toBe("'{mode}' is not a status field");
    expect(errorAt(result, '/process/steps/0/status/belt')).toBeTruthy();
  });

  it('find an assumption that points at nothing', () => {
    const result = changed((spec) => { spec.assumptions[0].refs.push('/simulation/phases/7'); });
    expect(errorAt(result, '/assumptions/0/refs/1').message).toBe("'/simulation/phases/7' points at nothing");
  });

  it('warn when stated durations do not add up', () => {
    const at = stepIndex('install-motor-z');
    const result = changed((spec) => { spec.process.steps[at].duration = 2.5; });
    expect(result.valid).toBe(true);
    expect(result.warnings).toEqual(expect.arrayContaining([
      { path: `/process/steps/${at}/duration`, message: "'install-motor-z' says 2.5 s but its recipe adds up to 3.20 s" },
    ]));
  });

  it('keep the phases in order', () => {
    const result = changed((spec) => { spec.process.steps[0].phase = 'output'; });
    expect(errorAt(result, '/process/steps/1/phase').message).toContain("after a later phase");
  });
});

describe('helpers', () => {
  it('tell whether a floor point is inside any footprint shape', () => {
    expect(insideFootprint({ shape: 'rectangle', center: [0, 0], size: [2, 1] }, [0.9, 0.4])).toBe(true);
    expect(insideFootprint({ shape: 'rectangle', center: [0, 0], size: [2, 1] }, [1.1, 0])).toBe(false);
    expect(insideFootprint({ shape: 'circle', center: [1, 1], radius: 1 }, [1.5, 1.5])).toBe(true);
    expect(insideFootprint({ shape: 'circle', center: [1, 1], radius: 1 }, [0, 0])).toBe(false);
    const ell = { shape: 'polygon', points: [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]] };
    expect(insideFootprint(ell, [0.5, 1.5])).toBe(true);
    expect(insideFootprint(ell, [1.5, 1.5])).toBe(false);
    expect(insideFootprint(ell, [1.5, 1.5], 0.6)).toBe(true);
  });

  it('resolve JSON Pointers', () => {
    expect(resolvePointer(st2, '/simulation/phases/1/typical')).toBe(43);
    expect(resolvePointer(st2, '/meta/nothing')).toBe(undefined);
    expect(resolvePointer({ 'a/b': 1 }, '/a~1b')).toBe(1);
  });
});
