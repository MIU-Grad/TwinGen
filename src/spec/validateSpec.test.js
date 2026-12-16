import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { insideFootprint, resolvePointer, validateSpec } from './validateSpec.js';
import { VIEWS } from '../verify/TestAddress.js';
import st2 from '../station/printer-line/st2-frame/spec.json';

const STATIONS = fileURLToPath(new URL('../station/', import.meta.url));
const specFiles = readdirSync(STATIONS, { recursive: true }).filter((file) => path.basename(file) === 'spec.json' && !file.startsWith('drafts')); // drafts: lines being edited, git-ignored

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

    // npm run verify finds a station's spec by its meta.id.
    it(`${file} has the id of the station in its folder`, async () => {
      const spec = JSON.parse(readFileSync(path.join(STATIONS, file), 'utf8'));
      const manifest = await import(/* @vite-ignore */ path.join(STATIONS, path.dirname(file), 'manifest.js'));
      expect(spec.meta.id).toBe(manifest.default.id);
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

  it('refuse a placement check on a part without an end pose', () => {
    const criterion = st2.acceptance.findIndex((entry) => entry.check?.kind === 'partPlacement');
    const result = changed((spec) => {
      delete spec.products[0].parts.find((part) => part.id === 'Bed').end;
    });
    const at = st2.acceptance[criterion].check.parts.indexOf('Bed');
    expect(errorAt(result, `/acceptance/${criterion}/check/parts/${at}`).message).toBe('Bed has no end pose to check against');
  });

  it('read a pose on equipment in the station frame', () => {
    const motor = st2.products[0].parts.findIndex((part) => part.id === 'Motor_Z');
    const onConveyor = changed((spec) => { spec.products[0].parts[motor].start = { place: 'MainConveyor', at: [0.6, 0.9, -0.2] }; });
    expect(onConveyor.errors).toEqual([]);
    const outOfReach = changed((spec) => { spec.products[0].parts[motor].start = { place: 'MainConveyor', at: [1.15, 0.9, 0] }; });
    expect(errorAt(outOfReach, `/products/0/parts/${motor}/start/at`).message).toBe("Motor_Z's start pose is out of reach: x = 1.150 is outside AssemblyGantry's x range [-0.75, 0.75]");
    const nowhere = changed((spec) => { spec.products[0].parts[motor].start.place = 'Nowhere'; });
    expect(errorAt(nowhere, `/products/0/parts/${motor}/start/place`).message).toBe("'Nowhere' is not 'assembled', a container of Printer or a piece of equipment");
  });

  // Found in the end-to-end test (2026-12-12): a pose on equipment is in the station frame, so a
  // point that is not on that equipment means the frame was mixed up.
  it('find a part that should lie on a piece of equipment and does not', () => {
    const motor = st2.products[0].parts.findIndex((part) => part.id === 'Motor_Z');
    const path = `/products/0/parts/${motor}/start/at`;
    const beside = changed((spec) => { spec.products[0].parts[motor].start = { place: 'ScrewPresenter', at: [0.6, 0.9, -0.4] }; });
    expect(errorAt(beside, path).message).toBe("Motor_Z's start pose lies on ScrewPresenter, so 'at' is in the station frame, but [0.6, 0.9, -0.4] is outside its envelope on the floor (1.1 × 0.36 m around [1.72, -1.05]). A point in the product frame belongs to a pose whose place is 'assembled' or a container of the product");
    const above = changed((spec) => { spec.products[0].parts[motor].start = { place: 'MainConveyor', at: [0.6, 1.5, 0] }; });
    expect(errorAt(above, path).message).toMatch(/its height 1\.5 m is not between -0\.01 and 0\.9\d+ m/);
    // The envelope turns with the equipment's yaw: a long item turned 90° is long along Z.
    const turned = (at) => changed((spec) => {
      spec.equipment.find((item) => item.id === 'MainConveyor').yaw = 90;
      spec.products[0].parts[motor].start = { place: 'MainConveyor', at };
    });
    expect(errorAt(turned([0, 0.9, 0.3]), path)).toBeUndefined();
    expect(errorAt(turned([0.6, 0.9, 0]), path).message).toMatch(/outside its envelope/);
  });

  it('find a gripper that opens too little for its part, or wider than its fingers go', () => {
    const pick = st2.process.steps.findIndex((step) => step.action === 'pickPlace' && step.tool === 'Gripper');
    const part = st2.process.steps[pick].part;
    const width = st2.products[0].parts.find((entry) => entry.id === part).gripWidth;
    const gripper = (openGap) => changed((spec) => { spec.equipment.find((item) => item.id === 'AssemblyGantry').tools[0].openGap = openGap; });
    expect(errorAt(gripper(width + 0.005), `/process/steps/${pick}/tool`).message).toMatch(new RegExp(`opens to ${width + 0.005} m, too little for ${part}`));
    expect(errorAt(gripper(0.3), `/process/steps/${pick}/tool`).message).toBe("the tool Gripper opens to 0.3 m, wider than AssemblyGantry's fingers go (maxGap 0.26 m): lower openGap or raise the robot's maxGap option");
    const wide = changed((spec) => { spec.products[0].parts.find((entry) => entry.id === part).gripWidth = 0.27; });
    expect(errorAt(wide, `/process/steps/${pick}/part`).message).toBe(`${part}'s grip width 0.27 m is wider than AssemblyGantry's fingers open (maxGap 0.26 m)`);
  });

  it('accept exactly the camera views the test address knows', () => {
    const at = st2.acceptance.findIndex((entry) => entry.checkedBy === 'reviewer');
    const withView = (view) => changed((spec) => { spec.acceptance[at].views = [view]; });
    Object.keys(VIEWS).forEach((view) => expect(withView(view).valid).toBe(true));
    expect(withView('focus:AssemblyGantry').valid).toBe(true);
    expect(withView('side').valid).toBe(false);
  });

  it('keep the phases in order', () => {
    const result = changed((spec) => { spec.process.steps[0].phase = 'output'; });
    expect(errorAt(result, '/process/steps/1/phase').message).toContain("after a later phase");
  });

  it('time the usual outcome only, and find steps for an outcome that does not exist', () => {
    const workTime = (spec) => spec.acceptance.find((criterion) => criterion.id === 'AC-work-time');
    const withDetour = (edit) => changed((spec) => {
      spec.process.outcomes = [{ id: 'pass', name: 'Passed', when: 'Usually.' }, { id: 'rework', name: 'Reworked', when: 'Rarely.' }];
      const at = spec.process.steps.findIndex((step) => step.phase === 'output');
      const detour = { id: 'rework', phase: 'work', state: workTime(spec).check.states[0], name: 'Reworking', action: 'custom', duration: 30, onlyFor: 'rework' };
      spec.process.steps.splice(at, 0, detour);
      edit?.(spec, at);
    });
    const ok = withDetour();
    expect(ok.errors).toEqual([]);
    expect(ok.warnings).toEqual([]);
    const counted = withDetour((spec) => { spec.process.outcomes.reverse(); });
    expect(counted.warnings.some((warning) => warning.message.includes('add up to'))).toBe(true);
    const unknown = withDetour((spec, at) => { spec.process.steps[at].onlyFor = 'scrap'; });
    expect(unknown.errors.some((error) => error.message === "no outcome 'scrap' in process.outcomes")).toBe(true);
  });

  it('let a product made at the station skip the upstream stage', () => {
    const extra = (madeHere) => changed((spec) => {
      const box = structuredClone(spec.products[0]);
      Object.assign(box, { id: 'Box', madeHere, arrives: { stage: 'flat', description: 'Folded flat.' } });
      box.parts = [{ id: 'Lid', name: 'Lid', size: [0.1, 0.01, 0.1], looks: 'Grey.', handledHere: false }];
      delete box.carrier;
      delete box.containers;
      spec.products.push(box);
    });
    expect(extra(false).errors.some((error) => error.message.includes('Box arrives'))).toBe(true);
    expect(extra(true).errors.some((error) => error.message.includes('Box arrives'))).toBe(false);
  });

  it('check an envelope around its own centre when it is not the position', () => {
    const gantry = (spec) => spec.equipment.findIndex((item) => item.kind === 'cartesianGantry');
    const moved = (center) => changed((spec) => { spec.equipment[gantry(spec)].envelopeCenter = center; });
    const at = `/equipment/${gantry(st2)}/size`;
    expect(moved([0, 0]).warnings.some((warning) => warning.path === at)).toBe(false);
    expect(moved([0, -1.5]).warnings.some((warning) => warning.path === at)).toBe(true);
  });

  it('accept a fixed number as the panel bar total', () => {
    expect(changed((spec) => { spec.states.panel.bar.total = 1; }).errors).toEqual([]);
    expect(errorAt(changed((spec) => { spec.states.panel.bar.total = 'nothing'; }), '/states/panel/bar/total')).toBeTruthy();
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
