// The agent's HTTP API, as plain functions: handle(method, path, body) → { status, json }. The Vite
// plugin (./plugin.js) serves it under /api/* in npm run dev; tests call it directly. The API keys
// stay here, server-side: nothing it returns carries a key, only whether one is present.
//
//   GET  /api/crew          the crew, groups, flow, providers, presets and the saved settings
//   PUT  /api/crew          save settings (validated), or { preset } to apply one
//   GET  /api/llm/status    keys present, caps, spent and remaining, per role and station
//
// Later items add their routes through extraRoutes (Requirement gathering, the orchestrator).
import { CREW, FLOW, GROUPS, checkCrew } from '../crew/crew.js';
import { PRESETS, applyPreset, loadSettings, saveSettings } from '../crew/settings.js';
import { PROVIDERS } from '../llm/models.js';
import { createLlm } from '../llm/index.js';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Providers as the page needs them: no key names beyond the env variable to set. */
function providersView(keys) {
  return Object.values(PROVIDERS).map((p) => ({
    id: p.id,
    label: p.label,
    keyEnv: p.keyEnv,
    hasKey: p.id === 'mock' ? true : Boolean(keys[p.id]),
    efforts: p.efforts,
    models: p.models.map((m) => ({ id: m.id, label: m.label, tier: m.tier, price: m.price })),
  }));
}

export function createApi({ root, env = {}, extraRoutes = [] }) {
  checkCrew();
  let llm = null;
  const llmFor = () => {
    llm ??= createLlm({ env, root, settings: loadSettings(root) });
    return llm;
  };
  const keys = { claude: Boolean(env.ANTHROPIC_API_KEY), openai: Boolean(env.OPENAI_API_KEY) };

  const routes = [
    ['GET', '/api/crew', () => ({
      groups: GROUPS,
      crew: CREW,
      flow: FLOW,
      providers: providersView(keys),
      presets: Object.fromEntries(PRESETS.filter((p) => p !== 'custom').map((p) => [p, applyPreset(p).roles])),
      settings: loadSettings(root),
    })],
    ['PUT', '/api/crew', (body) => {
      if (!body || typeof body !== 'object') throw new ApiError(400, 'send the settings as JSON');
      const current = loadSettings(root);
      const next = body.preset && !body.roles ? applyPreset(body.preset, current) : { ...current, ...body };
      try {
        const saved = saveSettings(root, next);
        llm = null; // the next call routes with the new choices
        return { settings: saved };
      } catch (error) {
        throw new ApiError(400, error.issues ? error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : error.message);
      }
    }],
    ['GET', '/api/llm/status', () => llmFor().status()],
    ...extraRoutes.map(([method, path, fn]) => [method, path, (body, query) => fn(body, query, { root, env, llm: llmFor })]),
  ];

  async function handle(method, url, body) {
    const [path, search = ''] = url.split('?');
    const route = routes.find(([m, p]) => m === method && p === path);
    if (!route) return { status: routes.some(([, p]) => p === path) ? 405 : 404, json: { error: `no ${method} ${path}` } };
    try {
      return { status: 200, json: await route[2](body, Object.fromEntries(new URLSearchParams(search))) };
    } catch (error) {
      const status = error instanceof ApiError ? error.status : error.status ?? 500;
      const message = String(error.message ?? error);
      return { status, json: { error: Object.values({ a: env.ANTHROPIC_API_KEY, o: env.OPENAI_API_KEY }).filter(Boolean).reduce((t, k) => t.split(k).join('***'), message) } };
    }
  }

  return { handle };
}
