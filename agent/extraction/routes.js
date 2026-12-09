// /api/extract/*: the Spec extraction crew over HTTP. The Clarifier talks until the draft is complete,
// then the Spec writer writes the spec; changes are JSON Patch, with undo; Approve freezes it.
import { createClarifier } from './clarifier.js';
import { createSpecWriter } from './specWriter.js';
import { createSessionStore } from './session.js';
import { valueAt } from '../diff.js';
import { TRANSPORTS } from './brief.js';

/** What the page sees of a session (the draft's working fields stay inside). */
export function sessionView(s) {
  const brief = s.head >= 0 ? s.versions[s.head].brief : null;
  const doc = brief ?? s.draft;
  return {
    id: s.id,
    phase: s.phase,
    thread: s.thread,
    asked: s.asked,
    phrasedBy: s.phrasedBy,
    notes: s.notes,
    guesses: Object.entries(s.sources).filter(([, v]) => v.by === 'guess').map(([pointer, v]) => ({ pointer, value: valueAt(doc, pointer), why: v.why })),
    fromYou: Object.entries(s.sources).filter(([, v]) => v.by !== 'guess').map(([pointer, v]) => ({ pointer, by: v.by, said: v.said })),
    brief,
    transports: Object.entries(TRANSPORTS).map(([key, t]) => [key, t.label]),
    versions: s.versions.map((v, i) => ({ rev: v.rev, note: v.note, at: v.at, current: i === s.head, ops: v.ops.length })),
    canUndo: s.head > 0 && s.phase !== 'approved',
    canRedo: s.head < s.versions.length - 1 && s.phase !== 'approved',
    pending: s.pending ? { diff: s.pending.diff, message: s.pending.message } : null,
    approvedRev: s.approvedRev,
  };
}

export function extractionRoutes() {
  let store = null;
  const ctx = (env) => {
    store ??= createSessionStore(env.root);
    const llm = env.llm();
    return { clarifier: createClarifier({ llm }), writer: createSpecWriter({ llm }) };
  };
  const done = (s, extra = {}) => {
    store.save(s);
    return { session: sessionView(s), ...extra };
  };
  const afterClarify = (s, writer) => {
    if (s.phase === 'ready') writer.write(s);
  };
  const need = (body, ...keys) => {
    for (const k of keys) if (body?.[k] === undefined) throw Object.assign(new Error(`send "${k}"`), { status: 400 });
  };

  return [
    ['POST', '/api/extract/start', async (body, _q, env) => {
      need(body, 'message');
      const { clarifier, writer } = ctx(env);
      const s = store.create();
      const r = await clarifier.message(s, body.message);
      afterClarify(s, writer);
      return done(s, { reply: r.reply });
    }],
    ['GET', '/api/extract/session', (_b, q, env) => {
      ctx(env);
      return done(store.get(q.id));
    }],
    ['POST', '/api/extract/message', async (body, _q, env) => {
      need(body, 'id', 'message');
      const { clarifier, writer } = ctx(env);
      const s = store.get(body.id);
      if (s.phase === 'clarify') {
        const r = await clarifier.message(s, body.message);
        afterClarify(s, writer);
        return done(s, { reply: r.reply });
      }
      if (s.phase === 'approved') throw Object.assign(new Error('the spec is approved; start a new one to change it'), { status: 409 });
      const r = await writer.propose(s, body.message);
      return done(s, { reply: r.reply });
    }],
    ['POST', '/api/extract/answer', async (body, _q, env) => {
      need(body, 'id', 'answers');
      const { clarifier, writer } = ctx(env);
      const s = store.get(body.id);
      if (s.phase !== 'clarify') throw Object.assign(new Error('the questions are already answered'), { status: 409 });
      const r = await clarifier.answer(s, body.answers);
      afterClarify(s, writer);
      return done(s, { reply: r.reply });
    }],
    ['POST', '/api/extract/edit', (body, _q, env) => {
      need(body, 'id', 'path', 'value');
      const { writer } = ctx(env);
      const s = store.get(body.id);
      if (s.phase !== 'spec') throw Object.assign(new Error('only a written spec can be edited'), { status: 409 });
      writer.quickEdit(s, body.path, body.value);
      return done(s);
    }],
    ...['apply', 'discard', 'undo', 'redo', 'approve', 'reopen'].map((action) => ['POST', `/api/extract/${action}`, (body, _q, env) => {
      need(body, 'id');
      const { writer } = ctx(env);
      const s = store.get(body.id);
      ({ apply: writer.applyPending, discard: writer.discardPending, undo: writer.undo, redo: writer.redo, approve: writer.approve, reopen: writer.reopen })[action](s);
      return done(s);
    }]),
  ];
}
