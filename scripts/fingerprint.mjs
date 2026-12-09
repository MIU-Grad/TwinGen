// Scene fingerprints: the before/after safety net of Prep 1 and Prep 2, as a script.
//
//   node scripts/fingerprint.mjs record <out.json> [--url http://127.0.0.1:5173] [--ids a,b] [--times 0,5,15,40,100]
//   node scripts/fingerprint.mjs compare <before.json> <after.json>
//
// record opens every built-in scene through the test address (src/verify/TestAddress.js) in its own
// fresh headless browser, drives the cycle with fixed steps to each time and stores
// window.__station.fingerprint() (src/verify/Fingerprint.js): structure, motion, materials and
// status hashes. compare prints every scene and moment that differs and exits 1 if any does.
//
// The before side runs on a git worktree of the branch start: copy src/verify/Fingerprint.js and
// the fingerprint line of TestAddress.js into it, start its dev server and pass --url.

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HAND_WRITTEN = ['factory', 'oil-station', 'packing-station', 'station-3', 'printer-line', 'printer-st1', 'printer-st2', 'printer-st3', 'printer-st4', 'printer-st5', 'printer-st6', 'pick-demo', 'arm-demo'];
const BROWSER_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--renderer-process-limit=1', '--disable-extensions'];

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function startDevServer(cwd) {
  const port = await freePort();
  const vite = spawn(process.execPath, [path.join(cwd, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32',
  });
  const stop = () => { try { process.kill(-vite.pid, 'SIGTERM'); } catch { /* gone */ } };
  process.on('exit', stop);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the dev server did not start within 60 s')), 60_000);
    vite.stdout.on('data', (data) => { if (String(data).includes('Local')) { clearTimeout(timer); resolve(); } });
    vite.on('exit', (code) => reject(new Error(`the dev server exited (${code})`)));
  });
  return { url: `http://127.0.0.1:${port}`, stop };
}

async function record(out, { url, ids, times }) {
  const { chromium } = await import('playwright');
  const server = url ? { url, stop: () => {} } : await startDevServer(REPO);
  const result = {};
  for (const id of ids) {
    const started = Date.now();
    const browser = await chromium.launch({ args: BROWSER_ARGS });
    const errors = [];
    try {
      const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`${server.url}/?${new URLSearchParams({ station: id, t: '0', env: 'studio', seed: '1', clean: '1' })}`);
      await page.waitForFunction(() => window.__station && (window.__station.ready || window.__station.error), null, { timeout: 300_000, polling: 250 });
      const error = await page.evaluate(() => window.__station.error);
      if (error) throw new Error(error);
      result[id] = { moments: {}, fields: null, errors };
      for (const t of times) {
        await page.evaluate((time) => window.__station.seek(time), t);
        result[id].moments[t] = await page.evaluate(() => window.__station.fingerprint());
      }
      result[id].fields = await page.evaluate(() => window.__station.fields());
      console.log(`${id}: ${Object.values(result[id].moments).map((m) => m.hash).join(' ')} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
    } catch (error) {
      result[id] = { error: error.message, errors };
      console.log(`${id}: could not be recorded: ${error.message}`);
    } finally {
      await browser.close();
    }
  }
  server.stop();
  await writeFile(out, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`Fingerprints: ${path.resolve(out)}`);
}

function compare(beforeFile, afterFile) {
  const before = JSON.parse(readFileSync(beforeFile, 'utf8'));
  const after = JSON.parse(readFileSync(afterFile, 'utf8'));
  let differences = 0;
  Object.keys(before).forEach((id) => {
    const a = before[id];
    const b = after[id];
    if (!b) { console.log(`✗ ${id}: missing after`); differences += 1; return; }
    if (a.error || b.error) {
      const same = a.error === b.error;
      console.log(`${same ? '·' : '✗'} ${id}: ${a.error ?? 'ok'} → ${b.error ?? 'ok'}`);
      if (!same) differences += 1;
      return;
    }
    const changed = Object.keys(a.moments).filter((t) => a.moments[t].hash !== b.moments[t]?.hash).map((t) => {
      const kinds = ['structure', 'motion', 'materials'].filter((kind) => a.moments[t][kind] !== b.moments[t]?.[kind]);
      if (JSON.stringify(a.moments[t].status) !== JSON.stringify(b.moments[t]?.status)) kinds.push('status');
      return `t=${t}: ${kinds.join(', ')}`;
    });
    const fields = JSON.stringify(a.fields) === JSON.stringify(b.fields);
    if (!fields) changed.push('sidebar fields');
    if (changed.length) differences += 1;
    console.log(`${changed.length ? '✗' : '✓'} ${id}: ${changed.length ? changed.join('; ') : `identical at ${Object.keys(a.moments).join(', ')} s`}`);
  });
  console.log(differences ? `${differences} scene(s) differ.` : 'Every scene identical.');
  process.exit(differences ? 1 : 0);
}

const [command, ...rest] = process.argv.slice(2);
const option = (name, fallback) => {
  const at = rest.indexOf(name);
  return at >= 0 ? rest[at + 1] : fallback;
};
if (command === 'record' && rest[0]) {
  await record(rest[0], {
    url: option('--url', null),
    ids: option('--ids', HAND_WRITTEN.join(',')).split(','),
    times: option('--times', '0,5,15,40,100').split(',').map(Number),
  });
} else if (command === 'compare' && rest[1]) {
  compare(rest[0], rest[1]);
} else {
  console.error('usage: node scripts/fingerprint.mjs record <out.json> [--url …] [--ids …] [--times …] | compare <before.json> <after.json>');
  process.exit(2);
}
