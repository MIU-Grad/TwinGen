/*
 * Runs the simulation's Python (sim/): a model run, the static lint, a summary. Two places:
 *
 *   local     sim/.venv (or python3 on the PATH). For the team's own models and the tests.
 *   sandbox   the pilot image (agent/pilot/Dockerfile, /opt/twinsim with SimPy), with no
 *             network, 1 core, 512 MB, 64 processes, as the `node` user; sim/ read-only at /sim,
 *             the run's own folder at /work. For any model an agent wrote (D28, D46).
 *
 *   pythonPath()                                   the local interpreter
 *   hasLocalPython()                               true when it can import simpy
 *   sandboxReady()                                 true when Docker has the image with SimPy
 *   runPython(script, args, { mode, work, timeoutMs })  → { code, stdout, stderr, timedOut }
 *       script: a file in sim/ ('run.py', 'lint.py', 'summarize.py'); args may name files in
 *       `work` (a folder of the run's own files): they are passed as /work/<name> in the sandbox.
 *   runModel({ modelPath, params, seed, options, overrides, timeline, mode, timeoutMs }) → { log, timeline } or { error }
 *       timeline: true with options.shift also returns the shift minute by minute
 *       (sim/twinsim/timeline.py, twinsim-timeline v1), for watching it in the 3D line
 *   lintModel(modelPath, { mode }) → [problem]
 *   runExperiment({ modelPath, params, scenarios, compare, runs, mode }) → { results } or { error }
 *       scenarios × shifts (sim/twinsim/experiment.py) → twinsim-results v1; in the sandbox with
 *       2 cores and 1 GB, 2 worker processes, at most 5 minutes
 */
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SIM = path.join(REPO, 'sim');
export const SANDBOX_IMAGE = 'twingen-pilot';
export const SANDBOX_PYTHON = '/opt/twinsim/bin/python';
const TIMEOUT_MS = 60_000;

export function pythonPath() {
  const venv = process.platform === 'win32' ? path.join(SIM, '.venv', 'Scripts', 'python.exe') : path.join(SIM, '.venv', 'bin', 'python');
  return existsSync(venv) ? venv : process.platform === 'win32' ? 'python' : 'python3';
}

export function hasLocalPython() {
  return spawnSync(pythonPath(), ['-c', 'import simpy'], { stdio: 'ignore', timeout: 20_000 }).status === 0;
}

export function sandboxReady() {
  return spawnSync('docker', ['run', '--rm', '--network', 'none', '--entrypoint', SANDBOX_PYTHON, SANDBOX_IMAGE, '-c', 'import simpy'], { stdio: 'ignore', timeout: 60_000 }).status === 0;
}

/** The command line for a script in sim/, run locally or in the sandbox. */
function command(script, args, { mode, work, cpus = 1, memory = '512m' }) {
  if (mode === 'local') return { file: pythonPath(), argv: [path.join(SIM, script), ...args], cwd: REPO };
  if (mode !== 'sandbox') throw new Error(`unknown mode '${mode}' (local or sandbox)`);
  if (!work) throw new Error('a sandbox run needs its own work folder');
  const inside = args.map((arg) => (path.isAbsolute(arg) && arg.startsWith(work) ? `/work/${path.relative(work, arg)}` : arg));
  return {
    file: 'docker',
    argv: [
      'run', '--rm', '--network', 'none', '--cpus', String(cpus), '--memory', memory, '--memory-swap', memory, '--pids-limit', '64',
      '--user', 'node', '--env', 'PYTHONDONTWRITEBYTECODE=1',
      '-v', `${SIM}:/sim:ro`, '-v', `${work}:/work`,
      '--entrypoint', SANDBOX_PYTHON, SANDBOX_IMAGE, `/sim/${script}`, ...inside,
    ],
    cwd: REPO,
  };
}

export function runPython(script, args, { mode = 'local', work = null, timeoutMs = TIMEOUT_MS, cpus, memory } = {}) {
  const { file, argv, cwd } = command(script, args, { mode, work, cpus, memory });
  return new Promise((resolve) => {
    const child = spawn(file, argv, { cwd, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr = `${stderr}${chunk}`.slice(-8000); });
    child.on('error', (error) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: `${stderr}${error.message}`, timedOut }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr, timedOut }); });
  });
}

/** A fresh folder for one run's files, readable and writable by the sandbox's user. */
function workFolder(modelPath) {
  const work = mkdtempSync(path.join(tmpdir(), 'twinsim-'));
  chmodSync(work, 0o777);
  copyFileSync(modelPath, path.join(work, 'model.py'));
  return work;
}

/** The last useful line of a Python error, for a problem message. */
export function errorLine(stderr) {
  const lines = String(stderr).trim().split('\n').filter(Boolean);
  return lines.at(-1) ?? 'no output';
}

/**
 * Runs a model on these params once and returns its twinlog, or { error } (the run failed, timed
 * out or wrote no log). options: { variability, breakdowns, scrap } (false switches one off), and
 * { shift: true } for one shift instead of runSize units (the log then carries `shift`).
 */
export async function runModel({ modelPath, params, seed = 7, options = {}, overrides = {}, scenario = 'base', timeline = false, mode = 'local', timeoutMs = TIMEOUT_MS }) {
  const work = workFolder(modelPath);
  try {
    const paramsFile = path.join(work, 'params.json');
    const logFile = path.join(work, 'log.json');
    writeFileSync(paramsFile, JSON.stringify(params));
    chmodSync(work, 0o777);
    const timelineFile = path.join(work, 'timeline.json');
    const args = [path.join(work, 'model.py'), paramsFile, '--seed', String(seed), '--scenario', scenario, '--out', logFile, '--json'];
    if (timeline && options.shift) args.push('--timeline', timelineFile);
    Object.entries(options).forEach(([name, on]) => {
      if (name === 'shift') { if (on) args.push('--shift'); } else if (on === false) args.push(`--no-${name}`);
    });
    Object.entries(overrides).forEach(([pointer, value]) => args.push('--set', `${pointer}=${JSON.stringify(value)}`));
    const result = await runPython('run.py', args, { mode, work, timeoutMs });
    if (result.timedOut) return { error: `the run took longer than ${Math.round(timeoutMs / 1000)} s (a process that never ends?)` };
    if (result.code !== 0) return { error: errorLine(result.stderr), stderr: result.stderr };
    if (!existsSync(logFile)) return { error: 'the run wrote no log' };
    const log = JSON.parse(readFileSync(logFile, 'utf8'));
    if (!(timeline && options.shift)) return { log };
    if (!existsSync(timelineFile)) return { error: 'the run wrote no timeline' };
    return { log, timeline: JSON.parse(readFileSync(timelineFile, 'utf8')) };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** The static lint (sim/twinsim/lint.py) of a model: [{ check, line, message, severity }]. */
export async function lintModel(modelPath, { mode = 'local', timeoutMs = 20_000 } = {}) {
  const work = workFolder(modelPath);
  try {
    const result = await runPython('lint.py', [path.join(work, 'model.py')], { mode, work, timeoutMs });
    if (result.code !== 0) return [{ check: 'lint', line: 0, message: `the lint could not run: ${errorLine(result.stderr)}`, severity: 'error' }];
    return JSON.parse(result.stdout).problems;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * An experiment: the base case, the investments named in `compare` ('all' for every one), the
 * `scenarios` ([{ id, name, set }]) and a run without breakdowns, `runs` shifts each on the same
 * seeds. → { results } (twinsim-results v1, sim/FORMAT.md) or { error }.
 */
export async function runExperiment({ modelPath, params, scenarios = [], compare = [], runs = 30, mode = 'local', timeoutMs = 300_000 }) {
  const work = workFolder(modelPath);
  try {
    const paramsFile = path.join(work, 'params.json');
    const scenarioFile = path.join(work, 'scenarios.json');
    const out = path.join(work, 'results.json');
    writeFileSync(paramsFile, JSON.stringify(params));
    writeFileSync(scenarioFile, JSON.stringify(scenarios));
    chmodSync(work, 0o777);
    const args = [path.join(work, 'model.py'), paramsFile, '--runs', String(runs), '--scenarios', scenarioFile, '--out', out,
      ...compare.flatMap((id) => ['--compare', id]), ...(mode === 'sandbox' ? ['--workers', '2'] : [])];
    const result = await runPython('experiment.py', args, { mode, work, timeoutMs, cpus: 2, memory: '1g' });
    if (result.timedOut) return { error: `the experiment took longer than ${Math.round(timeoutMs / 1000)} s` };
    if (result.code !== 0) return { error: errorLine(result.stderr) };
    if (!existsSync(out)) return { error: 'the experiment wrote no results' };
    return { results: JSON.parse(readFileSync(out, 'utf8')) };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
