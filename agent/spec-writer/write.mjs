#!/usr/bin/env node
/*
 * Turn a clarifier brief into a spec, then change it in the terminal (D12, D35).
 *
 *   node --import ./agent/spec-writer/register-json.mjs agent/spec-writer/write.mjs
 *        --brief <brief.json> [--model sonnet|opus|haiku] [--effort …] [--out folder]
 *
 * The brief is the clarifier's brief.json (agent/clarifier/chat.sh writes one), or a test case
 * with a `brief` field. A clarifier brief covers a line (D40): a line of several stations is written
 * whole by the line spec writer (a line spec plus one station spec each, step 1.3), unless
 * --station <id> picks one of its stations alone. After the spec is written, type a change ("make it 10 s per carton") to
 * see its before/after and accept it or not; `approve` approves it; an empty line ends. Every
 * revision is saved to --out (default agent/spec-writer/runs/write-<time>/). Usually started
 * through write.sh, inside the sandbox.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isLineBrief, stationBrief } from '../clarifier/brief.mjs';
import { createClaudeCliEngine } from '../clarifier/engine-claude-cli.mjs';
import { LineSpecWriter } from './line-writer.mjs';
import { existingStations, lineSpecWriterPrompt, specWriterPrompt } from './prompt.mjs';
import { SpecWriter } from './writer.mjs';

const { values } = parseArgs({ options: { brief: { type: 'string' }, station: { type: 'string' }, model: { type: 'string', default: 'sonnet' }, effort: { type: 'string' }, out: { type: 'string' } } });
if (!values.brief) throw new Error('--brief <brief.json> is required');
const loaded = JSON.parse(readFileSync(values.brief, 'utf8'));
const given = loaded.brief ?? loaded;
const wholeLine = isLineBrief(given) && given.stations.length > 1 && !values.station;
const brief = wholeLine ? given : forOneStation(given, values.station);

/** The 17-topic station brief the spec writer reads, from a line brief (D40) or a station brief. */
function forOneStation(given, stationId) {
  if (!isLineBrief(given)) return given;
  const ids = given.stations.map((station) => station.id);
  const id = stationId ?? (ids.length === 1 ? ids[0] : null);
  if (!id) throw new Error(`This brief is a line of ${ids.length} stations; pick one with --station <id> (${ids.join(', ')}).`);
  return stationBrief(given, id);
}
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
const out = values.out ?? fileURLToPath(new URL(`./runs/write-${stamp}/`, import.meta.url));
mkdirSync(out, { recursive: true });

const callWith = (system) => (text) => createClaudeCliEngine({ model: values.model, system, schema: null, effort: values.effort, budgetUsd: 4, timeoutMs: 25 * 60_000 }).send(text);
const options = {
  call: callWith(specWriterPrompt()),
  brief,
  stations: existingStations(),
  onEvent: (event) => {
    if (event.type === 'station') console.log(`  writing ${event.code} ${event.name}…`);
    if (event.type === 'repair') console.log(`  (checker${event.code ? `, ${event.code}` : event.doc === 'line' ? ', line' : ''}: ${event.problems.length} problem(s), ${event.warnings.length} warning(s) sent back)`);
  },
};
const writer = wholeLine ? new LineSpecWriter({ ...options, callLine: callWith(lineSpecWriterPrompt()) }) : new SpecWriter(options);
/** The document(s) as they stand: the spec, or the line spec and every station spec of a line. */
const current = () => (wholeLine ? { line: writer.line, stations: writer.writers.map((station) => station.spec) } : writer.spec);
const revisionOf = () => (wholeLine ? writer.line : writer.spec).meta.revision;
const save = (name = `spec.r${revisionOf()}.json`) => {
  writeFileSync(`${out}/${name}`, `${JSON.stringify(current(), null, 2)}\n`);
  writeFileSync(`${out}/log.json`, `${JSON.stringify({ model: values.model, effort: values.effort ?? null, costUsd: writer.costUsd, history: writer.history.map(({ revision, request, lines }) => ({ revision, request, lines })), calls: writer.log.map(({ purpose, costUsd, ms, chars, parseError }) => ({ purpose, costUsd, ms, chars, parseError })) }, null, 2)}\n`);
};
const showProblems = () => {
  if (writer.problems.length) console.log(`\n  Still wrong (the spec can't be approved until these are fixed):\n${writer.problems.map((problem) => `   - ${problem}`).join('\n')}`);
  if (writer.warnings.length) console.log(`\n  Warnings:\n${writer.warnings.map((warning) => `   - ${warning}`).join('\n')}`);
};

console.log(`Spec writer (${values.model}): writing ${wholeLine ? `the line spec and ${brief.stations.length} station specs` : 'the spec'} for "${brief.station}"; this takes a few minutes…`);
const written = await writer.write();
save();
console.log(`\nspec writer › ${written.message}\n`);
const specs = wholeLine ? writer.writers.map((station) => station.spec) : [writer.spec];
if (wholeLine) console.log(`  Line ${writer.line.meta.name} (${writer.line.meta.id}), ${writer.line.layout.template}: ${writer.line.stations.map((station) => `${station.code} ${station.name} (${station.takes} → ${station.gives})`).join(', ')}`);
for (const spec of specs) {
  console.log(`  ${spec.meta.code} ${spec.meta.name} (${spec.meta.id}): ${spec.meta.summary}`);
  console.log(`    ${spec.equipment.length} machines, ${spec.products[0].parts.length} parts, ${spec.process.steps.length} steps, ${spec.acceptance.length} acceptance criteria.`);
}
const guesses = [...(wholeLine ? writer.line.assumptions : []), ...specs.flatMap((spec) => spec.assumptions)];
console.log(`\n  Things I guessed, please check:\n${guesses.map((assumption) => `   - ${assumption.text}`).join('\n')}`);
showProblems();
console.log(`\n  [$${writer.costUsd.toFixed(3)} · saved to ${out}]\n`);

const terminal = createInterface({ input: process.stdin, output: process.stdout });
for (;;) {
  let text;
  try {
    text = (await terminal.question('change › ')).trim();
  } catch {
    break; // Ctrl-D
  }
  if (!text) break;
  if (/^approve$/i.test(text)) {
    try {
      writer.approve();
      save('spec.approved.json');
      console.log(`Approved: revision ${revisionOf()}, every guess marked as checked. Saved as spec.approved.json.`);
      break;
    } catch (error) {
      console.log(`  ${error.message}`);
      continue;
    }
  }
  process.stdout.write('…\r');
  const result = await writer.propose(text);
  console.log(`\nspec writer › ${result.message}\n`);
  if (result.kind !== 'changes') continue;
  console.log(`  Before → after:\n${result.lines.map((line) => `   ${line}`).join('\n')}`);
  if (result.problems.length) console.log(`\n  This change leaves problems:\n${result.problems.map((problem) => `   - ${problem}`).join('\n')}`);
  const answer = (await terminal.question('\n  Apply this change? [y/N] ')).trim();
  if (/^y(es)?$/i.test(answer)) {
    writer.accept();
    save();
    console.log(`  Applied: revision ${revisionOf()}.`);
    showProblems();
  } else {
    writer.reject();
    console.log('  Not applied.');
  }
  console.log(`  [$${writer.costUsd.toFixed(3)}]\n`);
}
terminal.close();
console.log(`The spec and its revisions are in ${out}`);
