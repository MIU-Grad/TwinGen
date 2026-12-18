/*
 * Station builds made in the app: one folder each in agent/builds/<id>/ (git-ignored), with
 * build.json (everything the screens show, plus the ledger, the forensic record of every
 * agent call: who, which model and effort, runs on, cost, time; D15, D17) and the sandbox's
 * working folders. The Hub pushes every change to the open pages (server-sent events).
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO } from './sandbox.mjs';
import { settleSimulation } from './simulation.mjs';

export const BUILDS_DIR = path.join(REPO, 'agent/builds');
const ID = /^[a-z0-9]{6,16}$/;

export function newBuild(title) {
  const now = new Date().toISOString();
  return {
    id: randomBytes(4).toString('hex'),
    title: String(title || 'New station').slice(0, 80),
    createdAt: now,
    updatedAt: now,
    busy: null,
    error: null,
    clarifier: { runsOn: null, model: null, effort: null, mock: null, log: [], state: null, done: false, engine: null, costUsd: 0 },
    spec: null,
    build: null,
    review: null,
    ledger: [],
  };
}

export class Store {
  constructor({ dir = BUILDS_DIR } = {}) {
    this.dir = dir;
    this.builds = new Map();
    mkdirSync(dir, { recursive: true });
    for (const id of readdirSync(dir)) {
      const file = path.join(dir, id, 'build.json');
      if (!ID.test(id) || !existsSync(file)) continue;
      try {
        const build = JSON.parse(readFileSync(file, 'utf8'));
        // A job can't survive a restart of the server: say so instead of showing it as running.
        if (build.busy) {
          build.error = `The agent server stopped while this was running (${build.busy.label}). Start it again.`;
          build.busy = null;
        }
        settleSimulation(build, 'the agent server stopped while it ran.');
        for (const stage of ['build', 'review']) {
          if (build[stage]?.status === 'running') {
            build[stage].status = 'stopped';
            build[stage].finishedAt ??= new Date().toISOString();
          }
        }
        this.builds.set(id, build);
      } catch { /* a broken file is left alone */ }
    }
  }

  list() {
    return [...this.builds.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  get(id) {
    return ID.test(String(id)) ? this.builds.get(id) ?? null : null;
  }

  add(build) {
    this.builds.set(build.id, build);
    this.save(build);
    return build;
  }

  folder(id) {
    return path.join(this.dir, id);
  }

  save(build) {
    build.updatedAt = new Date().toISOString();
    const folder = this.folder(build.id);
    mkdirSync(folder, { recursive: true });
    const file = path.join(folder, 'build.json');
    writeFileSync(`${file}.tmp`, `${JSON.stringify(build, null, 2)}\n`);
    renameSync(`${file}.tmp`, file);
  }

  remove(id) {
    this.builds.delete(id);
    rmSync(this.folder(id), { recursive: true, force: true });
  }
}

/** Server-sent events, per build and for the list. */
export class Hub {
  constructor() {
    this.clients = new Set();
  }

  attach(request, response, filter) {
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    response.write(': connected\n\n');
    const client = { response, filter };
    this.clients.add(client);
    const ping = setInterval(() => response.write(': ping\n\n'), 25_000);
    request.on('close', () => {
      clearInterval(ping);
      this.clients.delete(client);
    });
  }

  emit(event) {
    const data = `data: ${JSON.stringify(event)}\n\n`;
    this.clients.forEach((client) => {
      if (!client.filter || client.filter(event)) client.response.write(data);
    });
  }
}
