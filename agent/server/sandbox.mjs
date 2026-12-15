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

  start() {
    if (this.ready) return this.ready;
    if (!existsSync(TOKEN_FILE)) throw new Error(`no token file at ${TOKEN_FILE} (see agent/pilot/README.md)`);
    const out = path.join(this.dir, 'sandbox');
    const home = path.join(this.dir, 'claude-home');
    mkdirSync(out, { recursive: true });
    mkdirSync(home, { recursive: true });
    spawnSync('docker', ['rm', '-f', this.name], { stdio: 'ignore' });
    const build = spawnSync('docker', ['build', '-q', '-t', IMAGE, '-f', path.join(REPO, 'agent/pilot/Dockerfile'), REPO], { stdio: 'ignore' });
    if (build.status !== 0) throw new Error('the sandbox image could not be built (docker build failed)');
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
    this.ready = new Promise((resolve, reject) => {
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
    return this.ready;
  }

  async request(body) {
    clearTimeout(this.timer);
    await this.start();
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

  stop() {
    clearTimeout(this.timer);
    if (this.child) spawnSync('docker', ['stop', '-t', '3', this.name], { stdio: 'ignore' });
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

  stopAll() {
    this.boxes.forEach((box) => box.stop());
  }
}

/** A clarifier engine (keeps its session); onSnapshot gets what is needed to resume it. */
export function sandboxChatEngine({ pool, buildId, key, model, system, schema, effort = null, budgetUsd = 2, timeoutMs = 180_000, resume = null, onSnapshot = () => {} }) {
  let snapshot = resume;
  return {
    model: MODEL_IDS[model] ?? model,
    snapshot: () => snapshot,
    async send(text) {
      const message = await pool.get(buildId).request({ op: 'chat', key, engine: { model, system, schema, effort, budgetUsd, timeoutMs, resume: snapshot }, text });
      snapshot = message.snapshot;
      onSnapshot(snapshot);
      return message.result;
    },
  };
}

/** The spec writer's call: a fresh session every time (stateless calls, D35). */
export function sandboxCall({ pool, buildId, model, system, effort = null, budgetUsd = 4, timeoutMs = 25 * 60_000 }) {
  return async (text) => (await pool.get(buildId).request({ op: 'once', engine: { model, system, schema: null, effort, budgetUsd, timeoutMs }, text })).result;
}
