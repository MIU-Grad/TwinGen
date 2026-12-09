import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CREW, FLOW, GROUPS, checkCrew, memberOf } from '../../agent/crew/crew.js';
import { applyPreset, defaultSettings, loadSettings, parseSettings, saveSettings } from '../../agent/crew/settings.js';
import { createApi } from '../../agent/server/api.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'crew-'));

describe('the crew', () => {
  it('is valid data, every group named, ids unique', () => {
    expect(checkCrew()).toHaveLength(CREW.length);
    expect(GROUPS.map((g) => g.name)).toContain('Spec extraction crew');
    expect(JSON.stringify(GROUPS)).not.toMatch(/intake/i);
    for (const g of GROUPS) expect(CREW.some((m) => m.group === g.id)).toBe(true);
  });

  it('has the roles the merge asks for, with the right status', () => {
    expect(CREW.filter((m) => m.group === 'spec').map((m) => m.id)).toEqual(['clarifier', 'specWriter']);
    expect(CREW.filter((m) => m.group === 'simulation').every((m) => m.status === 'coming soon')).toBe(true);
    expect(CREW.filter((m) => m.group === 'scene').map((m) => m.id)).toEqual(['builder', 'checks', 'visualReviewer', 'fixer', 'partEditor']);
    expect(memberOf('visualReviewer').status).toBe('coming soon');
    expect(memberOf('checks').llm).toBe(false);
    expect(memberOf('orchestrator').note).toMatch(/LangGraph: coming soon/);
  });

  it('refuses a model role without a default, and a duplicate id', () => {
    const bad = { ...memberOf('builder'), default: null };
    expect(() => checkCrew([bad])).toThrow();
    expect(() => checkCrew([memberOf('builder'), memberOf('builder')])).toThrow(/twice/);
  });

  it('flows clarify → spec → approve (gate) → build → checks → fix ↺ checks', () => {
    expect(FLOW.map((s) => s.node)).toEqual(['clarify', 'spec', 'approve', 'build', 'checks', 'fix']);
    expect(FLOW.find((s) => s.gate).node).toBe('approve');
    expect(FLOW.at(-1).loopsTo).toBe('checks');
  });
});

describe('crew settings', () => {
  it('start every model role on Mock, so nothing is spent', () => {
    const s = defaultSettings();
    expect(Object.values(s.roles).every((r) => r.provider === 'mock')).toBe(true);
    expect(Object.keys(s.roles)).not.toContain('checks');
  });

  it('presets: best is Opus 5.5 everywhere, balanced is Sonnet to build and Haiku to talk', () => {
    const best = applyPreset('best');
    expect(Object.values(best.roles).every((r) => r.model === 'claude-opus-5-5')).toBe(true);
    const bal = applyPreset('balanced');
    expect(bal.roles.clarifier.model).toBe('claude-haiku-5-5');
    expect(bal.roles.builder.model).toBe('claude-sonnet-5-5');
    const nano = applyPreset('nano');
    expect(Object.values(nano.roles).every((r) => r.provider === 'openai' && r.model === 'gpt-5.4-nano' && r.effort === 'low')).toBe(true);
    expect(() => parseSettings(nano)).not.toThrow();
  });

  it('refuses unknown models, efforts a provider lacks, and plain-code roles', () => {
    expect(() => parseSettings({ roles: { builder: { provider: 'openai', model: 'gpt-9', effort: 'low' } } })).toThrow();
    expect(() => parseSettings({ roles: { builder: { provider: 'openai', model: 'gpt-5.4-mini', effort: 'max' } } })).toThrow();
    expect(() => parseSettings({ roles: { checks: { provider: 'mock', model: 'recorded', effort: 'low' } } })).toThrow();
  });

  it('save and load round-trip under agent/config, with no key in the file', () => {
    const root = tmp();
    saveSettings(root, applyPreset('balanced'));
    expect(loadSettings(root).preset).toBe('balanced');
    expect(readFileSync(join(root, 'agent/config/crew.json'), 'utf8')).not.toMatch(/key/i);
  });

  it('the local crew.json, if any, parses', () => {
    expect(() => loadSettings(process.cwd())).not.toThrow();
  });
});

describe('the agent API', () => {
  const SECRET = 'sk-test-0123456789abcdef';

  it('GET /api/crew serves the crew without any key', async () => {
    const api = createApi({ root: tmp(), env: { OPENAI_API_KEY: SECRET } });
    const res = await api.handle('GET', '/api/crew');
    expect(res.status).toBe(200);
    expect(res.json.crew).toHaveLength(CREW.length);
    expect(res.json.providers.find((p) => p.id === 'openai').hasKey).toBe(true);
    expect(res.json.providers.find((p) => p.id === 'claude').hasKey).toBe(false);
    expect(JSON.stringify(res.json)).not.toContain(SECRET);
  });

  it('PUT /api/crew applies a preset and refuses bad settings with 400', async () => {
    const root = tmp();
    const api = createApi({ root });
    expect((await api.handle('PUT', '/api/crew', { preset: 'best' })).json.settings.preset).toBe('best');
    expect(loadSettings(root).roles.builder.model).toBe('claude-opus-5-5');
    const bad = await api.handle('PUT', '/api/crew', { roles: { builder: { provider: 'claude', model: 'nope', effort: 'low' } } });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toMatch(/nope/);
  });

  it('GET /api/llm/status shows key presence only; unknown routes 404, wrong verbs 405', async () => {
    const api = createApi({ root: tmp(), env: { ANTHROPIC_API_KEY: SECRET } });
    const res = await api.handle('GET', '/api/llm/status');
    expect(res.json.keys).toEqual({ claude: true, openai: false });
    expect(res.json.spent.total).toBe(0);
    expect(JSON.stringify(res.json)).not.toContain(SECRET);
    expect((await api.handle('GET', '/api/nope')).status).toBe(404);
    expect((await api.handle('DELETE', '/api/crew')).status).toBe(405);
  });
});
