// The LLM layer: every model call of every crew member goes through here. Provider-neutral
// (Claude API, OpenAI or Mock per role: provisional, design notes 21.4 and open question 11).
//
//   const llm = createLlm({ env: process.env, root, settings });
//   const { output, cost, source } = await llm.call({ agent: 'builder', station: 'fill',
//     schemaName: 'stationLayout', schema, messages: [{ role: 'system', content: stable }, { role: 'user', content: variable }] });
//
// - Who answers: the crew settings (agent/config/crew.json, the Meet the crew page) give each role a
//   provider, a model and an effort. `agent` names the role (DT_station_gen's names are mapped).
//   .env holds the API keys only, never a choice.
// - Structured outputs only: the answer is JSON that fits `schema`, parsed here. Agents never get
//   free text back and never send or receive code.
// - Response cache: key = sha256(model, effort, max tokens, schema name, schema, messages), plus the
//   provider for Claude. OpenAI and Mock keys are exactly DT_station_gen's, so its 242 recordings
//   (agent/fixtures/responses/, committed) replay at $0. Live answers go to .agent-cache/ (git-ignored).
// - Mock: no network at all. A call nobody recorded is an error that names its key.
// - Budget guard: before a live call its worst case (prompt tokens at the input price plus the output
//   limit at the output price) must fit under the session cap, the total cap and this station's cap,
//   or it is refused. After it, the real cost goes to the ledger .agent-cache/usage.json.
// - Keys: read from env, handed to the client, never written anywhere or shown (status says only
//   whether each is there).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PROVIDERS, RECORDING, modelOf } from './models.js';
import { createOpenAi } from './providers/openai.js';
import { createClaude } from './providers/claude.js';

export class LlmError extends Error {
  constructor(message, { code = 'llm', key = null } = {}) {
    super(message);
    this.code = code; // 'budget' | 'mock' | 'config' | 'model' | 'llm'
    this.key = key;
  }
}

/** DT_station_gen's agent names → crew role ids. */
export const ROLE_OF = Object.freeze({ spec: 'specWriter', builder: 'builder', editor: 'partEditor', reviewer: 'visualReviewer' });

export const DEFAULT_CAPS = Object.freeze({ session: 0.5, total: 4.5, station: 0.25 });
export const MAX_OUTPUT_TOKENS = 4000;

/** A conservative token count for text (about 3 characters per token; real counts are lower). */
export const estimateTokens = (text) => Math.ceil(String(text).length / 3);

/** Cost in USD of a call's usage at a model's prices (per 1M tokens). */
export function costOf(usage, price) {
  const cached = usage.cachedInputTokens ?? 0;
  const written = usage.cacheWriteTokens ?? 0;
  const fresh = Math.max(0, (usage.inputTokens ?? 0) - cached - written);
  return (fresh * price.input + cached * price.cachedInput + written * (price.cacheWrite ?? price.input) + (usage.outputTokens ?? 0) * price.output) / 1e6;
}

/** The cache key of a call: everything that decides its answer (DT_station_gen's formula; Claude adds its name). */
export function cacheKey({ provider = 'openai', model, effort, maxOutputTokens, schemaName, schema, messages }) {
  const base = { model, effort, maxOutputTokens, schemaName, schema, messages };
  return createHash('sha256').update(JSON.stringify(provider === 'claude' ? { provider, ...base } : base)).digest('hex');
}

const round6 = (v) => Math.round(v * 1e6) / 1e6;

/**
 * @param {object} o
 * @param {object} o.env        process.env (API keys only)
 * @param {string} o.root       the project root (.agent-cache/ and agent/fixtures/ under it)
 * @param {object} o.settings   { caps, roles: { roleId: { provider, model, effort } } } (agent/crew/settings.js)
 * @param {string} [o.session]  this session's id
 * @param {object} [o.clients]  { openai, claude } stand-in clients (tests)
 * @param {Function} [o.now]
 */
export function createLlm({ env = {}, root, settings, session = null, clients = {}, now = () => new Date().toISOString() }) {
  const caps = { ...DEFAULT_CAPS, ...(settings?.caps ?? {}) };
  const sessionId = session ?? now();
  const cacheDir = join(root, '.agent-cache', 'responses');
  const fixtureDir = join(root, 'agent', 'fixtures', 'responses');
  const ledgerPath = join(root, '.agent-cache', 'usage.json');
  const counts = { live: 0, cached: 0, mock: 0, refused: 0 };
  const keys = { openai: env.OPENAI_API_KEY || '', claude: env.ANTHROPIC_API_KEY || '' };
  // OpenAI's credit balance can't be read with an API key, so .env gives it: the balance on the
  // billing page (OPENAI_CREDIT_BALANCE) and when it was read (OPENAI_CREDIT_AS_OF, ISO date/time).
  const creditBalance = Number(env.OPENAI_CREDIT_BALANCE);
  const credit = env.OPENAI_CREDIT_BALANCE && Number.isFinite(creditBalance)
    ? { balance: creditBalance, asOf: env.OPENAI_CREDIT_AS_OF && !Number.isNaN(Date.parse(env.OPENAI_CREDIT_AS_OF)) ? new Date(env.OPENAI_CREDIT_AS_OF).toISOString() : null }
    : null;
  const adapters = {};
  const hide = (text) => Object.values(keys).filter(Boolean).reduce((t, k) => t.split(k).join('***'), String(text));

  const readLedger = () => (existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, 'utf8')) : { total: 0, sessions: {}, stations: {}, calls: [] });
  const writeJson = (path, data) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(`${path}.tmp`, `${JSON.stringify(data, null, 2)}\n`);
    renameSync(`${path}.tmp`, path);
  };
  const readCached = (key) => {
    for (const dir of [fixtureDir, cacheDir]) {
      const path = join(dir, `${key}.json`);
      if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8'));
    }
    return null;
  };
  const adapter = (provider) => {
    if (!adapters[provider]) {
      if (!keys[provider] && !clients[provider]) throw new LlmError(`${PROVIDERS[provider].label} needs ${PROVIDERS[provider].keyEnv} in .env`, { code: 'config' });
      adapters[provider] = provider === 'claude'
        ? createClaude({ apiKey: keys.claude, client: clients.claude })
        : createOpenAi({ apiKey: keys.openai, client: clients.openai });
    }
    return adapters[provider];
  };

  /** Which provider, model and effort answer for a role (mock: the recording's). */
  function routeOf(agent, kind) {
    const role = ROLE_OF[agent] ?? agent;
    const chosen = settings?.roles?.[role];
    if (!chosen) throw new LlmError(`no crew settings for "${role}"`, { code: 'config' });
    if (chosen.provider === 'mock') {
      return { role, provider: 'mock', keyProvider: RECORDING.provider, model: kind === 'strong' ? RECORDING.strong : RECORDING.default, effort: RECORDING.effort, price: modelOf('mock', 'recorded').price };
    }
    const model = modelOf(chosen.provider, chosen.model);
    if (!model) throw new LlmError(`${chosen.provider} has no model "${chosen.model}"`, { code: 'config' });
    return { role, provider: chosen.provider, keyProvider: chosen.provider, model: model.id, effort: chosen.effort, price: model.price };
  }

  async function call(req) {
    // An answer cut off at the output limit is asked once more with twice the limit.
    try {
      return await callWith(req, MAX_OUTPUT_TOKENS);
    } catch (error) {
      if (error.code !== 'truncated') throw error;
      return callWith(req, MAX_OUTPUT_TOKENS * 2);
    }
  }

  async function callWith({ agent, station = null, schemaName, schema, messages, model: kind = 'default' }, maxOutputTokens) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(schemaName ?? '')) throw new LlmError(`schemaName "${schemaName}" must be 1-64 of a-z, A-Z, 0-9, _ or -`, { code: 'config' });
    const route = routeOf(agent, kind);
    const request = { provider: route.keyProvider, model: route.model, effort: route.effort, maxOutputTokens, schemaName, schema, messages };
    const key = cacheKey(request);
    // A cut-off answer is never cached, so a recorded one for twice the limit stands in for it.
    const longer = maxOutputTokens === MAX_OUTPUT_TOKENS ? cacheKey({ ...request, maxOutputTokens: maxOutputTokens * 2 }) : null;
    const hit = readCached(key) ?? (longer && readCached(longer));
    if (hit) {
      counts[route.provider === 'mock' ? 'mock' : 'cached'] += 1;
      return { output: hit.output, cost: 0, source: route.provider === 'mock' ? 'mock' : 'cache', key, role: route.role };
    }
    if (route.provider === 'mock') {
      counts.refused += 1;
      throw new LlmError(`mock: no recorded answer for this ${route.role} call (${schemaName}, key ${key.slice(0, 12)})`, { code: 'mock', key });
    }

    // Budget guard: the worst case must fit under every cap that applies.
    const prompt = messages.map((m) => m.content).join('\n') + JSON.stringify(schema);
    const worst = (estimateTokens(prompt) * route.price.input + maxOutputTokens * route.price.output) / 1e6;
    const ledger = readLedger();
    const spent = { session: ledger.sessions[sessionId] ?? 0, total: ledger.total, station: station ? ledger.stations?.[station] ?? 0 : 0 };
    for (const cap of station ? ['session', 'total', 'station'] : ['session', 'total']) {
      if (spent[cap] + worst > caps[cap] + 1e-12) {
        counts.refused += 1;
        throw new LlmError(`budget: this call could cost up to $${worst.toFixed(4)}, and $${spent[cap].toFixed(4)} of the $${caps[cap].toFixed(2)} ${cap} cap is spent`, { code: 'budget', key });
      }
    }

    let answer;
    try {
      answer = await adapter(route.provider).complete({ model: route.model, effort: route.effort, maxOutputTokens, schemaName, schema, messages });
    } catch (error) {
      if (error instanceof LlmError) throw error;
      throw new LlmError(`the model call failed: ${hide(error.message)}`, { code: 'model', key });
    }
    const cost = costOf(answer.usage, route.price);
    // Paid for, whatever comes next: into the ledger first.
    const after = readLedger();
    after.stations ??= {};
    after.total = round6(after.total + cost);
    after.sessions[sessionId] = round6((after.sessions[sessionId] ?? 0) + cost);
    if (station) after.stations[station] = round6((after.stations[station] ?? 0) + cost);
    after.calls.push({ time: now(), session: sessionId, agent: route.role, station, provider: route.provider, model: route.model, schemaName, ...answer.usage, cost: round6(cost), key });
    writeJson(ledgerPath, after);
    counts.live += 1;

    if (answer.stop) {
      throw new LlmError(`the model stopped early (${answer.stop})`, { code: answer.stop === 'truncated' && maxOutputTokens === MAX_OUTPUT_TOKENS ? 'truncated' : 'model', key });
    }
    let output;
    try {
      output = JSON.parse(answer.text);
    } catch (error) {
      throw new LlmError(`the model's answer is not JSON: ${error.message}`, { code: 'model', key });
    }
    writeJson(join(cacheDir, `${key}.json`), { key, provider: route.provider, model: route.model, agent: route.role, schemaName, recordedAt: now(), usage: answer.usage, output });
    return { output, cost, source: 'live', key, role: route.role, usage: answer.usage };
  }

  /** What the UI shows: keys present (never the keys), caps, spent, remaining, per role and station, calls. */
  /** OpenAI credit left: the balance from .env less what OpenAI calls have cost since it was read. */
  function creditView(ledger) {
    if (!credit) return null;
    const since = credit.asOf ? Date.parse(credit.asOf) : -Infinity;
    const spent = round6(ledger.calls.filter((c) => c.provider === 'openai' && Date.parse(c.time) >= since).reduce((t, c) => t + c.cost, 0));
    return { provider: 'openai', balance: credit.balance, asOf: credit.asOf, spent, left: round6(Math.max(0, credit.balance - spent)) };
  }

  function status() {
    const ledger = readLedger();
    const byRole = {};
    for (const c of ledger.calls) byRole[c.agent] = round6((byRole[c.agent] ?? 0) + c.cost);
    const session = ledger.sessions[sessionId] ?? 0;
    return {
      keys: { claude: Boolean(keys.claude), openai: Boolean(keys.openai) },
      caps,
      spent: { session: round6(session), total: round6(ledger.total) },
      remaining: { session: round6(Math.max(0, caps.session - session)), total: round6(Math.max(0, caps.total - ledger.total)) },
      credit: creditView(ledger),
      byRole,
      byStation: ledger.stations ?? {},
      calls: { ...counts },
      session: sessionId,
    };
  }

  /** Copies a cached live answer into the committed fixtures, so Mock can replay it. */
  function record(key) {
    const path = join(cacheDir, `${key}.json`);
    if (!existsSync(path)) throw new LlmError(`no cached answer with key ${key.slice(0, 12)} to record`, { code: 'mock', key });
    writeJson(join(fixtureDir, `${key}.json`), JSON.parse(readFileSync(path, 'utf8')));
  }

  return { call, status, record, caps };
}
