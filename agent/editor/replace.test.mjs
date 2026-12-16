import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultCrew } from '../server/crew.mjs';
import { serveBench } from './bench-server.mjs';
import { runSceneCheck } from './check-run.mjs';
import { between, solid } from './contact.mjs';
import { productNames, readLine, readTarget } from './context.mjs';
import { PartEditing, readEditLog } from './editor.mjs';
import { openAt } from './moment.mjs';
import { replaceFieldAllowed, replaceSpecProblems } from './replace-rules.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LINE = 'toy-car-line-sonnet';
const ORIGINAL = path.join(REPO, 'src/station/generated', LINE);
const EQUIPMENT = 'st2/AxleInsertEquipment.js';
const line = readLine(ORIGINAL);
const { spec } = line.stations[1];
const changed = (change) => { const copy = structuredClone(spec); change(copy); return copy; };

describe('touching and cutting in', () => {
  const block = (size, position) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial());
    mesh.position.set(...position);
    mesh.updateMatrixWorld(true);
    return solid(mesh);
  };

  it('measures a gap and a depth to about a millimetre', () => {
    const table = block([1, 0.1, 1], [0, 0, 0]);
    expect(between(table, block([0.1, 0.1, 0.1], [0, 0.102, 0]), 0.01).gap).toBeCloseTo(0.002, 3);
    expect(between(table, block([0.1, 0.1, 0.1], [0, 0.2, 0]), 0.01).gap).toBe(Infinity);
    const pressed = between(table, block([0.1, 0.1, 0.1], [0, 0.094, 0]), 0.01);
    expect(pressed.gap).toBe(0);
    expect(pressed.depth).toBeCloseTo(0.006, 3);
  });

  it('finds a thin rod that goes right through, with no corner inside', () => {
    expect(between(block([0.2, 0.2, 0.2], [0, 0, 0]), block([0.01, 1, 0.01], [0, 0, 0]), 0).depth).toBeGreaterThan(0.08);
  });
});

describe('a moment of a station', () => {
  const open = async () => {
    let time = 0;
    const runtime = { setSpeed() {}, start() {}, update(delta) { time += delta; } };
    return { runtime, read: () => ({ step: ['Pick', 'Pick up part', 'Place'][Math.floor(time / 2) % 3] }) };
  };

  it('is found by its step, the one named in full first, and says which steps there are', async () => {
    expect((await openAt(open, { step: 'pick', at: 0.5 })).at).toMatchObject({ step: 'Pick', time: 1 });
    expect((await openAt(open, { step: 'up part', at: 0 })).at.step).toBe('Pick up part');
    expect((await openAt(open, { step: 'Pick', nth: 2, at: 0.5 })).at.time).toBeCloseTo(7, 1);
    await expect(openAt(open, { step: 'Weld' })).rejects.toThrow('Pick | Pick up part | Place');
  });
});

describe('what a replacement may change in the spec', () => {
  it('opens the machine and the process, never ids, other machines or the product', () => {
    const robot = spec.equipment.findIndex((item) => item.id === 'AxleRobot');
    const allowed = (pointer) => replaceFieldAllowed(pointer, spec, ['AxleRobot']);
    expect(allowed(`/equipment/${robot}/tools/0/kind`)).toBe(true);
    expect(allowed('/process/steps/1/duration')).toBe(true);
    expect(allowed('/acceptance/0/check/target')).toBe(true);
    expect(allowed(`/equipment/${robot}/id`)).toBe(false);
    expect(allowed(`/equipment/${robot + 1}/size`)).toBe(false);
    expect(allowed('/products/0/parts/1/end/at')).toBe(false);
    expect(allowed('/products/0/size')).toBe(false);
    expect(allowed('/meta/summary')).toBe(true);
    expect(allowed('/meta/id')).toBe(false);
    expect(allowed('/connections')).toBe(false);
  });

  it('holds the station to its job: the steps, their order, the criteria and the ids', () => {
    const problems = (change) => replaceSpecProblems(spec, changed(change)).join('\n');
    expect(problems((copy) => {
      copy.process.steps[1].duration = 4;
      copy.process.steps.splice(2, 0, { ...copy.process.steps[1], id: 'build-vacuum' });
      copy.acceptance.find((item) => item.id === 'AC-unit-interval').check.target = 11;
    })).toBe('');
    expect(problems((copy) => { copy.process.steps.splice(1, 1); })).toContain('"install-axle-a" is gone');
    expect(problems((copy) => { copy.process.steps[1].part = 'AxleB'; })).toContain('another part');
    expect(problems((copy) => { copy.process.steps.reverse(); })).toContain('the order of the work stays');
    expect(problems((copy) => { copy.acceptance.pop(); })).toContain('is gone');
    expect(problems((copy) => { copy.acceptance.find((item) => item.id === 'AC-placement').check.tolerance = 0.5; })).toContain('judged another way');
    expect(problems((copy) => { copy.acceptance.find((item) => item.id === 'AC-unit-interval').check.tolerance = 0.9; })).toContain('judged another way');
    expect(problems((copy) => { copy.equipment.find((item) => item.id === 'AxleRobot').tools[0].id = 'Cup'; })).toContain('lost the tool id AxleGripper');
  });
});

describe('the agent at its bench', () => {
  const GRIPPER = { station: 'st2', path: ['AxleRobot', 'J1', 'J2', 'J3', 'J4', 'Tool', 'AxleGripper'].map((name) => ({ name, index: 0 })) };
  const RED = { file: EQUIPMENT, old: 'color: 0x2f6fb0', new: 'color: 0x701818' };
  let root;
  let editor;
  let turns; // what the model does in each call
  let checks;
  let asked;

  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'twingen-replace-'));
    cpSync(ORIGINAL, path.join(root, 'station/generated', LINE), { recursive: true });
    [turns, checks, asked] = [[], [], []];
    editor = new PartEditing({
      crew: defaultCrew,
      station: path.join(root, 'station'),
      records: path.join(root, 'edits'),
      engine: (_, { replace = false } = {}) => ({
        send: async (text, options) => {
          asked.push({ replace, text });
          return { output: replace ? await turns.shift()(options.bench, options.mcp) : { kind: 'replace', message: '', edits: [], spec: [], also: [] }, costUsd: 0.1 };
        },
      }),
      check: async (input) => ({ also: [], facts: { station: 'ST2', unitSeconds: { before: 10, after: 11 }, lineSeconds: { before: 391, after: 391 } }, known: { seen: true }, ...checks.shift()?.(input), problems: checks.problems?.shift() ?? [] }),
      pictures: async () => null,
    });
    return () => rmSync(root, { recursive: true, force: true });
  });
  const edit = async (request, body = GRIPPER) => {
    editor.edit(LINE, { ...body, request });
    await editor.done;
    return editor.view(LINE).job;
  };
  const drafts = () => (existsSync(path.join(root, 'station/drafts')) ? readdirSync(path.join(root, 'station/drafts')) : []);
  const done = (more) => ({ kind: 'done', message: 'A suction tool now lifts the axles.', advice: '', suggestions: [], ...more });

  it('takes over from the first call, changes the cycle too, and ends as a candidate with its times', async () => {
    turns = [async (bench) => {
      const said = await bench.use('change', { edits: [RED, { file: 'st2/AxleInsertDefinition.js', old: 'clearY: 1.0', new: 'clearY: 1.05' }] });
      expect(said[0].text).toContain('Changed: st2/AxleInsertEquipment.js');
      expect((await bench.use('read', { file: 'st2/AxleInsertCycle.js', find: 'queuePickPlace(this' }))[0].text).toContain('queuePickPlace(this');
      expect((await bench.use('test'))[0].text).toContain('Everything passes');
      return done({ advice: 'One second slower.' });
    }];
    const job = await edit('make it a suction cup');
    expect(asked.map((call) => call.replace)).toEqual([false, true]);
    expect(asked[1].text).toContain('name="st2/AxleInsertCycle.js">');
    expect(job).toMatchObject({ status: 'ready', kind: 'replace', advice: 'One second slower.', times: { station: 'ST2', unit: { before: 10, after: 11 } }, costUsd: 0.2 });
    expect(drafts()).toEqual([job.folder]);
    expect(readEditLog(path.join(root, 'edits'))[0]).toMatchObject({ kind: 'replace', tried: { change: 1, read: 1, test: 1 } });
  });

  it('asks again once when a first call hangs, and says so in plain words when that hangs too', async () => {
    let hangs = 1;
    const { engine } = editor;
    editor.engine = (...args) => (hangs-- > 0 ? { send: async () => { throw new Error('C:/x/claude.exe timed out after 150 s'); } } : engine(...args));
    turns = [async () => ({ kind: 'impossible', message: 'No.', advice: '', suggestions: [] })];
    expect(await edit('make it a screwdriver')).toMatchObject({ status: 'refused', message: 'No.' });
    editor.close(LINE);
    hangs = 2;
    expect(await edit('make it a screwdriver')).toMatchObject({ status: 'failed', error: expect.stringContaining('gave no answer in time') });
  });

  it('goes on from its last design when the user wants it different', async () => {
    turns = [
      async (bench) => { await bench.use('change', { edits: [RED] }); return done(); },
      async (bench) => { await bench.use('change', { edits: [{ ...RED, old: RED.new, new: 'color: 0x111111' }], spec: [{ op: 'replace', path: '/equipment/3/tools/0/name', value: 'Suction tool' }] }); return done(); },
    ];
    const first = await edit('make it a suction cup');
    const second = await edit('with two cups');
    expect(second.status).toBe('ready');
    // The panel names the parts of the candidate in its own words, and those of the line as before.
    const named = ({ stations }) => stations[1].spec.equipment[3].tools[0].name;
    expect([named(second), named(editor.view(LINE))]).toEqual(['Suction tool', 'Parallel gripper']);
    expect(asked[2].text).toContain('with two cups');
    expect(drafts()).toEqual([second.folder]);
    expect(second.folder).not.toBe(first.folder);
    editor.keep(LINE, second.n);
    expect(editor.view(LINE).edits).toHaveLength(1);
  });

  it('passes on why something can\'t work and what would, and leaves nothing behind', async () => {
    turns = [async (bench) => {
      await bench.use('change', { edits: [RED] });
      await bench.use('test');
      return { kind: 'impossible', message: 'Wood is not magnetic.', advice: '', suggestions: ['Use a soft gripper'] };
    }];
    expect(await edit('make it a magnet')).toMatchObject({ status: 'refused', message: 'Wood is not magnetic.', suggestions: ['Use a soft gripper'], n: null });
    expect(drafts()).toEqual([]);
  });

  it('does not take the model\'s word: what fails the check goes back, and is dropped in the end', async () => {
    checks.problems = [1, 2, 3].map((n) => [`AxleA floats ${n}`]);
    const recolour = (from, to) => async (bench) => { await bench.use('change', { edits: [{ ...RED, old: from, new: to }] }); return done(); };
    turns = [recolour(RED.old, 'color: 0x000001'), recolour('color: 0x000001', 'color: 0x000002'), recolour('color: 0x000002', 'color: 0x000003')];
    const job = await edit('make it a suction cup');
    expect(asked[2].text).toContain('AxleA floats 1');
    expect(job).toMatchObject({ status: 'failed', n: null });
    expect(job.error).toContain('AxleA floats 3');
    expect(drafts()).toEqual([]);
  });

  it('refuses on the bench what is not the machine\'s, all or nothing', async () => {
    turns = [async (bench) => {
      const refused = async (input) => (await bench.use('change', input))[0].text;
      expect(await refused({ edits: [RED, { file: 'kit/Robots.js', old: 'a', new: 'b' }] })).toContain('not yours to change');
      expect(await refused({ edits: [{ ...RED, new: 'color: fetch("http://x")' }] })).toContain('no use for fetch');
      expect(await refused({ edits: [{ file: 'product/index.js', old: 'a', new: 'b' }] })).toContain('not yours to change');
      expect(await refused({ spec: [{ op: 'replace', path: '/products/0/size', value: [1, 1, 1] }] })).toContain('may not change');
      expect(await refused({ also: ['Nothing'] })).toContain('not a machine of this station');
      expect((await bench.use('measure', { objects: ['AxleA'] }))[0].text).toContain('Nothing has been changed yet');
      expect((await bench.use('rm', {}))[0].text).toContain('no tool');
      expect(bench.tools.map((tool) => tool.name)).toEqual(['read', 'measure', 'change', 'test']); // no browser, no look
      return { kind: 'impossible', message: 'No.', advice: '', suggestions: [] };
    }];
    expect((await edit('x')).message).toBe('No.');
  });

  it('is served to the model on this computer only, under a secret address', async () => {
    const server = await serveBench({ tools: [{ name: 'test' }], use: async (name) => [{ type: 'text', text: `did ${name}` }] });
    const { url } = server.config.mcpServers.bench;
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f-]{36}$/);
    const call = (method, params, at = url) => fetch(at, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    expect((await (await call('tools/list')).json()).result.tools).toEqual([{ name: 'test' }]);
    expect((await (await call('tools/call', { name: 'test', arguments: {} })).json()).result.content[0].text).toBe('did test');
    expect((await call('tools/list', {}, new URL('/', url))).status).toBe(404);
    server.close();
  });
});

describe('the check of a replaced part', () => {
  it('knows the gripper\'s grip, and asks for the old part to go', async () => {
    const target = { ...readTarget({ station: 'st2', path: [{ name: 'AxleRobot', index: 0 }] }, line), also: [] };
    const result = await runSceneCheck({
      mode: 'replace', before: ORIGINAL, after: ORIGINAL, target, products: productNames(line),
      stations: line.stations.map((station) => ({ folder: station.folder, code: station.code, machines: station.spec.equipment.map((item) => item.id) })),
    });
    expect(result.problems).toEqual([expect.stringContaining('The old part is still there in full')]);
    expect(result.facts.carried.join()).toMatch(/AxleA.*presses 4\.0 mm.*AxleB/);
    expect(result.facts.unitSeconds).toEqual({ before: 10, after: 10 });
  }, 120_000);
});
