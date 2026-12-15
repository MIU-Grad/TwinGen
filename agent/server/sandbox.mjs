/*
 * The host side of the chat sandbox: one container per station build, started on its first
 * Claude call and stopped after 10 idle minutes (or when the server stops). The container is the
 * one the clarifier and the spec writer already use in the terminal (chat.sh, write.sh): the
 * pilot's image, 1 core, 1 GB, the network limited to api.anthropic.com, signed in with the
 * subscription token, agent/ read-only (D28). Inside, sandbox-worker.mjs passes text to Claude
 * Code and back.
 *
 *   const pool = new SandboxPool({ buildsDir });
 *   const engine = sandboxChatEngine({ pool, buildId, key, model, system, schema, effort, resume });
 *   await engine.send(text)  → { output, costUsd, ms, usage }   (the engine interface of D33)
 *   sandboxCall({ pool, buildId, model, system, effort, … })(text)   a fresh session per call (D35)
 *
 * The image is rebuilt before a sandbox starts, in the background: the server keeps answering
 * while Docker works. From the cache that takes seconds; after a change to package.json or
 * package-lock.json it reinstalls the packages and Chromium (several minutes). The server starts
 * one build as it starts (warmImage), and a chat that arrives meanwhile waits for that same build.
 * Engines take onPreparing(true | false): called when that wait gets long, and when it ends.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { MODEL_IDS } from './crew.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '../..');
export const IMAGE = 'twingen-pilot';
export const TOKEN_FILE = process.env.TWINGEN_PILOT_TOKEN ?? path.join(homedir(), '.config/twingen-pilot/token.env');
const IDLE_MS = 10 * 60_000;
// A wait for the image longer than this is shown on the page as "preparing the sandbox".
const SLOW_IMAGE_MS = 3000;

/** Runs a command without holding up the server; resolves with its exit code (null if it could not start). */
function run(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: 'ignore' });
    child.on('error', () => resolve(null));
    child.on('close', (code) => resolve(code));
  });
}

// The one image build in progress, shared by every caller; null when none runs.
let imageBuild = null;

/** True while the sandbox image is being (re)built. */
export const imageBuilding = () => imageBuild !== null;

/** Brings the sandbox image up to date (docker build), joining the build in progress if there is one. */
export function buildImage() {
  if (!imageBuild) {
    imageBuild = new Promise((resolve, reject) => {
      const child = spawn('docker', ['build', '-q', '-t', IMAGE, '-f', path.join(REPO, 'agent/pilot/Dockerfile'), REPO], { stdio: ['ignore', 'ignore', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (chunk) => { stderr = `${stderr}${chunk}`.slice(-2000); });
      child.on('error', () => reject(new Error('the sandbox image could not be built (is Docker installed?)')));
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`the sandbox image could not be built (docker build failed)${stderr.trim() ? `: ${stderr.trim().split('\n').at(-1)}` : ''}`));
      });
    }).finally(() => { imageBuild = null; });
  }
  return imageBuild;
}

/**
 * Starts the image build when the server starts, so the first chat seldom waits for it. Skipped
 * without a token file (no sandbox can run then); `log` gets a line when the build ends.
 */
export function warmImage(log = console.log) {
  if (!existsSync(TOKEN_FILE)) return;
  const started = Date.now();
  buildImage().then(
    () => { if (Date.now() - started > SLOW_IMAGE_MS) log(`  sandbox image rebuilt in ${Math.round((Date.now() - started) / 1000)} s`); },
    (error) => log(`  ${error.message}`),
  );
}

/** What the sandbox needs, for the health check and for clear errors. */
export function sandboxStatus() {
  const docker = spawnSync('docker', ['info', '--format', '{{.ServerVersion}} {{.MemTotal}}'], { encoding: 'utf8', timeout: 8000 });
  const dockerOk = docker.status === 0;
  // Docker Desktop (macOS, Windows) runs containers in a virtual machine of this size.
  const dockerMemoryBytes = dockerOk ? Number(docker.stdout.trim().split(/\s+/)[1]) : NaN;
  const image = dockerOk && spawnSync('docker', ['image', 'inspect', IMAGE], { stdio: 'ignore', timeout: 8000 }).status === 0;
  let token = false;
  try {
    token = /^CLAUDE_CODE_OAUTH_TOKEN=./m.test(readFileSync(TOKEN_FILE, 'utf8'));
  } catch { /* no token file */ }
  return { docker: dockerOk, dockerMemoryGb: Number.isFinite(dockerMemoryBytes) ? Math.round((dockerMemoryBytes / 1073741824) * 10) / 10 : null, image, token, tokenFile: TOKEN_FILE.replace(homedir(), '~') };
}

class Sandbox {
  constructor({ buildId, buildsDir }) {
    this.buildId = buildId;
    this.name = `twingen-agent-${buildId}`;
    this.dir = path.join(buildsDir, buildId);
    this.pending = new Map();
    this.nextId = 1;
    this.ready = null;
    this.child = null;
    this.timer = null;
  }

  start(onPreparing = () => {}) {
    if (this.ready) return this.ready;
    const ready = this.launch(onPreparing);
    this.ready = ready;
    // A failed start leaves nothing behind: the next call tries again.
    ready.catch(() => { if (this.ready === ready) this.ready = null; });
    return ready;
  }

  async launch(onPreparing) {
    if (!existsSync(TOKEN_FILE)) throw new Error(`no token file at ${TOKEN_FILE} (see agent/pilot/README.md)`);
    const out = path.join(this.dir, 'sandbox');
    const home = path.join(this.dir, 'claude-home');
    mkdirSync(out, { recursive: true });
    mkdirSync(home, { recursive: true });
    await run('docker', ['rm', '-f', this.name]);
    let slow = false;
    const timer = setTimeout(() => { slow = true; onPreparing(true); }, SLOW_IMAGE_MS);
    try {
      await buildImage();
    } finally {
      clearTimeout(timer);
      if (slow) onPreparing(false);
    }
    this.child = spawn('docker', [
      'run', '--rm', '-i', '--name', this.name,
      '--cpus', '1', '--memory', '1g', '--memory-swap', '1g', '--pids-limit', '128',
      '--cap-add', 'NET_ADMIN', '--cap-add', 'NET_RAW', '--sysctl', 'net.ipv6.conf.all.disable_ipv6=1',
      '--env-file', TOKEN_FILE,
      '--env', 'CLAUDE_CODE_MAX_OUTPUT_TOKENS=64000',
      '-v', `${path.join(REPO, 'agent')}:/work/agent:ro`,
      '-v', `${out}:/out`,
      '-v', `${home}:/home/node/.claude`,
      '--entrypoint', '/work/agent/clarifier/clarifier-entrypoint.sh',
      IMAGE, 'node', '--no-warnings', '/work/agent/server/sandbox-worker.mjs',
    ], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    this.child.stderr.on('data', (chunk) => { stderr = `${stderr}${chunk}`.slice(-4000); });
    return new Promise((resolve, reject) => {
      const lines = createInterface({ input: this.child.stdout });
      lines.on('line', (line) => {
        let message;
        try { message = JSON.parse(line); } catch { return; }
        if (message.ready) { resolve(); return; }
        const waiting = this.pending.get(message.id);
        if (!waiting) return;
        this.pending.delete(message.id);
        if (message.ok) waiting.resolve(message);
        else waiting.reject(new Error(message.error));
      });
      this.child.on('close', (code) => {
        const error = new Error(`the sandbox stopped (exit ${code})${stderr.trim() ? `: ${stderr.trim().split('\n').at(-1)}` : ''}`);
        reject(error);
        this.pending.forEach((waiting) => waiting.reject(error));
        this.pending.clear();
        this.ready = null;
        this.child = null;
      });
    });
  }

  async request(body, onPreparing) {
    clearTimeout(this.timer);
    await this.start(onPreparing);
    const id = this.nextId;
    this.nextId += 1;
    const answer = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.child.stdin.write(`${JSON.stringify({ ...body, id })}\n`);
    try {
      return await answer;
    } finally {
      if (this.pending.size === 0) this.timer = setTimeout(() => this.stop(), IDLE_MS);
    }
  }

  /** `wait`: hold everything until the container is gone (only as the server exits). */
  stop({ wait = false } = {}) {
    clearTimeout(this.timer);
    if (!this.child) return;
    if (wait) spawnSync('docker', ['stop', '-t', '3', this.name], { stdio: 'ignore' });
    else run('docker', ['stop', '-t', '3', this.name]);
  }
}

export class SandboxPool {
  constructor({ buildsDir }) {
    this.buildsDir = buildsDir;
    this.boxes = new Map();
  }

  get(buildId) {
    if (!this.boxes.has(buildId)) this.boxes.set(buildId, new Sandbox({ buildId, buildsDir: this.buildsDir }));
    return this.boxes.get(buildId);
  }

  stop(buildId) {
    this.boxes.get(buildId)?.stop();
  }

  /** As the server exits. */
  stopAll() {
    this.boxes.forEach((box) => box.stop({ wait: true }));
  }
}

/** A clarifier engine (keeps its session); onSnapshot gets what is needed to resume it. */
export function sandboxChatEngine({ pool, buildId, key, model, system, schema, effort = null, budgetUsd = 2, timeoutMs = 180_000, resume = null, onSnapshot = () => {}, onPreparing }) {
  let snapshot = resume;
  return {
    model: MODEL_IDS[model] ?? model,
    snapshot: () => snapshot,
    async send(text) {
      const message = await pool.get(buildId).request({ op: 'chat', key, engine: { model, system, schema, effort, budgetUsd, timeoutMs, resume: snapshot }, text }, onPreparing);
      snapshot = message.snapshot;
      onSnapshot(snapshot);
      return message.result;
    },
  };
}

/** The spec writer's call: a fresh session every time (stateless calls, D35). */
export function sandboxCall({ pool, buildId, model, system, effort = null, budgetUsd = 4, timeoutMs = 25 * 60_000, onPreparing }) {
  return async (text) => (await pool.get(buildId).request({ op: 'once', engine: { model, system, schema: null, effort, budgetUsd, timeoutMs }, text }, onPreparing)).result;
}
