// Claude adapter: one structured call through the Messages API with structured outputs
// (output_config.format = json_schema), effort in output_config, thinking left at the model's
// adaptive default. The stable part of the prompt (the system messages: rules, the catalog) is
// marked for prompt caching; usage counts cache reads and writes at their own prices.
//
// The SDK (@anthropic-ai/sdk) is loaded only for a live call; it is not a dependency until the owner
// adds it (npm install @anthropic-ai/sdk). Tests and mock mode pass a client or never get here.
//   createClaude({ apiKey, client? }).complete(request) → { text, usage, stop }
export function createClaude({ apiKey, client = null }) {
  let sdk = client;
  async function connect() {
    if (!sdk) {
      let Anthropic;
      try {
        ({ default: Anthropic } = await import(/* @vite-ignore */ '@anthropic-ai/sdk'));
      } catch {
        throw new Error('the Claude SDK is not installed: npm install @anthropic-ai/sdk');
      }
      sdk = new Anthropic({ apiKey });
    }
    return sdk;
  }

  async function complete({ model, effort, maxOutputTokens, schema, messages }) {
    const anthropic = await connect();
    const system = messages.filter((m) => m.role === 'system').map((m) => ({ type: 'text', text: m.content }));
    if (system.length) system[system.length - 1].cache_control = { type: 'ephemeral' };
    const response = await anthropic.messages.create({
      model,
      max_tokens: maxOutputTokens,
      system,
      messages: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content })),
      output_config: { effort, format: { type: 'json_schema', schema } },
    });
    const u = response.usage ?? {};
    const cached = u.cache_read_input_tokens ?? 0;
    const written = u.cache_creation_input_tokens ?? 0;
    // Claude reports uncached input apart from cache reads and writes; the ledger counts them all as input.
    const usage = { inputTokens: (u.input_tokens ?? 0) + cached + written, cachedInputTokens: cached, cacheWriteTokens: written, outputTokens: u.output_tokens ?? 0 };
    if (response.stop_reason === 'max_tokens') return { usage, stop: 'truncated' };
    if (response.stop_reason === 'refusal') return { usage, stop: `refused${response.stop_details?.category ? ` (${response.stop_details.category})` : ''}` };
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    return { usage, stop: null, text };
  }

  return { id: 'claude', complete };
}
