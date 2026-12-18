// The simulation from the terminal (simulation crew, #47; sim/README.md).
//
//   npm run sim -- <line> [options]          run the line's SimPy model and print its KPIs
//   npm run test:sim                         the twinsim tests (pytest in sim/)
//
// A run builds the line's params.json fresh from line.json and the stations' approved specs
// (agent/sim/params.mjs), writes it to sim/out/<line>/params.json, runs the line's model.py,
// prints the KPI table and keeps the log in sim/out/<line>/<scenario>-seed<seed>.log.json
// (sim/out/ is git-ignored). The line's model: sim/models/<line>/ (the team's), else
// src/station/generated/<line>/sim/ (the one the simulation crew wrote and the validator accepted).
//
// Run options (passed on to twinsim.run):
//   --seed 7  --scenario base  --set /json/pointer=value (repeatable)
//   --no-variability  --no-breakdowns  --no-scrap  --json
//   --shift           run one shift (params.json's operations) and print its industrial KPIs
// Experiments (sim/twinsim/experiment.py; sim/KPIS.md):
//   --runs 30         instead of one run: the base case over 30 shifts with 95 % ranges, the cost
//                     of breakdowns, and the scenarios below; results in sim/out/<line>/results.json
//   --compare <id>    also an investment from params.json's economics (repeatable; 'all')
//   --what-if 'name={"/pointer": value}'    also a scenario of your own (repeatable)
// Keeping files beside the model (sim/models/<line>/, committed):
//   --write-params    the fresh params.json (the copy the tests and the fixtures use)
//   --keep <name>     the run's log as <name>.log.json (--sample is --keep sample)
// The 3D line (Node, no browser: src/sim/headless.js):
//   --record-3d       instead of a SimPy run: run the 3D line headless with every unit good and
//                     keep what it did as twin-nominal.log.json (the validator compares with it)
//   --twin-out <file> with --record-3d: write the 3D run there instead (the agent server's build
//                     folder); the line needs no model yet
//   --play            after the SimPy run, play its log on the 3D line headless and report how
//                     closely the 3D line kept to it
// The Sim validator (agent/sim/validator.mjs):
//   --validate        instead of a run: lint the model, run it five times, check every log and
//                     compare its nominal run with twin-nominal.log.json
//   --sandbox         run Python in the no-network sandbox image instead of sim/.venv
//
// Python: sim/.venv (python3 -m venv sim/.venv && sim/.venv/bin/pip install -r sim/requirements.txt),
// else python3 on the PATH.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIM = path.join(REPO, 'sim');
const NAME = /^[a-z0-9_-]+$/i;

function fail(message) {
  console.error(`sim: ${message}`);
  process.exit(1);
}

function parse(argv) {
  const options = { line: null, seed: 7, scenario: 'base', pass: [], writeParams: false, keep: null, mode: 'local', runs: null, experiment: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--seed') options.seed = Number(argv[++i]);
    else if (arg === '--scenario') options.scenario = argv[++i];
    else if (arg === '--set') options.pass.push('--set', argv[++i]);
    else if (['--no-variability', '--no-breakdowns', '--no-scrap', '--json', '--shift'].includes(arg)) options.pass.push(arg);
    else if (arg === '--runs') options.runs = Number(argv[++i]);
    else if (arg === '--compare') options.experiment.push('--compare', argv[++i]);
    else if (arg === '--what-if') options.experiment.push('--scenario', argv[++i]);
    else if (arg === '--write-params') options.writeParams = true;
    else if (arg === '--sample') options.keep = 'sample';
    else if (arg === '--keep') options.keep = argv[++i];
    else if (arg === '--record-3d') options.record = true;
    else if (arg === '--twin-out') options.twinOut = path.resolve(argv[++i]);
    else if (arg === '--play') options.play = true;
    else if (arg === '--validate') options.validate = true;
    else if (arg === '--sandbox') options.mode = 'sandbox';
    else if (arg === '--pytest') options.pytest = true;
    else if (!arg.startsWith('--') && !options.line) options.line = arg;
    else fail(`unknown option '${arg}'`);
  }
  if (!Number.isInteger(options.seed)) fail('--seed needs a whole number');
  if (options.runs !== null && !(Number.isInteger(options.runs) && options.runs >= 2)) fail('--runs needs a whole number of at least 2');
  if (options.experiment.length && options.runs === null) options.runs = 30;
  if (!NAME.test(options.scenario)) fail('--scenario: letters, digits, - and _ only');
  if (options.keep !== null && !NAME.test(options.keep)) fail('--keep: letters, digits, - and _ only');
  return options;
}

const rel = (file) => path.relative(REPO, file);
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** Writes the 3D line's nominal run (every unit good) beside the model, with its summary. */
async function record3d(line, params, file, python) {
  const { openLine, runLine } = await import('../src/sim/headless.js');
  const started = Date.now();
  const scene = await openLine(line);
  const run = runLine(scene, { params, rejects: false });
  if (!run.finished) fail(`the 3D line did not finish its run of ${params.runSize} in ${params.horizon} s`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(run.log, null, 1)}\n`);
  const summary = spawnSync(python, [path.join(SIM, 'summarize.py'), file], { stdio: 'inherit' });
  if (summary.status !== 0) fail('sim/summarize.py failed');
  const log = readJson(file);
  console.log(`3D run of ${log.name}: ${log.events.length} events, makespan ${log.summary.makespan} s, ${log.summary.exited} out (${Date.now() - started} ms)`);
  console.error(`sim: wrote ${rel(file)}`);
}

/** Plays a SimPy log on the 3D line headless and reports how closely it kept to it. */
async function play(line, params, log) {
  const { openLine, runLine } = await import('../src/sim/headless.js');
  const scene = await openLine(line);
  const run = runLine(scene, { params, play: log });
  const kinds = ['arrive', 'leave', 'exit', 'reject'];
  const key = (event) => `${event.kind}:${event.station}:${event.unit}`;
  const simTimes = new Map(log.events.filter((event) => kinds.includes(event.kind)).map((event) => [key(event), event.t]));
  let worst = 0;
  let missing = 0;
  run.log.events.filter((event) => kinds.includes(event.kind)).forEach((event) => {
    const t = simTimes.get(key(event));
    if (t === undefined) missing += 1;
    else worst = Math.max(worst, Math.abs(event.t - t));
  });
  console.log(`\nplayed on the 3D line: finished ${run.finished} at ${run.seconds.toFixed(2)} s (SimPy ${log.summary.makespan} s)`);
  console.log(`hand-overs off by at most ${worst.toFixed(3)} s; ${missing} not in the SimPy log; most behind ${run.lateness.max.toFixed(3)} s`);
  run.problems.forEach((message) => console.log(`problem: ${message}`));
}

async function validate(line, params, modelDir, mode) {
  const { validateModel } = await import('../agent/sim/validator.mjs');
  const twinFile = path.join(modelDir, 'twin-nominal.log.json');
  const twinLog = existsSync(twinFile) ? readJson(twinFile) : null;
  const result = await validateModel({ modelPath: path.join(modelDir, 'model.py'), params, twinLog, mode });
  console.log(`Sim validator · ${line} · ${mode} · ${result.ok ? 'PASSED' : 'FAILED'}`);
  Object.entries(result.runs).forEach(([name, summary]) => console.log(`  run ${name.padEnd(13)} finished ${summary.finished}, makespan ${summary.makespan} s, ${summary.exited} out, ${summary.rejected} rejected`));
  if (result.conformance) {
    console.log('  SimPy (nominal) vs 3D:');
    result.conformance.forEach((row) => console.log(`    ${row.ok ? 'ok ' : 'BAD'} ${row.measure.padEnd(44)} ${String(row.simpy).padStart(9)} ${String(row.twin).padStart(9)}`));
  }
  result.problems.forEach((item) => console.log(`  problem [${item.check}] ${item.where}: ${item.message}`));
  result.warnings.forEach((item) => console.log(`  warning [${item.check}] ${item.where}: ${item.message}`));
  if (!result.ok) process.exitCode = 1;
}

/** Scenarios × shifts with their KPIs' ranges (sim/twinsim/experiment.py), kept as results.json. */
function runExperiment(options, model, paramsFile, outDir, python) {
  const out = path.join(outDir, 'results.json');
  const sets = options.pass.flatMap((arg, i, all) => (arg === '--set' ? ['--set', all[i + 1]] : []));
  const json = options.pass.includes('--json') ? ['--json'] : [];
  const args = [path.join(SIM, 'experiment.py'), model, paramsFile, '--runs', String(options.runs), '--out', out, ...options.experiment, ...sets, ...json];
  const result = spawnSync(python, args, { cwd: REPO, stdio: 'inherit' });
  if (result.error) fail(`could not start ${python}: ${result.error.message}. Set up sim/.venv (sim/README.md).`);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/** The line's model folder: the team's in sim/models/, else the simulation crew's beside the line. */
function modelDirOf(line) {
  const team = path.join(SIM, 'models', line);
  const crew = path.join(REPO, 'src/station/generated', line, 'sim');
  return existsSync(path.join(team, 'model.py')) || !existsSync(path.join(crew, 'model.py')) ? team : crew;
}

async function main() {
  const options = parse(process.argv.slice(2));
  const { pythonPath } = await import('../agent/sim/python.mjs');
  const python = pythonPath();

  if (options.pytest) {
    const result = spawnSync(python, ['-m', 'pytest', '-q'], { cwd: SIM, stdio: 'inherit' });
    process.exit(result.status ?? 1);
  }
  if (!options.line) fail('name a line, e.g. npm run sim -- toy-car-line-sonnet');

  const { lineParams } = await import('../agent/sim/params.mjs');
  const params = lineParams(options.line);
  const modelDir = modelDirOf(options.line);
  const model = path.join(modelDir, 'model.py');
  if (options.record && options.twinOut) return record3d(options.line, params, options.twinOut, python);
  if (!existsSync(model)) fail(`no model for ${options.line}: expected sim/models/${options.line}/model.py or src/station/generated/${options.line}/sim/model.py`);

  const outDir = path.join(SIM, 'out', options.line);
  mkdirSync(outDir, { recursive: true });
  const text = `${JSON.stringify(params, null, 2)}\n`;
  const paramsFile = path.join(outDir, 'params.json');
  writeFileSync(paramsFile, text);

  // The copy beside the model is what the tests and the fixtures use: say when it is behind the specs.
  const kept = path.join(modelDir, 'params.json');
  if (options.writeParams) {
    writeFileSync(kept, text);
    console.error(`sim: wrote ${rel(kept)}`);
  } else if (existsSync(kept) && readFileSync(kept, 'utf8') !== text) {
    console.error(`sim: ${rel(kept)} differs from the line's specs now; run again with --write-params to update it.`);
  }

  if (options.record) return record3d(options.line, params, path.join(modelDir, 'twin-nominal.log.json'), python);
  if (options.validate) return validate(options.line, params, modelDir, options.mode);
  if (options.runs !== null) return runExperiment(options, model, paramsFile, outDir, python);

  const log = path.join(outDir, `${options.scenario}-seed${options.seed}.log.json`);
  const args = [path.join(SIM, 'run.py'), model, paramsFile, '--seed', String(options.seed), '--scenario', options.scenario, '--out', log, ...options.pass];
  const result = spawnSync(python, args, { cwd: REPO, stdio: 'inherit' });
  if (result.error) fail(`could not start ${python}: ${result.error.message}. Set up sim/.venv (sim/README.md).`);
  if (result.status !== 0) process.exit(result.status ?? 1);
  if (options.keep) {
    const file = path.join(modelDir, `${options.keep}.log.json`);
    writeFileSync(file, readFileSync(log));
    console.error(`sim: wrote ${rel(file)}`);
  }
  if (options.play) await play(options.line, params, readJson(log));
}

main().catch((error) => fail(error.stack ?? error.message));
