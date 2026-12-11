#!/usr/bin/env node
/*
 * Talk to the clarifier in the terminal.
 *
 *   node agent/clarifier/chat.mjs [--model sonnet|opus|haiku] [--effort low|medium|high] [--out folder]
 *
 * Type your station description, answer its questions; an empty line or Ctrl-D ends early. The
 * record (every turn, the checker's problems, cost) and the final brief go to --out (default
 * agent/clarifier/runs/chat-<time>/). Usually started through chat.sh, inside the sandbox.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Conversation, clarifierPrompt, turnSchema } from './conversation.mjs';
import { createClaudeCliEngine } from './engine-claude-cli.mjs';

const { values } = parseArgs({ options: { model: { type: 'string', default: 'sonnet' }, effort: { type: 'string' }, out: { type: 'string' } } });
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
const out = values.out ?? fileURLToPath(new URL(`./runs/chat-${stamp}/`, import.meta.url));
mkdirSync(out, { recursive: true });

const engine = createClaudeCliEngine({ model: values.model, system: clarifierPrompt(), schema: turnSchema(), effort: values.effort });
const conversation = new Conversation({ engine });
const terminal = createInterface({ input: process.stdin, output: process.stdout });
const save = () => {
  writeFileSync(`${out}/conversation.json`, `${JSON.stringify({ model: engine.model, effort: values.effort ?? null, log: conversation.log }, null, 2)}\n`);
  if (conversation.brief) writeFileSync(`${out}/brief.json`, `${JSON.stringify(conversation.brief, null, 2)}\n`);
};

console.log(`Clarifier (${engine.model}). Describe the station you want; an empty line ends.\n`);
let cost = 0;
while (!conversation.done) {
  let text;
  try {
    text = (await terminal.question('you › ')).trim();
  } catch {
    break; // Ctrl-D
  }
  if (!text) break;
  process.stdout.write('…\r');
  const { turn, problems, repairs, costUsd } = await conversation.send(text);
  cost += costUsd;
  console.log(`\nclarifier › ${turn.reply}\n`);
  if (repairs.length) console.log(`  (checker: ${repairs.length} repair${repairs.length > 1 ? 's' : ''}${problems.length ? `, still ${problems.length} problem(s)` : ''})`);
  const open = conversation.brief.topics.filter((topic) => topic.source === 'open').length;
  console.log(`  [${turn.kind} · ${open} topic(s) open · ${conversation.state.questionsAsked} new questions so far · $${cost.toFixed(3)}]\n`);
  save();
}
terminal.close();
save();
console.log(conversation.done ? `Done. The brief is in ${out}brief.json` : `Stopped. The record is in ${out}`);
