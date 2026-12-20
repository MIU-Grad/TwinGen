// The orchestrator's LangGraph graph (D22, step 12): gates, steps, refusals, saved progress.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import pizzaClarifier from '../mock/clarifier/pizza-topping.json';
import { defaultCrew } from './crew.mjs';
import { GATES, GateError, NODE_OF, Orchestrator } from './graph.mjs';
import { BusyError, Pipeline } from './pipeline.mjs';
import { Hub, Store, newBuild } from './store.mjs';

const folders = [];
const tempDir = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'twingen-graph-'));
  folders.push(dir);
  return dir;
};
afterEach(() => { for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const approved = { meta: { status: 'approved', revision: 1 } };

/** Stand-in steps that move a build along the way the real ones do (stageOf reads these fields). */
function fakeActions(log = []) {
  return {
    'clarifier/send': (build, body) => {
      if (!body.text) throw new Error('Write a message first.');
      log.push('clarifier');
      if (body.text === 'that is all') build.clarifier.done = true;
    },
    'clarifier/restart': () => log.push('restart'),
    'spec/write': (build) => { log.push('write'); build.spec = { current: { meta: { status: 'draft', revision: 1 } } }; },
    'spec/approve': (build) => { log.push('approve'); build.spec.current = approved; },
    'build/start': (build) => {
      log.push('build');
      build.busy = { label: 'The builder is writing the station' };
      build.build = { status: 'running' };
      return new Promise((resolve) => {
        build.finishBuild = () => { build.build = { status: 'passed' }; build.busy = null; resolve(); };
      });
    },
    'build/stop': () => log.push('stop'),
    'review/start': (build) => { log.push('review'); build.review = { status: 'accepted' }; },
  };
}

function setup(dir = tempDir(), log = []) {
  const store = new Store({ dir });
  const build = store.add(newBuild('Graph test'));
  return { dir, store, build, log, orchestrator: new Orchestrator({ store, actions: fakeActions(log), dir }) };
}

describe('the orchestrator graph', () => {
  it('maps every action a gate allows to a node, and every node is reachable from a gate', () => {
    const allowed = new Set(Object.values(GATES).flat());
    for (const action of allowed) expect(NODE_OF[action]).toBeTruthy();
    expect(new Set([...allowed].map((action) => NODE_OF[action]))).toEqual(new Set(['clarifier', 'specWriter', 'approval', 'builder', 'reviewer', 'simulation']));
  });

  it('starts a build at the describe gate and refuses what that gate does not allow', async () => {
    const { orchestrator, build, log } = setup();
    await expect(orchestrator.act(build, 'spec/approve')).rejects.toBeInstanceOf(GateError);
    expect(log).toEqual([]);
    expect(await orchestrator.where(build)).toMatchObject({ gate: 'describe', allowed: GATES.describe, steps: 0 });
  });

  it('runs each step, then routes to the gate of the build\'s new stage', async () => {
    const { orchestrator, build, log } = setup();
    await orchestrator.act(build, 'clarifier/send', { text: 'a press' });
    await orchestrator.settled(build);
    await orchestrator.act(build, 'clarifier/send', { text: 'that is all' });
    await orchestrator.settled(build);
    expect((await orchestrator.where(build)).gate).toBe('spec');
    await orchestrator.act(build, 'spec/write');
    await orchestrator.settled(build);
    await orchestrator.act(build, 'spec/approve');
    await orchestrator.settled(build);
    const where = await orchestrator.where(build);
    expect(where).toMatchObject({ gate: 'build', steps: 4, last: { node: 'approval', action: 'spec/approve', outcome: 'done' } });
    expect(log).toEqual(['clarifier', 'clarifier', 'write', 'approve']);
  });

  it('passes a step\'s own refusal back and stays at the same gate', async () => {
    const { orchestrator, build } = setup();
    await expect(orchestrator.act(build, 'clarifier/send', { text: '' })).rejects.toThrow('Write a message first.');
    await orchestrator.settled(build);
    expect(await orchestrator.where(build)).toMatchObject({ gate: 'describe', last: { outcome: 'refused', why: 'Write a message first.' } });
  });

  it('waits for a long step, refuses others meanwhile, lets a stop through, then routes on the result', async () => {
    const { orchestrator, build, log } = setup();
    Object.assign(build.clarifier, { done: true });
    build.spec = { current: approved };
    await orchestrator.act(build, 'build/start');
    expect(log).toEqual(['build']);
    await expect(orchestrator.act(build, 'review/start')).rejects.toBeInstanceOf(BusyError);
    await orchestrator.act(build, 'build/stop');
    expect((await orchestrator.where(build)).next).toEqual(['builder']);
    build.finishBuild();
    await orchestrator.settled(build);
    expect((await orchestrator.where(build)).gate).toBe('review');
    await orchestrator.act(build, 'review/start');
    await orchestrator.settled(build);
    expect((await orchestrator.where(build)).gate).toBe('done');
    expect(log).toEqual(['build', 'stop', 'review']);
  });

  it('keeps each build\'s progress in its folder across a restart, and resumes a step cut short', async () => {
    const first = setup();
    await first.orchestrator.act(first.build, 'clarifier/send', { text: 'that is all' });
    await first.orchestrator.settled(first.build);
    expect(existsSync(path.join(first.dir, first.build.id, 'graph.json'))).toBe(true);

    // A new server on the same folder: the thread is still at the spec gate, its steps counted.
    const store = new Store({ dir: first.dir });
    const again = new Orchestrator({ store, actions: fakeActions(), dir: first.dir });
    const build = store.get(first.build.id);
    expect(await again.where(build)).toMatchObject({ gate: 'spec', steps: 1 });

    // A restart in the middle of a step: the thread is left inside it and routes on from the stage.
    // (The stand-in steps don't save the build as the pipeline's do: set what they had set.)
    build.clarifier.done = true;
    build.spec = { current: approved };
    await again.act(build, 'build/start');
    const third = new Orchestrator({ store, actions: fakeActions(), dir: first.dir });
    expect((await third.where(build)).next).toEqual(['builder']);
    build.busy = null;
    build.build = { status: 'stopped' }; // what the store makes of a build that was running
    await third.act(build, 'build/start');
    expect((await third.where(build)).next).toEqual(['builder']);
  });

  it('draws itself as a Mermaid flowchart', async () => {
    const { orchestrator } = setup();
    const chart = await orchestrator.mermaid();
    for (const node of ['route', 'describe', 'spec', 'approval', 'builder', 'reviewer', 'simulation', 'done']) expect(chart).toContain(node);
  });
});

describe('the orchestrator on the real pipeline, on Mock', () => {
  it('takes the pizza topping station from its first message to the build gate', async () => {
    const dir = tempDir();
    const store = new Store({ dir });
    const crew = defaultCrew();
    for (const role of Object.values(crew.roles)) role.runsOn = 'mock';
    const pipeline = new Pipeline({ store, hub: new Hub(), pool: null, crew: () => crew });
    const actions = {
      'clarifier/send': (build, body) => pipeline.clarifierSend(build, body.text),
      'spec/write': (build) => pipeline.specWrite(build),
      'spec/approve': (build) => pipeline.specApprove(build),
    };
    const orchestrator = new Orchestrator({ store, actions, dir });
    const build = store.add(newBuild('Pizza topping station'));
    for (const entry of pizzaClarifier.log) {
      await orchestrator.act(build, 'clarifier/send', { text: entry.user });
      await orchestrator.settled(build);
    }
    expect(build.clarifier.done).toBe(true);
    expect((await orchestrator.where(build)).gate).toBe('spec');
    await orchestrator.act(build, 'spec/write');
    await orchestrator.settled(build);
    expect(build.spec.problems).toEqual([]);
    await orchestrator.act(build, 'spec/approve');
    await orchestrator.settled(build);
    expect(build.spec.current.meta.status).toBe('approved');
    expect(await orchestrator.where(build)).toMatchObject({ gate: 'build', allowed: GATES.build });
  }, 60_000);
});
