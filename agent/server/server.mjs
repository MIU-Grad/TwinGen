#!/usr/bin/env node
/*
 * The agent server: the local process the Station Builder page (agent.html) talks to (section 13: "the app only shows and
 * edits [the agent's config] through the local agent process"). It listens on this machine only
 * and holds no key: Claude runs in the sandbox, signed in with the subscription token (D28).
 *
 *   npm run agent            (port 5175; the Vite dev server forwards /agent-api to it)
 *
 * GET  /agent-api/health                      docker, image (and whether it is being built), token, free memory, a running build
 * GET  /agent-api/crew      PUT (crew)         the roles, presets, saved runs, prices, spend
 * GET  /agent-api/stations                    the generated stations in src/station/generated/
 * GET  /agent-api/builds    POST { title }     the app's station builds
 * GET  /agent-api/builds/:id  DELETE
 * POST /agent-api/builds/:id/<action>          clarifier/send { text } · clarifier/restart ·
 *      spec/write · spec/change { request } · spec/accept · spec/reject · spec/revert { revision } ·
 *      every action but the two stops goes through the orchestrator's LangGraph graph (graph.mjs),
 *      which refuses one the build's gate doesn't allow (409)
 * GET  /agent-api/builds/:id/graph            where the build's graph waits: its gate, what that gate allows, the last step
 * GET  /agent-api/graph                       the orchestrator's graph as a Mermaid flowchart (text)
 * GET  /agent-api/lines/:line                 a generated line for the part editor (agent/editor/): its specs, kept edits and running edit
 * POST /agent-api/lines/:line/<action>        edit { station, path, request, … } · stop · keep { n } · discard { n } · undo · save
 *      spec/approve · build/start · build/stop · build/retry { step, review } · build/sim-again ·
 *      review/start · review/stop · sim/settings { operations, economics } · sim/experiment ·
 *      sim/what-if { station, field, value } · sim/analyst/message { text } · sim/analyst/run ·
 *      sim/analyst/restart · sim/save { name, scenario | set } · sim/forget { id }
 * GET  /agent-api/builds/:id/sim/log?scenario=<id>&seed=<n>   a run the 3D line can play (?simlog=)
 * GET  /agent-api/builds/:id/sim/shift?scenario=<id>&seed=<n> a whole shift and its KPIs minute by
 *      minute, for watching it in the Simulation step (gzip when the page accepts it)
 * GET  /agent-api/lines/:line/sim/log         the base case's run of the newest build of this line
 *      with an accepted model: the twin's line scene plays it by default (404 when there is none)
 * GET  /agent-api/events?build=<id>           server-sent events (build changes, progress)
 * GET  /agent-api/file?path=<repo path>       a screenshot or note from a run record
 */
import { createReadStream, existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { EFFORTS, MODEL_ROLES, PRESETS, ROLES, RUNS_ON, applyPreset, loadCrew, presetOf, saveCrew, validateCrew, CREW_FILE } from './crew.mjs';
import { EditError, PartEditing } from '../editor/editor.mjs';
import { mockSets } from './mock.mjs';
import { GateError, Orchestrator } from './graph.mjs';
import { BusyError, Pipeline, summary, view } from './pipeline.mjs';
import { REPO, SandboxPool, imageBuilding, sandboxStatus, warmImage } from './sandbox.mjs';
import { spentByRole } from './spent.mjs';
import { BUILDS_DIR, Hub, Store, newBuild } from './store.mjs';

const PORT = Number(process.env.TWINGEN_AGENT_PORT ?? 5175);
// This machine only. Under docker compose, TWINGEN_AGENT_HOST=172.17.0.1 (the Docker bridge) lets
// the app's container reach it without opening it to the network (agent/server/README.md).
const HOST = process.env.TWINGEN_AGENT_HOST ?? '127.0.0.1';
const PRICES = JSON.parse(readFileSync(path.join(REPO, 'agent/config/prices.json'), 'utf8'));

const store = new Store({ dir: BUILDS_DIR });
const hub = new Hub();
const pool = new SandboxPool({ buildsDir: BUILDS_DIR });
let crew = loadCrew(CREW_FILE, { mockSets: mockSets() });
const pipeline = new Pipeline({ store, hub, pool, crew: () => crew });
const partEditing = new PartEditing({ crew: () => crew });

// ---- Helpers ---------------------------------------------------------------------------------

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

/** A large answer (a whole shift's log), gzipped when the page accepts it. */
function sendBig(request, response, body) {
  const text = JSON.stringify(body);
  if (!/\bgzip\b/.test(request.headers['accept-encoding'] ?? '')) return send(response, 200, body);
  response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
  return response.end(gzipSync(text, { level: 6 }));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) reject(new HttpError(413, 'The request is too large.'));
    });
    request.on('end', () => {
      if (!body) return resolve({});
      try {
        return resolve(JSON.parse(body));
      } catch {
        return reject(new HttpError(400, 'The request is not JSON.'));
      }
    });
  });
}

function freeMemoryGb() {
  try {
    const kb = Number(readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s+(\d+)/)[1]);
    return Math.round((kb / 1048576) * 10) / 10;
  } catch {
    // No /proc (macOS, Windows): the sandbox runs in Docker Desktop's virtual machine, so its size counts.
    return statusCache.value?.dockerMemoryGb ?? null;
  }
}

let statusCache = { at: 0, value: null };
function health() {
  if (Date.now() - statusCache.at > 20_000) statusCache = { at: Date.now(), value: sandboxStatus() };
  const running = store.list().find((build) => build.build?.status === 'running' || build.review?.status === 'running');
  return { ok: true, ...statusCache.value, imageBuilding: imageBuilding(), freeMemoryGb: freeMemoryGb(), needMemoryGb: 7, running: running ? { id: running.id, title: running.title } : null };
}

function crewPayload() {
  return {
    roles: ROLES,
    runsOn: RUNS_ON,
    efforts: EFFORTS,
    presets: PRESETS,
    preset: presetOf(crew),
    crew,
    mockSets: mockSets(),
    prices: PRICES,
    spent: spentByRole(store.list()),
    savedTo: path.relative(REPO, CREW_FILE),
  };
}

/** The generated stations on disk, newest first, for the builds page. */
function stations() {
  const root = path.join(REPO, 'src/station/generated');
  if (!existsSync(root)) return [];
  return readdirSync(root).filter((name) => existsSync(path.join(root, name, 'manifest.js'))).map((name) => {
    let spec = null;
    try { spec = JSON.parse(readFileSync(path.join(root, name, 'spec.json'), 'utf8')); } catch { /* no spec */ }
    const files = readdirSync(path.join(root, name)).filter((file) => file.endsWith('.js'));
    const lines = files.reduce((sum, file) => sum + readFileSync(path.join(root, name, file), 'utf8').split('\n').length, 0);
    return {
      id: name,
      name: spec?.meta?.name ?? name,
      code: spec?.meta?.code ?? null,
      summary: spec?.meta?.summary ?? null,
      files: files.length,
      lines,
      notes: existsSync(path.join(root, name, 'NOTES.md')),
      changedAt: statSync(path.join(root, name, 'manifest.js')).mtime.toISOString(),
      build: store.list().find((build) => build.build?.station === name)?.id ?? null,
    };
  }).sort((a, b) => b.changedAt.localeCompare(a.changedAt));
}

// Only pictures and notes from the run records and the generated stations, never anything else.
const FILE_ROOTS = ['agent/mock/', 'agent/pilot/runs/', 'agent/review/runs/', 'src/station/generated/'];
const FILE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };

function serveFile(response, wanted) {
  const type = FILE_TYPES[path.extname(String(wanted)).toLowerCase()];
  if (!type) throw new HttpError(404, 'Not found.');
  const full = path.resolve(REPO, String(wanted));
  if (!existsSync(full)) throw new HttpError(404, 'Not found.');
  const real = path.relative(REPO, realpathSync(full)).split(path.sep).join('/');
  if (real.startsWith('..') || !FILE_ROOTS.some((root) => real.startsWith(root))) throw new HttpError(404, 'Not found.');
  response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'private, max-age=3600' });
  createReadStream(full).pipe(response);
}

// ---- Routes ----------------------------------------------------------------------------------

const ACTIONS = {
  'clarifier/send': (build, body) => pipeline.clarifierSend(build, body.text),
  'clarifier/restart': (build) => pipeline.clarifierRestart(build),
  'spec/write': (build) => pipeline.specWrite(build),
  'spec/change': (build, body) => pipeline.specChange(build, body.request),
  'spec/accept': (build) => pipeline.specDecide(build, true),
  'spec/reject': (build) => pipeline.specDecide(build, false),
  'spec/revert': (build, body) => pipeline.specRevert(build, body.revision),
  'spec/approve': (build) => pipeline.specApprove(build),
  'build/start': (build) => pipeline.buildStart(build),
  'build/stop': (build) => pipeline.stop(build, 'build'),
  'build/retry': (build, body) => pipeline.stepRetry(build, body.step, { review: body.review === true }),
  'build/sim-again': (build) => pipeline.simAgain(build),
  'review/start': (build) => pipeline.reviewStart(build),
  'review/stop': (build) => pipeline.stop(build, 'review'),
  'sim/settings': (build, body) => pipeline.simSettingsSave(build, body),
  'sim/experiment': (build) => pipeline.simExperiment(build),
  'sim/what-if': (build, body) => pipeline.simWhatIf(build, body),
  'sim/analyst/message': (build, body) => pipeline.simAnalystMessage(build, body),
  'sim/analyst/run': (build) => pipeline.simAnalystRun(build),
  'sim/analyst/restart': (build) => pipeline.simAnalystRestart(build),
  'sim/save': (build, body) => pipeline.simSave(build, body),
  'sim/forget': (build, body) => pipeline.simForget(build, body),
};

// The orchestrator (D22): a LangGraph graph decides which of these runs when, one build per thread.
const orchestrator = new Orchestrator({ store, actions: ACTIONS, dir: BUILDS_DIR });

const LINE_ACTIONS = {
  edit: (line, body) => partEditing.edit(line, body),
  stop: (line) => partEditing.stop(line),
  keep: (line, body) => partEditing.keep(line, body.n),
  discard: (line, body) => partEditing.discard(line, body.n),
  undo: (line) => partEditing.undo(line),
  save: (line) => partEditing.save(line),
};

async function lineRoute(method, [line, name, ...rest], request, response) {
  const action = LINE_ACTIONS[name];
  if (!line || rest.length || (name && !action) || method !== (name ? 'POST' : 'GET')) throw new HttpError(404, 'Not found.');
  const body = action ? await readBody(request) : null;
  try {
    return send(response, 200, action ? action(line, body) : partEditing.view(line));
  } catch (error) {
    throw new HttpError(error instanceof EditError ? 409 : 400, error.message);
  }
}

async function route(request, response) {
  const url = new URL(request.url, `http://${HOST}`);
  const parts = url.pathname.replace(/^\/agent-api\/?/, '').split('/').filter(Boolean);
  const method = request.method;

  if (parts[0] === 'health' && method === 'GET') return send(response, 200, health());
  if (parts[0] === 'events' && method === 'GET') {
    const id = url.searchParams.get('build');
    return hub.attach(request, response, id ? (event) => event.id === id : (event) => event.type === 'build');
  }
  if (parts[0] === 'file' && method === 'GET') return serveFile(response, url.searchParams.get('path'));
  if (parts[0] === 'stations' && method === 'GET') return send(response, 200, { stations: stations() });
  if (parts[0] === 'graph' && method === 'GET') {
    response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    return response.end(await orchestrator.mermaid());
  }
  if (parts[0] === 'lines' && parts.slice(2).join('/') === 'sim/log' && method === 'GET') {
    let found;
    try {
      found = await pipeline.lineSimLog(parts[1]);
    } catch (error) {
      throw new HttpError(400, error.message);
    }
    if (!found) throw new HttpError(404, `No build of "${parts[1]}" has an accepted SimPy model.`);
    return sendBig(request, response, found.log);
  }

  if (parts[0] === 'lines') return lineRoute(method, parts.slice(1), request, response);

  if (parts[0] === 'crew') {
    if (method === 'GET') return send(response, 200, crewPayload());
    if (method === 'PUT') {
      const body = await readBody(request);
      const next = body.preset ? applyPreset(crew, body.preset) : body;
      const { crew: checked, problems } = validateCrew(next, { mockSets: mockSets() });
      if (problems.length) throw new HttpError(400, problems.join(' '));
      crew = checked;
      saveCrew(crew);
      return send(response, 200, crewPayload());
    }
  }

  if (parts[0] === 'builds') {
    if (parts.length === 1 && method === 'GET') return send(response, 200, { builds: store.list().map(summary) });
    if (parts.length === 1 && method === 'POST') {
      const body = await readBody(request);
      const build = store.add(newBuild(body.title));
      hub.emit({ type: 'build', id: build.id, build: view(build) });
      return send(response, 201, view(build));
    }
    const build = store.get(parts[1]);
    if (!build) throw new HttpError(404, 'No such build.');
    if (parts.length === 2 && method === 'GET') return send(response, 200, view(build));
    if (parts[2] === 'graph' && parts.length === 3 && method === 'GET') return send(response, 200, await orchestrator.where(build));
    if (parts.slice(2).join('/') === 'sim/log' && method === 'GET') {
      try {
        const log = await pipeline.simLog(build, { scenario: url.searchParams.get('scenario') ?? 'base', seed: url.searchParams.get('seed') ?? 1 });
        return send(response, 200, log);
      } catch (error) {
        throw new HttpError(400, error.message);
      }
    }
    if (parts.slice(2).join('/') === 'sim/shift' && method === 'GET') {
      let shift;
      try {
        shift = await pipeline.simShift(build, { scenario: url.searchParams.get('scenario') ?? 'base', seed: url.searchParams.get('seed') ?? 1 });
      } catch (error) {
        throw new HttpError(400, error.message);
      }
      return sendBig(request, response, shift);
    }
    if (parts.length === 2 && method === 'DELETE') {
      if (build.busy) throw new HttpError(409, `${build.busy.label}: wait for it to finish.`);
      pool.stop(build.id);
      store.remove(build.id);
      await orchestrator.checkpointer.deleteThread(build.id);
      hub.emit({ type: 'build', id: build.id, build: null });
      return send(response, 200, { removed: build.id });
    }
    const action = ACTIONS[parts.slice(2).join('/')];
    if (action && method === 'POST') {
      const body = await readBody(request);
      try {
        // Through the graph: resolves once the step has started. Long steps run on in the
        // background; the answer is the build as it now stands.
        const running = await orchestrator.act(build, parts.slice(2).join('/'), body);
        if (running?.catch) running.catch(() => { /* a stop: recorded on the build */ });
      } catch (error) {
        if (error instanceof BusyError || error instanceof GateError) throw new HttpError(409, error.message);
        throw new HttpError(400, error.message);
      }
      return send(response, 202, view(build));
    }
  }
  throw new HttpError(404, 'Not found.');
}

const server = createServer((request, response) => {
  route(request, response).catch((error) => {
    if (response.headersSent) return;
    send(response, error.status ?? 500, { error: error.message ?? 'Something went wrong.' });
  });
});

server.listen(PORT, HOST, () => {
  console.log(`agent server: http://${HOST}:${PORT}/agent-api · crew settings in ${path.relative(REPO, CREW_FILE)} · builds in ${path.relative(REPO, BUILDS_DIR)}/`);
  console.log(`  ${MODEL_ROLES.map((role) => `${role.name}: ${crew.roles[role.id].runsOn === 'mock' ? 'mock' : crew.roles[role.id].model}`).join(' · ')}`);
  // Bring the sandbox image up to date now, in the background, so the first chat seldom waits.
  warmImage();
});

const shutdown = () => {
  pool.stopAll();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
