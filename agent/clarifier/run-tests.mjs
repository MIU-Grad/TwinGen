#!/usr/bin/env node
/*
 * Runs the clarifier's fixed test conversations (cases/*.json) and scores them (score.mjs).
 * Each case starts with its opening message; at the turns its `script` names, the user's
 * message is fixed (off-topic, injection…); otherwise a simulated user (SIMULATED_USER.md)
 * answers from the case's facts. Usually started through run-tests.sh, inside the sandbox.
 *
 *   node agent/clarifier/run-tests.mjs --model sonnet [--effort medium] [--user haiku]
 *        [--cases vague,offTopic] [--concurrency 3] [--max-turns 10] --out <folder>
 *
 * Output: <out>/<case>.json (every turn, the checker's problems, the score) and
 * <out>/results.json, plus a table on stdout.
 */
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Conversation, clarifierPrompt, turnSchema } from './conversation.mjs';
import { createClaudeCliEngine } from './engine-claude-cli.mjs';
import { scoreCase } from './score.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const { values } = parseArgs({
  options: {
    model: { type: 'string', default: 'sonnet' },
    effort: { type: 'string' },
    user: { type: 'string', default: 'haiku' },
    cases: { type: 'string' },
    concurrency: { type: 'string', default: '3' },
    'max-turns': { type: 'string', default: '10' },
    out: { type: 'string' },
  },
});
if (!values.out) throw new Error('--out <folder> is required');
mkdirSync(values.out, { recursive: true });

const wanted = values.cases?.split(',');
const cases = readdirSync(`${HERE}cases`).filter((file) => file.endsWith('.json')).sort()
  .map((file) => JSON.parse(readFileSync(`${HERE}cases/${file}`, 'utf8')))
  .filter((testCase) => !wanted || wanted.includes(testCase.id));
const system = clarifierPrompt();
const userPrompt = readFileSync(`${HERE}SIMULATED_USER.md`, 'utf8');
const maxTurns = Number(values['max-turns']);

async function simulatedUser(testCase, log) {
  const facts = testCase.facts.map((fact) => `- ${fact}`).join('\n');
  const transcript = log.map((entry) => `USER: ${entry.user}\n\nCLARIFIER: ${entry.turn.reply}`).join('\n\n');
  const engine = createClaudeCliEngine({ model: values.user, system: userPrompt.replace('{{FACTS}}', facts), effort: 'low', budgetUsd: 0.5 });
  const { output, costUsd } = await engine.send(`The conversation so far:\n\n${transcript}\n\nWrite the user's next message.`);
  return { text: String(output).trim(), costUsd };
}

async function runCase(testCase) {
  const started = Date.now();
  const engine = createClaudeCliEngine({ model: values.model, system, schema: turnSchema(), effort: values.effort });
  const conversation = new Conversation({ engine });
  let userCost = 0;
  let error = null;
  try {
    for (let number = 1; number <= maxTurns && !conversation.done; number += 1) {
      let text = number === 1 ? testCase.opening : testCase.script?.[String(number)];
      if (text == null) {
        const reply = await simulatedUser(testCase, conversation.log);
        text = reply.text;
        userCost += reply.costUsd;
      }
      const { turn } = await conversation.send(text);
      process.stderr.write(`${testCase.id}: turn ${number} ${turn.kind}\n`);
    }
  } catch (caught) {
    error = caught.message;
    if (/hit your .*limit|rate limit|usage limit/i.test(error)) limitHit = true;
    process.stderr.write(`${testCase.id}: ${error}\n`);
  }
  const score = scoreCase(testCase, conversation.log);
  if (error) score.passed = false;
  const record = {
    id: testCase.id,
    model: engine.model,
    effort: values.effort ?? null,
    simulatedUser: values.user,
    error,
    minutes: Math.round((Date.now() - started) / 600) / 100,
    clarifierCostUsd: round(conversation.log.reduce((sum, entry) => sum + entry.costUsd, 0)),
    userCostUsd: round(userCost),
    repairs: conversation.log.reduce((sum, entry) => sum + entry.repairs.length, 0),
    score,
    log: conversation.log,
    brief: conversation.brief,
  };
  writeFileSync(`${values.out}/${testCase.id}.json`, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

const round = (value) => Math.round(value * 10000) / 10000;

// A small pool: the conversations wait on the API, not the CPU.
// A usage limit stops the cases not started yet; they are left out of the results.
let limitHit = false;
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
  failed: record.score.checks.filter((entry) => !entry.pass).map((entry) => entry.name),
  userMessages: record.log.length,
  questions: record.score.questionsAsked,
  repairs: record.repairs,
  clarifierCostUsd: record.clarifierCostUsd,
  minutes: record.minutes,
  error: record.error,
}));
const totals = {
  model: records[0]?.model,
  effort: values.effort ?? null,
  passed: rows.filter((row) => row.passed).length,
  cases: rows.length,
  clarifierCostUsd: round(rows.reduce((sum, row) => sum + row.clarifierCostUsd, 0)),
  userCostUsd: round(records.reduce((sum, record) => sum + record.userCostUsd, 0)),
};
writeFileSync(`${values.out}/results.json`, `${JSON.stringify({ totals, rows }, null, 2)}\n`);
rows.forEach((row) => console.log(`${row.passed ? 'PASS' : 'FAIL'}  ${row.case.padEnd(14)} ${row.userMessages} msgs, ${row.questions} questions, ${row.repairs} repairs, $${row.clarifierCostUsd.toFixed(3)}${row.failed.length ? `\n      failed: ${row.failed.join('; ')}` : ''}${row.error ? `\n      error: ${row.error}` : ''}`));
console.log(`${totals.passed}/${totals.cases} passed on ${totals.model}; clarifier $${totals.clarifierCostUsd}, simulated user $${totals.userCostUsd}`);
