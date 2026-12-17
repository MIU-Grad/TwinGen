/*
 * A chat engine on Claude Code's command line (until step 12, on the user's subscription, D28).
 * Claude Code is used as a plain chat model: our own system prompt replaces its own, it has no
 * tools, no settings, no MCP servers and no slash commands, and each reply is held to a JSON
 * Schema. The session keeps the message history between calls (--session-id, then --resume).
 *
 *   const engine = createClaudeCliEngine({ model, system, schema });
 *   const { output, costUsd, ms } = await engine.send('text');
 *
 * `schema: null` gives plain text replies (`output` is the text).
 *
 * `resume` (from an earlier engine's snapshot()) continues that session, e.g. after the agent
 * server restarted: the same session id, and the running totals it had reached.
 *
 * `command` and `env` run another copy of Claude Code than the one on the PATH (the part editor
 * runs outside the sandbox); stop() ends the call that is running.
 *
 * `send(text, { mcp: { name, config } })` gives the model the tools of one MCP server of ours for
 * that call, and only those (the part editor's workbench, agent/editor/bench-server.mjs).
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const MODELS = { sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5', haiku: 'claude-haiku-5-5' };

export function createClaudeCliEngine({ model, system, schema = null, effort = null, budgetUsd = 2, timeoutMs = 180_000, cwd = null, resume = null, command = 'claude', env = process.env }) {
  const sessionId = resume?.sessionId ?? randomUUID();
  // An empty working folder: no CLAUDE.md or project settings to pick up.
  const folder = cwd ?? mkdtempSync(path.join(tmpdir(), 'clarifier-'));
  const systemFile = path.join(folder, `system-${sessionId}.md`);
  writeFileSync(systemFile, system);
  let started = resume?.started ?? false;
  // A resumed session reports its running totals (cost and tokens since the session began), so
  // each call returns the difference from the previous one.
  let totalCost = resume?.totalCost ?? 0;
  let totalUsage = resume?.totalUsage ?? {};
  let child = null;

  async function send(text, { mcp = null } = {}) {
    const mcpFile = path.join(folder, `mcp-${sessionId}.json`);
    if (mcp) writeFileSync(mcpFile, JSON.stringify(mcp.config));
    const args = [
      '-p', '--model', MODELS[model] ?? model,
      '--system-prompt-file', systemFile,
      '--tools', '',
      '--setting-sources', '',
      '--strict-mcp-config', '--disable-slash-commands',
      ...(mcp ? ['--mcp-config', mcpFile, '--allowedTools', `mcp__${mcp.name}`] : []),
      '--max-budget-usd', String(budgetUsd),
      '--output-format', 'json',
      ...(started ? ['--resume', sessionId] : ['--session-id', sessionId]),
      ...(schema ? ['--json-schema', JSON.stringify(schema)] : []),
      ...(effort ? ['--effort', effort] : []),
    ];
    const raw = await run(command, args, text, { cwd: folder, env, timeoutMs, onStart: (spawned) => { child = spawned; } });
    let result;
    try {
      result = JSON.parse(raw);
    } catch {
      throw new Error(`claude gave no JSON result: ${raw.slice(0, 300)}`);
    }
    if (result.is_error) throw new Error(`claude: ${result.subtype ?? 'error'} ${String(result.result ?? '').slice(0, 300)}`);
    started = true;
    const output = schema ? result.structured_output : result.result;
    if (schema && !output) throw new Error('claude returned no structured reply');
    const costUsd = (result.total_cost_usd ?? totalCost) - totalCost;
    totalCost = result.total_cost_usd ?? totalCost;
    const usage = difference(result.modelUsage ?? {}, totalUsage);
    totalUsage = result.modelUsage ?? totalUsage;
    return { output, costUsd, ms: result.duration_ms ?? 0, usage };
  }

  const snapshot = () => ({ sessionId, started, totalCost, totalUsage });
  return { send, stop: () => child?.kill('SIGTERM'), sessionId, snapshot, model: MODELS[model] ?? model };
}

/** Per model, the numeric fields of `now` minus those of `before` (token counts, cost). */
function difference(now, before) {
  return Object.fromEntries(Object.entries(now).map(([model, fields]) => [model, Object.fromEntries(Object.entries(fields)
    .filter(([, value]) => typeof value === 'number')
    .map(([key, value]) => [key, value - (before[model]?.[key] ?? 0)]))]));
}

/** Runs a command with `input` on its stdin; resolves with its stdout. */
function run(command, args, input, { cwd, env, timeoutMs, onStart }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    onStart(child);
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${command} timed out after ${timeoutMs / 1000} s`)); }, timeoutMs);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !stdout.trim()) reject(new Error(`${command} exited ${code}: ${stderr.slice(0, 500)}`));
      else resolve(stdout);
    });
    // Stopped or not started: 'close' or 'error' above says so.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}
