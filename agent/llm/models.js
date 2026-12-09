// What each provider offers the crew: model ids, prices (USD per 1M tokens) and the efforts a role may
// choose. Data only. Prices change: they live here, in one place, and the Meet the crew page shows them.
//
// Claude prices: Anthropic's published first-party rates (claude-api reference, cached 2026-11-03).
// OpenAI prices: the ones DT_station_gen ran with (its recordings were made on these two models).
// Mock: replays recorded answers (agent/fixtures/responses/) and never calls out; it costs nothing.

export const PROVIDERS = Object.freeze({
  claude: {
    id: 'claude',
    label: 'Claude API',
    keyEnv: 'ANTHROPIC_API_KEY',
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    models: [
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', tier: 'best', price: { input: 4, cachedInput: 0.2, cacheWrite: 5, output: 20 } },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', tier: 'balanced', price: { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 } },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', tier: 'fast', price: { input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5 } },
    ],
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    keyEnv: 'OPENAI_API_KEY',
    efforts: ['low', 'medium', 'high'],
    models: [
      { id: 'gpt-5.4-mini', label: 'GPT-5.4 mini', tier: 'balanced', price: { input: 0.75, cachedInput: 0.075, cacheWrite: 0.75, output: 4.5 } },
      { id: 'gpt-5.4-nano', label: 'GPT-5.4 nano', tier: 'fast', price: { input: 0.2, cachedInput: 0.02, cacheWrite: 0.2, output: 1.25 } },
    ],
  },
  mock: {
    id: 'mock',
    label: 'Mock',
    keyEnv: null,
    efforts: ['low'],
    models: [{ id: 'recorded', label: 'Recorded answers', tier: 'free', price: { input: 0, cachedInput: 0, cacheWrite: 0, output: 0 } }],
  },
});

/**
 * How mock mode finds a recording: DT_station_gen recorded every answer with OpenAI at effort low and
 * 4000 output tokens, on nano (default) or mini (strong). Mock computes the same cache key, so the
 * recordings replay unchanged.
 */
export const RECORDING = Object.freeze({ provider: 'openai', default: 'gpt-5.4-nano', strong: 'gpt-5.4-mini', effort: 'low', maxOutputTokens: 4000 });

export const providerOf = (id) => PROVIDERS[id] ?? null;

export function modelOf(providerId, modelId) {
  return providerOf(providerId)?.models.find((m) => m.id === modelId) ?? null;
}
