#!/usr/bin/env node
// npm run demo: the whole Station Builder flow at $0, in the terminal. The Spec extraction crew reads a
// request (Mock: template wording, no model), takes the defaults, writes the spec, applies one change
// and undoes it, approves; then the bottling rehearsal builds the line gate by gate, the checks run, and
// the line is written. Every call goes through the same /api/* handlers the page uses.
//
//   npm run demo               writes the line to a temporary folder (nothing in src/ changes)
//   npm run demo -- --write    writes it to src/station/generated/<line>/ (shows in the twin)
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const write = process.argv.includes('--write');
const REQUEST = 'Glass juice bottles, 1200 per hour: fill, cap, inspect and pack.';

const c = { dim: (s) => `\x1b[2m${s}\x1b[0m`, cyan: (s) => `\x1b[36m${s}\x1b[0m`, bold: (s) => `\x1b[1m${s}\x1b[0m`, green: (s) => `\x1b[32m${s}\x1b[0m`, red: (s) => `\x1b[31m${s}\x1b[0m` };
const say = (who, text) => console.log(`${c.cyan(who.padEnd(12))} ${text}`);
const head = (text) => console.log(`\n${c.bold(text)}`);

const server = await createServer({
  root: ROOT, logLevel: 'error', appType: 'custom', cacheDir: 'node_modules/.vite-demo',
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, entries: [] },
});
let failed = false;
try {
  const { createApi } = await server.ssrLoadModule('/agent/server/api.js');
  const { extractionRoutes } = await server.ssrLoadModule('/agent/extraction/routes.js');
  const { runRoutes } = await server.ssrLoadModule('/agent/orchestrator/routes.js');
  const { registry } = await server.ssrLoadModule('/src/station/library/components/index.js');
  const { preloadComponentAssets } = await server.ssrLoadModule('/src/station/library/core/assets.js');
  await preloadComponentAssets(registry);

  // Sessions, runs, the ledger and the crew settings (all on Mock) live in a temporary root.
  const state = mkdtempSync(join(tmpdir(), 'twingen-demo-'));
  const outRoot = write ? join(ROOT, 'src/station/generated') : join(state, 'generated');
  const api = createApi({ root: state, extraRoutes: [...extractionRoutes(), ...runRoutes({ outRoot, projectRoot: ROOT })] });
  const call = async (method, path, body) => {
    const r = await api.handle(method, path, body);
    if (r.status !== 200) throw new Error(`${method} ${path}: ${r.json.error}`);
    return r.json;
  };

  head('1. Spec extraction crew');
  say('You', REQUEST);
  let { session, reply } = await call('POST', '/api/extract/start', { message: REQUEST });
  say('Clarifier', reply);
  for (const q of session.asked) console.log(`${' '.repeat(13)}${c.dim('?')} ${q.text} ${c.dim(`default: ${q.defaultLabel}`)}`);
  if (session.phase === 'clarify') {
    say('You', 'takes every default');
    ({ session, reply } = await call('POST', '/api/extract/answer', { id: session.id, answers: Object.fromEntries(session.asked.map((q) => [q.id, { default: true }])) }));
    say('Clarifier', reply);
  }
  const b = session.brief;
  say('Spec writer', `${b.line.title}: ${b.stations.map((s) => `${s.code} ${s.title}`).join(', ')}; ${b.targetPerHour}/h, takt ${(3600 / b.targetPerHour).toFixed(2)} s`);
  console.log(`${' '.repeat(13)}Things I guessed: ${session.guesses.map((g) => `${c.dim(g.pointer)} = ${JSON.stringify(g.value)}`).join(', ')}`);

  say('You', 'run size 12');
  ({ session, reply } = await call('POST', '/api/extract/message', { id: session.id, message: 'run size 12' }));
  say('Spec writer', reply);
  for (const d of session.pending.diff) console.log(`${' '.repeat(13)}${c.dim(d.op)} ${d.label}: ${JSON.stringify(d.from)} → ${JSON.stringify(d.value)}`);
  ({ session } = await call('POST', '/api/extract/apply', { id: session.id }));
  ({ session } = await call('POST', '/api/extract/undo', { id: session.id }));
  console.log(`${' '.repeat(13)}applied, then undone: run size ${session.brief.line.runSize}, versions ${session.versions.map((v) => `r${v.rev}${v.current ? '*' : ''}`).join(' ')}`);
  ({ session } = await call('POST', '/api/extract/approve', { id: session.id }));
  say('You', `approve (revision ${session.approvedRev})`);

  head('2. Scene crew: Builder (bottling rehearsal, scripted answers)');
  let { run } = await call('POST', '/api/run/start', { session: session.id, mode: 'rehearsal' });
  while (run.interrupt?.kind === 'gate') {
    const g = run.gate;
    console.log(`${c.cyan('Builder'.padEnd(12))} ${g.title.padEnd(14)} ${g.phase.padEnd(9)} ${g.ok ? c.green('ok') : c.red('failed')}  ${c.dim(`${g.specDiff.ops.length} changes in ${g.specDiff.file}`)}`);
    ({ run } = await call('POST', '/api/run/approve', { id: run.id }));
  }
  if (run.interrupt) throw new Error(`the run stopped: ${run.interrupt.message ?? run.interrupt.kind}`);

  head('3. Checks');
  say('Checks', run.checks.ok ? c.green('all pass') : c.red(`${run.checks.problems.length} problems`));
  if (run.handover) for (const p of run.handover) console.log(`${' '.repeat(13)}${p.file}${p.path} ${p.message}`);
  console.log(`${' '.repeat(13)}trail: ${['clarify', ...run.trail.map((t) => t.to)].join(' → ')}`);
  console.log(`${' '.repeat(13)}written: ${write ? run.written.folder : join(outRoot, run.lineId)} (${run.written.specs} specs, ${run.written.files} files)`);

  const status = await call('GET', '/api/llm/status');
  head(`Spent: $${status.spent.total.toFixed(2)}  ${c.dim(`(${status.calls.live} live calls)`)}`);
  failed = !run.checks.ok;
} catch (error) {
  console.error(c.red(error.stack ?? error.message));
  failed = true;
} finally {
  await server.close();
}
process.exit(failed ? 1 : 0);
