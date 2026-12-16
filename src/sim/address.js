/**
 * `?simlog=<url>` in the page address: the line scene plays that SimPy run instead of timing
 * itself (sim/README.md, "Playing a run in 3D"). `?simlog=off`: the line times itself.
 *
 * Without the address (batch 8, SimPlan.md 8d), a generated line plays SimPy by default: the
 * agent server's base-case run of the newest build of the line with an accepted model
 * (/agent-api/lines/<line>/sim/log), else the line's saved run (/sim/models/<line>/sample.log.json),
 * else it times itself.
 *
 *   http://localhost:5173/?scene=toy-car-line-sonnet&simlog=sample
 *   http://localhost:5173/?scene=toy-car-line-sonnet&simlog=/sim/out/toy-car-line-sonnet/base-seed3.log.json
 *
 * `sample` means the line's saved run, /sim/models/<scene>/sample.log.json. The address is read
 * when the app starts (main.js imports this file first), because main.js clears `?scene=` from
 * the address before the scene opens.
 */
const search = typeof window !== 'undefined' && window.location ? new URLSearchParams(window.location.search) : null;

export const SIMLOG_ADDRESS = search?.get('simlog') ?? null;
const SCENE = search?.get('scene') ?? null;

/** The log's URL from the address, or null. */
export function simLogUrl(address = SIMLOG_ADDRESS, scene = SCENE) {
  if (!address || address === 'off') return null;
  if (address === 'sample') return scene ? `/sim/models/${scene}/sample.log.json` : null;
  return address;
}

/**
 * Called by lineRuntime's show(): when the address names a log, fetches it, checks it and plays
 * it on the line. Problems go to the line's Timeline row and the console; the line then runs
 * self-timed. Returns the driver, or null.
 */
/** Where a line's SimPy run is looked for when the address names none, in order. */
export const defaultLogUrls = (slug) => [`/agent-api/lines/${encodeURIComponent(slug)}/sim/log`, `/sim/models/${encodeURIComponent(slug)}/sample.log.json`];

/**
 * The line's own SimPy run when the address names none: the first of defaultLogUrls that answers
 * with a twinlog of this line, or null. Quiet: no run is not a problem.
 */
export async function defaultSimLog(line, { fetchLog = (where) => fetch(where) } = {}) {
  if (!line.slug || SIMLOG_ADDRESS === 'off') return null;
  for (const url of defaultLogUrls(line.slug)) {
    try {
      const response = await fetchLog(url);
      // The dev server answers an unknown file with the app's page: only JSON counts.
      if (!response.ok || !(response.headers?.get?.('content-type') ?? 'application/json').includes('json')) continue;
      const log = await response.json();
      if (log?.format === 'twinlog' && log.line === line.slug) return { url, log };
    } catch { /* the next place */ }
  }
  return null;
}

export async function simLogFromAddress(line, { url = simLogUrl(), fetchLog = (where) => fetch(where) } = {}) {
  if (line.simDriver) return line.simDriver;
  if (!url) {
    const found = await defaultSimLog(line, { fetchLog });
    if (!found) return null;
    try {
      const [{ checkTwinlog }, { SimLineDriver }] = await Promise.all([import('./twinlog.js'), import('./SimLineDriver.js')]);
      if (checkTwinlog(found.log).length) return null;
      line.simDriver = new SimLineDriver(line, found.log).attach();
      return line.simDriver;
    } catch (error) {
      line.timeline = `Self-timed (the line's SimPy run doesn't fit: ${error.message})`;
      return null;
    }
  }
  try {
    const response = await fetchLog(url);
    if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
    const log = await response.json();
    const [{ checkTwinlog }, { SimLineDriver }] = await Promise.all([import('./twinlog.js'), import('./SimLineDriver.js')]);
    const problems = checkTwinlog(log);
    if (problems.length) throw new Error(`not a twinlog v1: ${problems.slice(0, 3).join('; ')}`);
    line.simDriver = new SimLineDriver(line, log).attach();
    return line.simDriver;
  } catch (error) {
    line.timeline = `Self-timed (SimPy log not played: ${error.message})`;
    console.error(`SimPy log ${url}:`, error);
    return null;
  }
}
