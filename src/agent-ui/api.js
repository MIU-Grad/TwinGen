// The page talks to the agent only through the agent server (npm run agent, agent/server/),
// which the Vite dev server forwards under /agent-api. Nothing here imports agent/.
export class ApiUnavailable extends Error {}

const BASE = '/agent-api';
const DOWN = 'The agent server is not running. Start it with npm run agent (it listens on port 5175).';

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiUnavailable(DOWN);
  }
  const type = res.headers.get('content-type') ?? '';
  // The dev server answers 502/504 (or its own page) when the agent server is down.
  if (!type.includes('application/json')) throw new ApiUnavailable(res.status >= 500 ? DOWN : 'The agent server runs with npm run dev and npm run agent only (this is a static build).');
  const json = await res.json();
  if (!res.ok) throw Object.assign(new Error(json.error ?? `HTTP ${res.status}`), { status: res.status });
  return json;
}

/** A screenshot or note from a run record, served by the agent server. */
export const fileUrl = (repoPath) => `${BASE}/file?path=${encodeURIComponent(repoPath)}`;

/**
 * Follows one build: every change to it (the whole build as the server now has it), the steps'
 * progress lines and the builder's events. Returns a function that stops following.
 */
export function follow(buildId, { onBuild = () => {}, onProgress = () => {}, onEvent = () => {}, onLine = () => {} }) {
  const source = new EventSource(`${BASE}/events?build=${encodeURIComponent(buildId)}`);
  source.onmessage = (message) => {
    let event;
    try { event = JSON.parse(message.data); } catch { return; }
    if (event.type === 'build') onBuild(event.build);
    else if (event.type === 'progress') onProgress(event);
    else if (event.type === 'event') onEvent(event);
    else if (event.type === 'line') onLine(event);
  };
  return () => source.close();
}

export const money = (v, digits = 2) => `$${(Number(v) || 0).toFixed(v > 0 && v < 0.01 ? 4 : digits)}`;
