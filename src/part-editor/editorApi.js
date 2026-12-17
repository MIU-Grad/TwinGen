import { ApiUnavailable, api } from '../agent-ui/api.js';

/*
 * The part editor's side of the agent server (npm run agent, agent/server/): what it knows of a
 * line, and the user's actions on it. Every answer but save's is the line as it now stands:
 *   { folder, edits, stations, job, crew }   (agent/editor/editor.mjs, view())
 */
const at = (line, action = '') => `/lines/${encodeURIComponent(line)}${action && `/${action}`}`;

/** The line from the server, or { offline: why } when there is none to ask. */
export async function openLine(line) {
  try {
    return await api(at(line));
  } catch (error) {
    if (error instanceof ApiUnavailable) return { offline: 'The editor agent is not running. Start it with npm run agent, then choose Edit line again.' };
    if (error.status === 404) return { offline: 'The agent server is an older one. Stop it and start npm run agent again, then choose Edit line again.' };
    throw error;
  }
}

export const lineState = (line) => api(at(line));
export const act = (line, action, body = {}) => api(at(line, action), { method: 'POST', body });

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Resolves once the dev server lists a line that was just saved (it looks for new files itself). */
export async function listed(line, { tries = 40 } = {}) {
  for (let i = 0; i < tries; i += 1) {
    const registry = await fetch('/src/station/registry.js', { cache: 'no-store' }).then((answer) => answer.text()).catch(() => '');
    if (registry.includes(`/${line}/line/manifest.js`)) return true;
    await pause(500);
  }
  return false;
}
