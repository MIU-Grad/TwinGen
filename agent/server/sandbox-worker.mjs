#!/usr/bin/env node
/*
 * Runs inside the sandbox (the pilot's image, network limited to api.anthropic.com, D28) for
 * one station build, and does only one thing: pass text to Claude Code used as a plain chat
 * model (agent/clarifier/engine-claude-cli.mjs) and pass the reply back. Everything that
 * decides (the clarifier's checklist rules, the spec checks, approval) stays outside, in the
 * agent server.
 *
 * One JSON object per line on stdin, one per line on stdout:
 *   { id, op: 'chat', key, engine: {…}, text }   a conversation that keeps its session (clarifier)
 *   { id, op: 'once', engine: {…}, text }         a fresh session for one call (spec writer, D35)
 *   → { id, ok: true, result: { output, costUsd, ms, usage }, snapshot } | { id, ok: false, error }
 *
 * engine: { model, system, schema, effort, budgetUsd, timeoutMs, resume }. A chat's working
 * folder is /out/engines/<key>, and /home/node/.claude is kept on the host, so a session
 * survives a restart of this container (resume carries its running totals).
 */
import { mkdirSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createClaudeCliEngine } from '../clarifier/engine-claude-cli.mjs';

const KEY = /^[a-z0-9-]{1,64}$/;
const engines = new Map();
let queue = Promise.resolve();

const reply = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

function engineFor(request) {
  const options = request.engine ?? {};
  if (request.op === 'once') return createClaudeCliEngine({ ...options, resume: null });
  if (!KEY.test(request.key ?? '')) throw new Error('bad engine key');
  if (!engines.has(request.key)) {
    const cwd = `/out/engines/${request.key}`;
    mkdirSync(cwd, { recursive: true });
    engines.set(request.key, createClaudeCliEngine({ ...options, cwd }));
  }
  return engines.get(request.key);
}

async function handle(request) {
  try {
    if (request.op !== 'chat' && request.op !== 'once') throw new Error(`unknown op "${request.op}"`);
    const engine = engineFor(request);
    const result = await engine.send(String(request.text ?? ''));
    reply({ id: request.id, ok: true, result, snapshot: engine.snapshot() });
  } catch (error) {
    reply({ id: request.id, ok: false, error: String(error?.message ?? error).slice(0, 2000) });
  }
}

createInterface({ input: process.stdin }).on('line', (line) => {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    reply({ id: null, ok: false, error: 'not JSON' });
    return;
  }
  // One call at a time: the sandbox has one core (D28).
  queue = queue.then(() => handle(request));
});

reply({ ready: true });
