// The provider-neutral LLM layer (agent/llm/): routing per crew role, cache, mock, budget caps,
// ledger, key hiding, and the Claude and OpenAI request shapes. No network: fake clients only.
import { beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cacheKey, costOf, createLlm, estimateTokens, LlmError } from '../../agent/llm/index.js';
import { applyPreset, defaultSettings } from '../../agent/crew/settings.js';

const schema = { type: 'object', properties: { stations: { type: 'integer' } }, required: ['stations'], additionalProperties: false };
const messages = [{ role: 'system', content: 'rules + catalog' }, { role: 'user', content: 'how many stations?' }];
const ask = (llm, extra = {}) => llm.call({ agent: 'builder', schemaName: 'count', schema, messages, ...extra });
const KEY = 'sk-ant-test-0123456789abcdef';

const live = (role = 'builder', model = 'claude-sonnet-5-5', caps = {}) => {
  const s = defaultSettings();
  s.roles[role] = { provider: 'claude', model, effort: 'medium' };
  s.caps = { ...s.caps, ...caps };
  return s;
};

function fakeClaude({ answer = { stations: 6 }, usage = { input_tokens: 600, cache_read_input_tokens: 300, cache_creation_input_tokens: 100, output_tokens: 200 }, stop = 'end_turn', fail = null } = {}) {
  const requests = [];
  return {
    requests,
    messages: {
      create: async (req) => {
        requests.push(req);
        if (fail) throw new Error(fail);
        return { stop_reason: stop, content: [{ type: 'text', text: JSON.stringify(answer) }], usage };
      },
    },
  };
}

let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'llm-')); });

describe('prices and keys', () => {
  it('cost: fresh input, cache reads, cache writes and output at their own prices', () => {
    const price = { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 };
    expect(costOf({ inputTokens: 1000, cachedInputTokens: 300, cacheWriteTokens: 100, outputTokens: 200 }, price)).toBeCloseTo((600 * 2 + 300 * 0.1 + 100 * 2.5 + 200 * 10) / 1e6, 12);
    expect(estimateTokens('x'.repeat(300))).toBe(100);
  });

  it('OpenAI and mock keys are DT_station_gen\'s formula; Claude\'s carry the provider', () => {
    const req = { model: 'm', effort: 'low', maxOutputTokens: 4000, schemaName: 's', schema, messages };
    expect(cacheKey(req)).toBe(cacheKey({ ...req, provider: 'openai' }));
    expect(cacheKey({ ...req, provider: 'claude' })).not.toBe(cacheKey(req));
  });
});

describe('mock (the default for every role)', () => {
  it('never calls out: an unrecorded call is an error naming the role and key', async () => {
    const claude = fakeClaude();
    const llm = createLlm({ root, settings: defaultSettings(), clients: { claude } });
    const e = await ask(llm).catch((x) => x);
    expect(e).toBeInstanceOf(LlmError);
    expect(e.code).toBe('mock');
    expect(e.message).toMatch(/no recorded answer for this builder call \(count, key [0-9a-f]{12}\)/);
    expect(claude.requests).toHaveLength(0);
  });

  it('DT_station_gen\'s agent names reach their crew roles', async () => {
    const llm = createLlm({ root, settings: live('partEditor'), clients: { claude: fakeClaude() } });
    const r = await llm.call({ agent: 'editor', schemaName: 'count', schema, messages });
    expect(r.role).toBe('partEditor');
  });
});

describe('Claude', () => {
  it('a live call: structured output, effort, cached system prompt; then cached at $0, in the ledger', async () => {
    const claude = fakeClaude();
    const llm = createLlm({ root, settings: live(), clients: { claude }, session: 's1' });
    const r = await ask(llm, { station: 'fill' });
    expect(r).toMatchObject({ output: { stations: 6 }, source: 'live', role: 'builder' });
    const [req] = claude.requests;
    expect(req).toMatchObject({ model: 'claude-sonnet-5-5', max_tokens: 4000, output_config: { effort: 'medium', format: { type: 'json_schema', schema } } });
    expect(req.system).toEqual([{ type: 'text', text: 'rules + catalog', cache_control: { type: 'ephemeral' } }]);
    expect(req.messages).toEqual([{ role: 'user', content: 'how many stations?' }]);
    expect(req.temperature).toBeUndefined();
    const again = await ask(llm, { station: 'fill' });
    expect(again).toMatchObject({ source: 'cache', cost: 0 });
    const ledger = JSON.parse(readFileSync(join(root, '.agent-cache/usage.json'), 'utf8'));
    expect(ledger.calls).toHaveLength(1);
    expect(ledger.stations.fill).toBeCloseTo(r.cost, 6);
    expect(llm.status()).toMatchObject({ keys: { claude: false, openai: false }, calls: { live: 1, cached: 1 } });
  });

  it('a refusal or a cut-off answer is an error, paid for and in the ledger, never cached', async () => {
    const llm = createLlm({ root, settings: live(), clients: { claude: fakeClaude({ stop: 'refusal' }) } });
    const e = await ask(llm).catch((x) => x);
    expect(e.message).toMatch(/stopped early \(refused\)/);
    expect(existsSync(join(root, '.agent-cache/responses'))).toBe(false);
    expect(llm.status().calls.live).toBe(1);
  });

  it('a failure never shows the key', async () => {
    const llm = createLlm({ root, env: { ANTHROPIC_API_KEY: KEY }, settings: live(), clients: { claude: fakeClaude({ fail: `401 bad key ${KEY}` }) } });
    const e = await ask(llm).catch((x) => x);
    expect(e.code).toBe('model');
    expect(e.message).not.toContain(KEY);
    expect(e.message).toContain('***');
    expect(JSON.stringify(llm.status())).not.toContain(KEY);
  });

  it('no key and no client: a config error naming the env variable', async () => {
    const e = await ask(createLlm({ root, settings: live() })).catch((x) => x);
    expect(e).toMatchObject({ code: 'config' });
    expect(e.message).toMatch(/ANTHROPIC_API_KEY/);
  });
});

describe('budget guard', () => {
  it('refuses a call whose worst case would pass the session, total or station cap', async () => {
    const claude = fakeClaude();
    for (const caps of [{ session: 0.0001 }, { total: 0.0001 }, { station: 0.0001 }]) {
      const llm = createLlm({ root: mkdtempSync(join(tmpdir(), 'llm-cap-')), settings: live('builder', 'claude-opus-5-5', caps), clients: { claude } });
      const e = await ask(llm, { station: 'fill' }).catch((x) => x);
      expect(e.code, JSON.stringify(caps)).toBe('budget');
      expect(e.message).toMatch(new RegExp(`${Object.keys(caps)[0]} cap`));
    }
    expect(claude.requests).toHaveLength(0);
  });
});

describe('presets', () => {
  it('best quality is Opus 5.5 at each role\'s effort; balanced uses Sonnet to build and Haiku to talk', () => {
    const best = applyPreset('best');
    expect(best.roles.builder).toEqual({ provider: 'claude', model: 'claude-opus-5-5', effort: 'high' });
    const balanced = applyPreset('balanced');
    expect(balanced.roles.clarifier.model).toBe('claude-haiku-5-5');
    expect(balanced.roles.builder.model).toBe('claude-sonnet-5-5');
  });
});

describe('OpenAI credit left', () => {
  const ledger = (calls) => {
    mkdirSync(join(root, '.agent-cache'), { recursive: true });
    writeFileSync(join(root, '.agent-cache', 'usage.json'), JSON.stringify({ total: 0, sessions: {}, stations: {}, calls }));
  };

  it('is null without OPENAI_CREDIT_BALANCE', () => {
    expect(createLlm({ env: {}, root, settings: defaultSettings() }).status().credit).toBeNull();
  });

  it('subtracts OpenAI calls made since the balance was read, not Claude calls or older ones', () => {
    ledger([
      { time: '2026-12-01T10:00:00.000Z', provider: 'openai', cost: 1 },
      { time: '2026-12-09T20:00:00.000Z', provider: 'openai', cost: 0.25 },
      { time: '2026-12-09T20:30:00.000Z', provider: 'claude', cost: 2 },
    ]);
    const env = { OPENAI_CREDIT_BALANCE: '4.50', OPENAI_CREDIT_AS_OF: '2026-12-09T12:00:00Z' };
    expect(createLlm({ env, root, settings: defaultSettings() }).status().credit).toEqual({ provider: 'openai', balance: 4.5, asOf: '2026-12-09T12:00:00.000Z', spent: 0.25, left: 4.25 });
  });

  it('without a date, every OpenAI call in the ledger counts; never below zero', () => {
    ledger([{ time: '2026-12-01T10:00:00.000Z', provider: 'openai', cost: 1 }]);
    expect(createLlm({ env: { OPENAI_CREDIT_BALANCE: '0.5' }, root, settings: defaultSettings() }).status().credit).toMatchObject({ spent: 1, left: 0, asOf: null });
  });
});
