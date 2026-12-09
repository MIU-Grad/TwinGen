// /api/run/*: a Station Builder run over HTTP (orchestrator, Builder gates, checks, Fixer, Part editor).
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { registry } from '../../src/station/library/components/index.js';
import '../../src/station/library/products/index.js';
import '../../src/station/library/ops/index.js';
import { specsFromFactory } from '../../src/compiler/toSpec.js';
import { compileLineSpecs } from '../../src/compiler/emitTwinGen.js';
import { writeTwinGen, writeSpec } from '../../src/compiler/writeTwinGen.js';
import { validateSpec, validateLineSpec } from '../../src/spec/validateSpec.js';
import { libraryLineProblems } from '../../src/verify/LibraryChecks.js';
import { createSessionStore } from '../extraction/session.js';
import { slug } from '../extraction/brief.js';
import { createRunner, newRun, runView, RunError } from './run.js';
import { RUN_ROUTES } from './paths.js';

const COMPILER = { specsFromFactory, compileLineSpecs, writeTwinGen, writeSpec, validateSpec, validateLineSpec, libraryLineProblems };
const REHEARSAL_STATIONS = { bottling: ['fill', 'cap', 'inspect', 'pack'] };
const ID = /^[a-f0-9]{12}$/;

/** A folder name no existing line uses, and the menu order after the last line. */
export function placeLine(outRoot, wanted) {
  const taken = existsSync(outRoot) ? readdirSync(outRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
  let id = slug(wanted).slice(0, 50) || 'new-line';
  for (let n = 2; taken.includes(id); n += 1) id = `${slug(wanted).slice(0, 47)}-${n}`;
  let order = 101;
  for (const folder of taken) {
    const path = join(outRoot, folder, 'line.spec.json');
    if (existsSync(path)) order = Math.max(order, JSON.parse(readFileSync(path, 'utf8')).meta?.order ?? 0);
  }
  return { lineId: id, order: order + 1 };
}

/**
 * @param {object} [o]
 * @param {string} [o.outRoot]  where lines are written (default src/station/generated under the root)
 * @param {boolean} [o.play]    play each station in the checks (default true)
 * @param {string} [o.projectRoot]  where rehearsals read their example lines (default the API root)
 */
export function runRoutes({ outRoot = null, play = true, projectRoot = null } = {}) {
  const live = new Map();
  let deps = null;
  const setup = (env) => {
    deps ??= {
      dir: join(env.root, '.agent-cache', 'runs'),
      out: outRoot ?? join(env.root, 'src', 'station', 'generated'),
      sessions: createSessionStore(env.root),
    };
    return { ...deps, runner: createRunner({ registry, root: projectRoot ?? env.root, outRoot: deps.out, llm: env.llm(), compiler: COMPILER, play }) };
  };
  const save = (dir, run) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${run.id}.json.tmp`), JSON.stringify(run));
    renameSync(join(dir, `${run.id}.json.tmp`), join(dir, `${run.id}.json`));
  };
  const load = (dir, id) => {
    if (!ID.test(String(id))) throw new RunError('no such run', 404);
    if (live.has(id)) return live.get(id);
    const path = join(dir, `${id}.json`);
    if (!existsSync(path)) throw new RunError('no such run', 404);
    const run = JSON.parse(readFileSync(path, 'utf8'));
    live.set(id, run);
    return run;
  };
  const need = (body, ...keys) => {
    for (const k of keys) if (body?.[k] === undefined || body[k] === '') throw new RunError(`send "${k}"`);
  };
  const handlers = {
    'GET /api/run': (_b, q, d) => ({ run: runView(load(d.dir, q.id)) }),
    'GET /api/run/modes': (_b, q, d) => {
      const brief = d.sessions.get(q.session).versions?.at(-1)?.brief;
      const ids = brief?.stations?.map((s) => s.id) ?? [];
      return { modes: [
        { id: 'llm', label: 'Build with the crew', about: 'Builds the line from your documents, on the models chosen in Meet the crew. Live models cost a little; on Mock it only replays recordings.' },
        { id: 'rehearsal', name: 'bottling', label: 'Bottling rehearsal ($0)', about: 'A free practice run with scripted answers. It always builds the sample bottling line (fill, cap, inspect, pack), not your own line.', matches: JSON.stringify(ids) === JSON.stringify(REHEARSAL_STATIONS.bottling) },
      ] };
    },
    'POST /api/run/start': async (body, _q, d) => {
      need(body, 'session');
      const s = d.sessions.get(body.session);
      if (s.phase !== 'approved') throw new RunError('approve the spec first', 409);
      const brief = { ...s.versions[s.head].brief, revision: s.approvedRev };
      const { lineId, order } = placeLine(d.out, brief.line.id);
      const run = newRun({ id: randomUUID().replace(/-/g, '').slice(0, 12), brief, mode: body.mode ?? 'llm', rehearsal: body.rehearsal, lineId, order });
      live.set(run.id, run);
      await d.runner.advance(run);
      save(d.dir, run);
      return { run: runView(run) };
    },
    'POST /api/run/approve': async (body, _q, d) => { need(body, 'id'); const run = load(d.dir, body.id); await d.runner.approveGate(run, Array.isArray(body.edits) ? body.edits : null); save(d.dir, run); return { run: runView(run) }; },
    'POST /api/run/reject': async (body, _q, d) => { need(body, 'id', 'comment'); const run = load(d.dir, body.id); await d.runner.rejectGate(run, body.comment, body.phase ?? null); save(d.dir, run); return { run: runView(run) }; },
    'POST /api/run/retry': async (body, _q, d) => { need(body, 'id'); const run = load(d.dir, body.id); await d.runner.retry(run); save(d.dir, run); return { run: runView(run) }; },
    'POST /api/run/edit': async (body, _q, d) => { need(body, 'id', 'request'); const run = load(d.dir, body.id); const r = await d.runner.proposeEdit(run, body.request); save(d.dir, run); return { run: runView(run), reply: r.reply }; },
    'POST /api/run/edit/apply': (body, _q, d) => { need(body, 'id'); const run = load(d.dir, body.id); d.runner.applyEdit(run); save(d.dir, run); return { run: runView(run) }; },
    'POST /api/run/edit/discard': (body, _q, d) => { need(body, 'id'); const run = load(d.dir, body.id); d.runner.discardEdit(run); save(d.dir, run); return { run: runView(run) }; },
  };
  return RUN_ROUTES.map(([method, path]) => [method, path, (body, query, env) => handlers[`${method} ${path}`](body, query, setup(env))]);
}
