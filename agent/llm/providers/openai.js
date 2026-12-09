// OpenAI adapter: one structured call through the Responses API (strict JSON schema), as
// DT_station_gen made it, so live answers and its recordings line up.
//   createOpenAi({ apiKey, client? }).complete(request) → { output, usage, stop }
export function createOpenAi({ apiKey, client = null }) {
  let sdk = client;
  async function connect() {
    if (!sdk) {
      const { default: OpenAI } = await import('openai');
      sdk = new OpenAI({ apiKey });
    }
    return sdk;
  }

  async function complete({ model, effort, maxOutputTokens, schemaName, schema, messages }) {
    const openai = await connect();
    const response = await openai.responses.create({
      model,
      input: messages,
      text: { format: { type: 'json_schema', name: schemaName, schema, strict: true } },
      reasoning: { effort },
      max_output_tokens: maxOutputTokens,
      store: false,
    });
    const u = response.usage ?? {};
    const usage = { inputTokens: u.input_tokens ?? 0, cachedInputTokens: u.input_tokens_details?.cached_tokens ?? 0, cacheWriteTokens: 0, outputTokens: u.output_tokens ?? 0 };
    if (response.status && response.status !== 'completed') {
      const reason = response.incomplete_details?.reason;
      return { usage, stop: reason === 'max_output_tokens' ? 'truncated' : `stopped (${response.status}${reason ? `: ${reason}` : ''})` };
    }
    return { usage, stop: null, text: response.output_text };
  }

  return { id: 'openai', complete };
}
