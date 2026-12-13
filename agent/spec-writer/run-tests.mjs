#!/usr/bin/env node
/*
 * Runs the spec writer's fixed test cases (cases/*.json) and scores them (score.mjs). Each case
 * is a brief from the clarifier's own tests: the writer writes the spec, then the case's scripted
 * change requests are sent one by one (a change that passes its checks is accepted, as the user
 * would). Usually started through run-tests.sh, inside the sandbox.
 *
 *   node --import ./agent/spec-writer/register-json.mjs agent/spec-writer/run-tests.mjs
 *        --model sonnet [--effort medium] [--cases labelling,springs] [--concurrency 3] --out <folder>
 *
 * Output: <out>/<case>/ (record.json, spec.r1.json, spec.r2.json…) and <out>/results.json,
 * plus a table on stdout.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createClaudeCliEngine } from '../clarifier/engine-claude-cli.mjs';
import { existingStations, specWriterPrompt } from './prompt.mjs';
import { scoreCase } from './score.mjs';
import { SpecWriter } from './writer.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const { values } = parseArgs({
  options: {
    model: { type: 'string', default: 'sonnet' },
    effort: { type: 'string' },
    cases: { type: 'string' },
    concurrency: { type: 'string', default: '3' },
    out: { type: 'string' },
  },
});
if (!values.out) throw new Error('--out <folder> is required');
mkdirSync(values.out, { recursive: true });

const wanted = values.cases?.split(',');
const cases = readdirSync(`${HERE}cases`).filter((file) => file.endsWith('.json')).sort()
  .map((file) => JSON.parse(readFileSync(`${HERE}cases/${file}`, 'utf8')))
  .filter((testCase) => !wanted || wanted.includes(testCase.id));
const unknown = (wanted ?? []).filter((id) => !cases.some((testCase) => testCase.id === id));
if (unknown.length) {
  console.error(`run-tests: no case named ${unknown.join(', ')} (the ids inside cases/*.json, e.g. bearing-press)`);
  process.exit(1);
}
const system = specWriterPrompt();
const stations = existingStations();
const round = (value) => Math.round(value * 10000) / 10000;

/** One fresh conversation per call (the writer is stateless); the system prompt is cached. */
function caller() {
  return async (text) => createClaudeCliEngine({ model: values.model, system, schema: null, effort: values.effort, budgetUsd: 4, timeoutMs: 25 * 60_000 }).send(text);
}

let limitHit = false;

async function runCase(testCase) {
  const started = Date.now();
  const folder = `${values.out}/${testCase.id}`;
  mkdirSync(folder, { recursive: true });
  const say = (text) => process.stderr.write(`${testCase.id}: ${text}\n`);
  const writer = new SpecWriter({
    call: caller(),
    brief: testCase.brief,
    stations,
    onEvent: (event) => {
      if (event.type === 'call') say(`${event.purpose} ${Math.round(event.ms / 1000)} s, $${event.costUsd.toFixed(3)}`);
      if (event.type === 'repair') say(`checker: ${event.problems.length} problem(s), ${event.warnings.length} warning(s)`);
    },
  });
  const record = { id: testCase.id, model: values.model, effort: values.effort ?? null, error: null, write: null, spec: null, changes: [] };
  try {
    const written = await writer.write();
    record.write = { message: written.message, problems: written.problems, warnings: written.warnings, repairs: written.repairs };
    record.spec = structuredClone(writer.spec);
    writeFileSync(`${folder}/spec.r1.json`, `${JSON.stringify(writer.spec, null, 2)}\n`);
    for (const change of testCase.changes ?? []) {
      const result = await writer.propose(change.request);
      say(`change "${change.request.slice(0, 40)}…" → ${result.kind}, ${result.lines.length} line(s), ${result.problems.length} problem(s)`);
      const accepted = result.kind === 'changes' && result.problems.length === 0;
      // What the spec would be if the user accepted it (for the checks), then accept or drop it.
      const specAfter = writer.proposal ? structuredClone(writer.proposal.spec) : structuredClone(writer.spec);
      if (accepted) {
        writer.accept();
        writeFileSync(`${folder}/spec.r${writer.spec.meta.revision}.json`, `${JSON.stringify(writer.spec, null, 2)}\n`);
      } else {
        writer.reject();
      }
      record.changes.push({ change, result: { kind: result.kind, message: result.message, lines: result.lines, problems: result.problems, warnings: result.warnings ?? [], repairs: result.repairs ?? [], ignoredOwned: result.ignoredOwned ?? [] }, accepted, specAfter: { meta: specAfter.meta, equipment: specAfter.equipment.map(({ id, kind }) => ({ id, kind })), acceptance: specAfter.acceptance, assumptions: specAfter.assumptions } });
    }
  } catch (caught) {
    record.error = caught.message;
    if (/hit your .*limit|rate limit|usage limit/i.test(record.error)) limitHit = true;
    say(record.error);
  }
  record.minutes = Math.round((Date.now() - started) / 600) / 100;
  record.costUsd = round(writer.costUsd);
  record.calls = writer.log.map(({ purpose, costUsd, ms, chars, usage, parseError, recovered, reply }) => ({ purpose, costUsd, ms, chars, usage, parseError, recovered, message: reply?.message ?? null, kind: reply?.kind ?? null, patchLength: Array.isArray(reply?.patch) ? reply.patch.length : null }));
  writer.log.forEach((entry, i) => { if (entry.raw) writeFileSync(`${folder}/unreadable-reply-${i + 1}.txt`, entry.raw); });
  record.score = scoreCase(testCase, record);
  writeFileSync(`${folder}/record.json`, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

// A small pool: the calls wait on the API, not the CPU. A usage limit stops the cases not started.
const queue = [...cases];
const records = [];
await Promise.all(Array.from({ length: Math.max(1, Number(values.concurrency)) }, async () => {
  while (queue.length && !limitHit) records.push(await runCase(queue.shift()));
}));
if (limitHit) console.log(`Stopped by a usage limit; not run: ${queue.map((testCase) => testCase.id).join(', ') || 'none'}.`);
records.sort((a, b) => cases.findIndex((c) => c.id === a.id) - cases.findIndex((c) => c.id === b.id));

const rows = records.map((record) => ({
  case: record.id,
  passed: record.score.passed,
  failed: record.score.checks.filter((entry) => !entry.pass).map((entry) => `${entry.name}${entry.detail ? ` (${entry.detail})` : ''}`),
  repairs: record.write?.repairs.length ?? null,
  warnings: record.write?.warnings.length ?? null,
  assumptions: record.spec?.assumptions.length ?? null,
  equipment: record.spec?.equipment.length ?? null,
  steps: record.spec?.process.steps.length ?? null,
  briefNumbers: record.score.numbers ? `${record.score.numbers.found}/${record.score.numbers.total}` : null,
  costUsd: record.costUsd,
  minutes: record.minutes,
  error: record.error,
}));
const totals = {
  model: values.model,
  effort: values.effort ?? null,
  passed: rows.filter((row) => row.passed).length,
  cases: rows.length,
  costUsd: round(rows.reduce((sum, row) => sum + row.costUsd, 0)),
};
writeFileSync(`${values.out}/results.json`, `${JSON.stringify({ totals, rows }, null, 2)}\n`);
rows.forEach((row) => console.log(`${row.passed ? 'PASS' : 'FAIL'}  ${row.case.padEnd(15)} ${row.repairs} repairs, ${row.warnings} warnings left, ${row.assumptions} guesses, ${row.equipment} machines, ${row.steps} steps, brief numbers ${row.briefNumbers}, $${row.costUsd.toFixed(3)}, ${row.minutes} min${row.failed.length ? `\n      failed: ${row.failed.join('; ')}` : ''}${row.error ? `\n      error: ${row.error}` : ''}`));
console.log(`${totals.passed}/${totals.cases} passed on ${totals.model}; $${totals.costUsd}`);
