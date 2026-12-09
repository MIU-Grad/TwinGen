import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApi } from '../../agent/server/api.js';
import { extractionRoutes } from '../../agent/extraction/routes.js';
import { runRoutes, placeLine } from '../../agent/orchestrator/routes.js';
import { EDGES, GraphError, MAX_FIX_ROUNDS, moveTo, runUntilInterrupt } from '../../agent/orchestrator/graph.js';
import { FLOW } from '../../agent/crew/crew.js';
import { preloadComponentAssets } from '../../src/station/library/core/assets.js';
import { registry } from '../../src/station/library/components/index.js';

const setup = (opts = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'run-'));
  const outRoot = join(root, 'generated');
  // State (sessions, runs, ledger, crew settings: all on Mock) under the temp root; rehearsals read the project.
  const api = createApi({ root, extraRoutes: [...extractionRoutes(), ...runRoutes({ outRoot, projectRoot: process.cwd(), ...opts })] });
  const call = async (method, path, body) => {
    const r = await api.handle(method, path, body);
    if (r.status !== 200) throw Object.assign(new Error(r.json.error), { status: r.status });
    return r.json;
  };
  return { call, outRoot };
};

const approvedSpec = async (call, message) => {
  const { session } = await call('POST', '/api/extract/start', { message });
  let s = session;
  if (s.phase === 'clarify') s = (await call('POST', '/api/extract/answer', { id: s.id, answers: Object.fromEntries(s.asked.filter((q) => !q.answered).map((q) => [q.id, { default: true }])) })).session;
  return (await call('POST', '/api/extract/approve', { id: s.id })).session;
};

describe('the graph', () => {
  it('uses the crew flow’s node names, and refuses moves it does not have', () => {
    for (const step of FLOW) expect(Object.keys(EDGES)).toContain(step.node);
    const run = { node: 'build', trail: [] };
    expect(() => moveTo(run, 'done')).toThrow(GraphError);
    moveTo(run, 'checks');
    expect(run.trail.at(-1)).toMatchObject({ from: 'build', to: 'checks' });
  });

  it('stops at an interrupt and goes on from it', async () => {
    const run = { node: 'clarify', trail: [] };
    let approved = false;
    const nodes = {
      clarify: async () => ({ next: 'spec' }),
      spec: async () => ({ next: 'approve' }),
      approve: async () => (approved ? { next: 'build' } : { interrupt: { kind: 'approve' } }),
      build: async () => ({ next: 'checks' }),
      checks: async () => ({ next: 'done' }),
    };
    expect(await runUntilInterrupt(run, nodes)).toEqual({ interrupt: { kind: 'approve' } });
    approved = true;
    expect(await runUntilInterrupt(run, nodes)).toEqual({ done: true });
    expect(run.trail.map((t) => t.to)).toEqual(['spec', 'approve', 'build', 'checks', 'done']);
  });

  it('caps the fix loop', () => expect(MAX_FIX_ROUNDS).toBeLessThanOrEqual(3));
});

describe('placing a new line', () => {
  it('never reuses a folder, and sorts after the last line', () => {
    const p = placeLine(join(process.cwd(), 'src/station/generated'), 'printer line gen');
    expect(p.lineId).toBe('printer-line-gen-2');
    expect(p.order).toBeGreaterThan(101);
  });
});

describe('a run', () => {
  it('on Mock without recordings, the build stops with a clear error, nothing written', async () => {
    const { call, outRoot } = setup();
    const s = await approvedSpec(call, 'Cans, 900 per hour: fill, seal, label. You decide the rest.');
    const { run } = await call('POST', '/api/run/start', { session: s.id, mode: 'llm' });
    expect(run.trail.map((t) => t.to)).toEqual(['spec', 'approve', 'build']);
    expect(run.interrupt).toMatchObject({ kind: 'error', code: 'mock' });
    expect(existsSync(outRoot)).toBe(false);
  });

  it('refuses a spec that is not approved', async () => {
    const { call } = setup();
    const { session } = await call('POST', '/api/extract/start', { message: 'Bottles: fill, cap. You decide.' });
    await expect(call('POST', '/api/run/start', { session: session.id, mode: 'rehearsal' })).rejects.toMatchObject({ status: 409 });
  });

  it('the bottling rehearsal: every gate shows a spec.json diff, the line is written and passes the checks', async () => {
    await preloadComponentAssets(registry);
    const { call, outRoot } = setup({ play: false });
    const s = await approvedSpec(call, 'Glass juice bottles, 1200 per hour: fill, cap, inspect and pack. You decide the rest.');
    const modes = await call('GET', `/api/run/modes?session=${s.id}`);
    expect(modes.modes.find((m) => m.id === 'rehearsal').matches).toBe(true);

    let { run } = await call('POST', '/api/run/start', { session: s.id, mode: 'rehearsal' });
    const phases = [];
    while (run.interrupt?.kind === 'gate') {
      expect(run.gate.ok).toBe(true);
      expect(run.gate.specDiff.file).toMatch(new RegExp(`^${run.lineId}/[a-z-]+/spec\\.json$`));
      expect(run.gate.specDiff.ops.length).toBeGreaterThan(0);
      phases.push(`${run.gate.station}:${run.gate.phase}`);
      ({ run } = await call('POST', '/api/run/approve', { id: run.id }));
    }
    expect(phases).toEqual(['fill', 'cap', 'inspect', 'pack'].flatMap((id) => ['layout', 'machines', 'process'].map((p) => `${id}:${p}`)));
    expect(run.node).toBe('done');
    expect(run.checks.ok).toBe(true);
    expect(run.trail.map((t) => t.to)).toEqual(['spec', 'approve', 'build', 'checks', 'done']);
    const dir = join(outRoot, run.lineId);
    for (const f of ['line.spec.json', 'brief.json', 'line.js', 'manifest.js', 'fill/spec.json', 'fill/station.js', 'fill/manifest.js', 'pack/spec.json']) expect(existsSync(join(dir, f)), f).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'brief.json'), 'utf8')).status).toBe('approved');
    expect(JSON.parse(readFileSync(join(dir, 'line.spec.json'), 'utf8')).meta.source).toMatch(/rehearsal/);
  }, 120_000);

  it('a rejected gate runs that phase again with the comment', async () => {
    const { call } = setup({ play: false });
    const s = await approvedSpec(call, 'Glass juice bottles, 1200 per hour: fill, cap, inspect and pack. You decide the rest.');
    const { run } = await call('POST', '/api/run/start', { session: s.id, mode: 'rehearsal' });
    await expect(call('POST', '/api/run/reject', { id: run.id, comment: '' })).rejects.toMatchObject({ status: 400 });
    const r = await call('POST', '/api/run/reject', { id: run.id, comment: 'Move the doser closer to the belt start.' });
    expect(r.run.gate).toMatchObject({ station: 'fill', phase: 'layout' });
    expect(r.run.log.some((l) => /Sent back/.test(l.text))).toBe(true);
  }, 60_000);
});
