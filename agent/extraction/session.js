// Spec extraction sessions: one per new station or line, kept in memory and saved under
// .agent-cache/extraction/<id>.json, so a reload of the dev server picks them up again.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { emptyBrief } from './brief.js';

const ID = /^[a-f0-9]{12}$/;

export function newSession() {
  return {
    id: randomUUID().replace(/-/g, '').slice(0, 12),
    createdAt: new Date().toISOString(),
    phase: 'clarify', // clarify → spec → approved
    draft: emptyBrief(),
    sources: {}, // pointer → { by: 'you' | 'default' | 'guess', said?, why? }
    asked: [],
    thread: [],
    notes: [],
    phrasedBy: null,
    versions: [],
    head: -1,
    pending: null,
    approvedRev: null,
  };
}

export function createSessionStore(root) {
  const dir = join(root, '.agent-cache', 'extraction');
  const live = new Map();
  return {
    create() {
      const s = newSession();
      live.set(s.id, s);
      return s;
    },
    get(id) {
      if (!ID.test(String(id))) throw Object.assign(new Error('no such session'), { status: 404 });
      if (live.has(id)) return live.get(id);
      const path = join(dir, `${id}.json`);
      if (!existsSync(path)) throw Object.assign(new Error('no such session'), { status: 404 });
      const s = JSON.parse(readFileSync(path, 'utf8'));
      live.set(id, s);
      return s;
    },
    save(s) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${s.id}.json.tmp`), `${JSON.stringify(s, null, 2)}\n`);
      renameSync(join(dir, `${s.id}.json.tmp`), join(dir, `${s.id}.json`));
    },
  };
}
