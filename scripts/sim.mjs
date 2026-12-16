// Runs a generated line's SimPy model (simulation crew, #47; sim/README.md).
//
//   npm run sim -- <line> [options]          e.g. npm run sim -- toy-car-line-sonnet --seed 3
//   npm run test:sim                         the twinsim tests (pytest in sim/)
//
// It builds the line's params.json fresh from line.json and the stations' approved specs
// (agent/sim/params.mjs), writes it to sim/out/<line>/params.json, runs the line's model
// (sim/models/<line>/model.py) with twinsim, prints the KPI table and keeps the twinlog in
// sim/out/<line>/<scenario>-seed<seed>.log.json (sim/out/ is git-ignored).
//
// Options (passed on to twinsim.run):
//   --seed 7  --scenario base  --set /json/pointer=value (repeatable)
//   --no-variability  --no-breakdowns  --no-scrap  --json
// Of its own:
//   --write-params    also writes the fresh params.json beside the model (sim/models/<line>/),
//                     the copy the tests and the committed sample log use
//   --sample          also writes the log to sim/models/<line>/sample.log.json (the 3D player's
//                     test fixture)
//
// Python: sim/.venv (python3 -m venv sim/.venv && sim/.venv/bin/pip install -r sim/requirements.txt),
// else python3 on the PATH.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIM = path.join(REPO, 'sim');

export function pythonPath() {
  const candidates = process.platform === 'win32'
    ? [path.join(SIM, '.venv', 'Scripts', 'python.exe')]
    : [path.join(SIM, '.venv', 'bin', 'python')];
  return candidates.find((file) => existsSync(file)) ?? (process.platform === 'win32' ? 'python' : 'python3');
}

function fail(message) {
  console.error(`sim: ${message}`);
  process.exit(1);
}

function parse(argv) {
  const options = { line: null, seed: 7, scenario: 'base', pass: [], writeParams: false, sample: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--seed') options.seed = Number(argv[++i]);
    else if (arg === '--scenario') options.scenario = argv[++i];
    else if (arg === '--set') options.pass.push('--set', argv[++i]);
    else if (['--no-variability', '--no-breakdowns', '--no-scrap', '--json'].includes(arg)) options.pass.push(arg);
    else if (arg === '--write-params') options.writeParams = true;
    else if (arg === '--sample') options.sample = true;
    else if (arg === '--pytest') options.pytest = true;
    else if (!arg.startsWith('--') && !options.line) options.line = arg;
    else fail(`unknown option '${arg}'`);
  }
  if (!Number.isInteger(options.seed)) fail('--seed needs a whole number');
  if (!/^[a-z0-9_-]+$/i.test(options.scenario)) fail('--scenario: letters, digits, - and _ only');
  return options;
}

async function main() {
  const options = parse(process.argv.slice(2));
  const python = pythonPath();

  if (options.pytest) {
    const result = spawnSync(python, ['-m', 'pytest', '-q'], { cwd: SIM, stdio: 'inherit' });
    process.exit(result.status ?? 1);
  }
  if (!options.line) fail('name a line, e.g. npm run sim -- toy-car-line-sonnet');

  const { lineParams } = await import('../agent/sim/params.mjs');
  const params = lineParams(options.line);
  const modelDir = path.join(SIM, 'models', options.line);
  const model = path.join(modelDir, 'model.py');
  if (!existsSync(model)) fail(`no model for ${options.line}: expected ${path.relative(REPO, model)}`);

  const outDir = path.join(SIM, 'out', options.line);
  mkdirSync(outDir, { recursive: true });
  const text = `${JSON.stringify(params, null, 2)}\n`;
  const paramsFile = path.join(outDir, 'params.json');
  writeFileSync(paramsFile, text);

  // The copy beside the model is what the tests and the sample log use: say when it is behind the specs.
  const kept = path.join(modelDir, 'params.json');
  if (options.writeParams) {
    writeFileSync(kept, text);
    console.error(`sim: wrote ${path.relative(REPO, kept)}`);
  } else if (existsSync(kept) && readFileSync(kept, 'utf8') !== text) {
    console.error(`sim: ${path.relative(REPO, kept)} differs from the line's specs now; run again with --write-params to update it.`);
  }

  const log = path.join(outDir, `${options.scenario}-seed${options.seed}.log.json`);
  const args = [path.join(SIM, 'run.py'), model, paramsFile, '--seed', String(options.seed), '--scenario', options.scenario, '--out', log, ...options.pass];
  const result = spawnSync(python, args, { cwd: REPO, stdio: 'inherit' });
  if (result.error) fail(`could not start ${python}: ${result.error.message}. Set up sim/.venv (sim/README.md).`);
  if (result.status !== 0) process.exit(result.status ?? 1);
  if (options.sample) {
    const sample = path.join(modelDir, 'sample.log.json');
    writeFileSync(sample, readFileSync(log));
    console.error(`sim: wrote ${path.relative(REPO, sample)}`);
  }
}

main().catch((error) => fail(error.message));
