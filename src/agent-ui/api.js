// The page talks to the agent only through /api/* (served by agent/server in npm run dev). Nothing
// here imports agent/: the keys and the LLM layer stay on the server.
export class ApiUnavailable extends Error {}

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiUnavailable('The agent server is not reachable. Start it with npm run dev.');
  }
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) throw new ApiUnavailable('The agent API runs with npm run dev only (this is a static build).');
  const json = await res.json();
  if (!res.ok) throw Object.assign(new Error(json.error ?? `HTTP ${res.status}`), { status: res.status });
  return json;
}

export const money = (v, digits = 2) => `$${(Number(v) || 0).toFixed(v > 0 && v < 0.01 ? 4 : digits)}`;
