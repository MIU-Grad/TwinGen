// Verification harness: opens stations through the test address (src/verify/TestAddress.js) in
// a headless Chromium, takes screenshots at chosen moments and views, runs the automatic checks
// (src/verify/StationChecks.js) and writes a report per station.
//
//   npm run verify -- <station-id> [more ids] [options]
//
//   --t 5,20           simulated seconds to take screenshots at (default 5,20)
//   --cam iso,front    views: iso front back left right top focus:<object name> (default iso,front)
//   --run 60           simulated seconds to keep checking (at least the last --t; default 60)
//   --env studio       studio | hall (the Factory Hall is slower to draw)
//   --size 1280x720    screenshot size
//   --ui               keep the header and side panel in the screenshots
//   --url <address>    use a dev server that is already running (default: start one)
//   --out verify-out   where screenshots and report.json go (one folder per station)
//   --no-cap           don't limit memory and CPU (Linux only; see below)
//
// Each station gets its own fresh browser, one after another: opening many scenes in one browser
// has crashed the laptop. On Linux the whole run is limited to 4 GB of memory and 4 cores at low
// priority (systemd-run), so a runaway scene is stopped instead of the machine. Drawing is done
// in software (no GPU): expect several seconds per screenshot, and much longer for the factory.
//
// Exit code 0 when every station passed its checks, 1 when one didn't, 2 on a usage error.
// Needs Playwright's Chromium: npx playwright install chromium (or CHROMIUM_PATH=…).

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAP = { memory: '4G', cpu: '400%' };

// ---- Options -----------------------------------------------------------------------------------

function parseOptions(argv) {
  const options = { ids: [], t: [5, 20], cam: ['iso', 'front'], run: 60, env: 'studio', size: [1280, 720], ui: false, url: null, out: 'verify-out', cap: true };
  const list = (value) => value.split(',').map((item) => item.trim()).filter(Boolean);
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = () => {
      const next = argv[index + 1];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      index += 1;
      return next;
    };
    if (arg === '--t') options.t = list(value()).map(Number);
    else if (arg === '--cam') options.cam = list(value());
    else if (arg === '--run') options.run = Number(value());
    else if (arg === '--env') options.env = value();
    else if (arg === '--size') options.size = value().split('x').map(Number);
    else if (arg === '--ui') options.ui = true;
    else if (arg === '--url') options.url = value().replace(/\/$/, '');
    else if (arg === '--out') options.out = value();
    else if (arg === '--no-cap') options.cap = false;
    else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
    else options.ids.push(arg);
  }
  if (!options.ids.length) throw new Error('name at least one station id, e.g. npm run verify -- printer-st2');
  if (options.t.some((t) => !Number.isFinite(t) || t < 0)) throw new Error('--t takes seconds, e.g. --t 0,12.5');
  if (!Number.isFinite(options.run) || options.run < 0) throw new Error('--run takes seconds');
  if (!['studio', 'hall'].includes(options.env)) throw new Error('--env is studio or hall');
  if (options.size.length !== 2 || options.size.some((n) => !Number.isInteger(n) || n < 200)) throw new Error('--size is like 1280x720');
  options.t = [...new Set(options.t)].sort((a, b) => a - b);
  options.run = Math.max(options.run, ...options.t);
  return options;
}

let options;
try {
  options = parseOptions(process.argv.slice(2));
} catch (error) {
  console.error(`verify: ${error.message}`);
  process.exit(2);
}

// ---- Resource cap: run this same script again inside a limited systemd scope -------------------

if (options.cap && process.platform === 'linux' && !process.env.TWINGEN_VERIFY_CAPPED) {
  const available = spawnSync('systemd-run', ['--version'], { stdio: 'ignore' }).status === 0;
  if (available) {
    const capped = spawnSync('systemd-run', [
      '--user', '--scope', '--quiet',
      '-p', `MemoryMax=${CAP.memory}`, '-p', 'MemorySwapMax=0', '-p', `CPUQuota=${CAP.cpu}`,
      'env', 'TWINGEN_VERIFY_CAPPED=1', 'nice', '-n', '19', process.execPath, ...process.argv.slice(1),
    ], { stdio: 'inherit', cwd: process.cwd() });
    if (capped.error || capped.status === null && !capped.signal) {
      console.warn('verify: could not start the capped scope; running without a cap.');
    } else {
      if (capped.signal) console.error(`verify: stopped by ${capped.signal} (over ${CAP.memory} of memory?)`);
      process.exit(capped.status ?? 1);
    }
  } else {
    console.warn('verify: systemd-run not found; running without a memory/CPU cap.');
  }
}

// ---- Dev server --------------------------------------------------------------------------------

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

async function startDevServer() {
  const port = await freePort();
  const vite = spawn(process.execPath, [path.join(REPO, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: REPO,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });
  const stop = () => {
    try {
      if (process.platform === 'win32') vite.kill();
      else process.kill(-vite.pid, 'SIGTERM');
    } catch { /* already gone */ }
  };
  process.on('exit', stop);
  ['SIGINT', 'SIGTERM'].forEach((signal) => process.on(signal, () => process.exit(1)));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the dev server did not start within 60 s')), 60_000);
    vite.stdout.on('data', (data) => {
      if (String(data).includes('Local')) {
        clearTimeout(timer);
        resolve();
      }
    });
    vite.on('exit', (code) => reject(new Error(`the dev server exited (${code})`)));
  });
  return { url: `http://127.0.0.1:${port}`, stop };
}

// ---- Browser -----------------------------------------------------------------------------------

// Software WebGL (SwiftShader): works without a GPU and gives the same pictures on any machine.
const BROWSER_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--renderer-process-limit=1', '--disable-extensions'];

// Another Chromium already downloaded by some Playwright version, for when this one's is missing.
function cachedChromium() {
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cache)) return null;
  const builds = readdirSync(cache).filter((name) => /^chromium-\d+$/.test(name)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  for (const build of builds) {
    for (const executable of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
      const candidate = path.join(cache, build, executable);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

async function launchBrowser(chromium) {
  if (process.env.CHROMIUM_PATH) return chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: BROWSER_ARGS });
  try {
    return await chromium.launch({ args: BROWSER_ARGS });
  } catch (error) {
    const fallback = /executable doesn't exist|install/i.test(error.message) ? cachedChromium() : null;
    if (!fallback) throw new Error(`no Chromium for Playwright. Run: npx playwright install chromium\n${error.message}`, { cause: error });
    return chromium.launch({ executablePath: fallback, args: BROWSER_ARGS });
  }
}

// ---- One station -------------------------------------------------------------------------------

const seconds = (since) => `${((Date.now() - since) / 1000).toFixed(1)} s`;
const fileTime = (t) => String(t).replace('.', '_');

async function verifyStation(chromium, baseUrl, id) {
  const started = Date.now();
  const folder = path.join(options.out, id);
  await mkdir(folder, { recursive: true });
  const [width, height] = options.size;
  const query = new URLSearchParams({ station: id, t: String(options.t[0]), cam: options.cam[0], env: options.env, seed: '1' });
  if (!options.ui) query.set('clean', '1');
  const address = `${baseUrl}/?${query}`;
  const result = { station: id, address, env: options.env, size: `${width}x${height}`, passed: false, screenshots: [], consoleErrors: [] };

  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on('pageerror', (error) => result.consoleErrors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') result.consoleErrors.push(message.text()); });
    await page.goto(address);
    await page.waitForFunction(() => window.__station && (window.__station.ready || window.__station.error), null, { timeout: 300_000, polling: 250 });
    const opened = await page.evaluate(() => ({ error: window.__station.error }));
    if (opened.error) throw new Error(opened.error);
    console.log(`  opened in ${seconds(started)}`);

    for (const t of options.t) {
      await page.evaluate((time) => window.__station.seek(time), t);
      for (const cam of options.cam) {
        const shown = await page.evaluate((view) => window.__station.setView(view), cam);
        if (!shown) {
          result.consoleErrors.push(`view "${cam}" doesn't exist (no such object?)`);
          continue;
        }
        const shotStarted = Date.now();
        await page.evaluate(() => window.__station.settled());
        const file = path.join(folder, `t${fileTime(t)}-${cam.replace(/[^\w-]+/g, '-')}.png`);
        await page.screenshot({ path: file });
        result.screenshots.push({ time: t, cam, file });
        console.log(`  t=${t} s ${cam}: ${file} (${seconds(shotStarted)})`);
      }
    }

    await page.evaluate((time) => window.__station.seek(time), options.run);
    const { report, fields } = await page.evaluate(() => ({ report: window.__station.report(), fields: window.__station.fields() }));
    Object.assign(result, report, { fields });
    result.passed = report.problems.length === 0 && result.consoleErrors.length === 0;
  } catch (error) {
    result.error = error.message;
  } finally {
    await browser.close();
  }
  result.seconds = Number(((Date.now() - started) / 1000).toFixed(1));
  await writeFile(path.join(folder, 'report.json'), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

function printResult(result) {
  if (result.error) {
    console.log(`✗ ${result.station}: could not be checked: ${result.error}`);
    return;
  }
  const mark = result.passed ? '✓' : '✗';
  console.log(`${mark} ${result.station}: ${result.passed ? 'passed' : 'FAILED'} · ${result.time} s simulated · ${result.triangles.toLocaleString('en')} triangles, ${result.meshes} meshes · ${result.steps.length} different steps · ${result.seconds} s`);
  result.problems.forEach((problem) => console.log(`    ✗ ${problem.check}: ${problem.object ? `${problem.object}: ` : ''}${problem.message} (at ${problem.time} s${problem.count > 1 ? `, seen ${problem.count}×` : ''})`));
  result.consoleErrors.forEach((message) => console.log(`    ✗ console: ${message}`));
  result.warnings.forEach((warning) => console.log(`    ! ${warning.check}: ${warning.message} (at ${warning.time} s)`));
}

// ---- Run ---------------------------------------------------------------------------------------

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('verify: Playwright is missing. Run: npm install');
  process.exit(2);
}

const server = options.url ? { url: options.url, stop: () => {} } : await startDevServer();
const results = [];
for (const id of options.ids) {
  console.log(`${id} (${options.env}, ${options.size.join('x')})`);
  const result = await verifyStation(chromium, server.url, id);
  printResult(result);
  results.push(result);
}
server.stop();
console.log(`Reports and screenshots: ${path.resolve(options.out)}`);
process.exit(results.every((result) => result.passed) ? 0 : 1);
