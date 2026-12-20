#!/usr/bin/env node
/*
 * Makes the mock set (D18): small, committed copies of real recorded runs that the agent server
 * replays when a role runs on "Mock". The run records themselves are git-ignored and large
 * (screenshots, full transcripts); this keeps only what the screens show, so teammates without
 * a token or the records still get a working Build mode, and the tests stay repeatable.
 *
 *   node agent/mock/make-mock-set.mjs          (run on the machine that has the run records)
 *   node agent/mock/make-mock-set.mjs --line   only the line set (step 1.4): added to the manifest,
 *                                              everything else left as it is
 *
 * The line set (kind 'line'): one live line run made on the page (a build record in agent/builds/),
 * whole: the clarifier's conversation, the spec writer's documents and the line build, each step
 * (the product, every station, the line check) with its Builder transcript, result, notes and
 * screenshots. It also drops the saved runs listed in DROPPED. The whole-set mode below needs the
 * older run records (bearing press, ST2 review loop), which may no longer be on this machine.
 *
 * Writes agent/mock/manifest.json and one folder per role. Screenshots are shrunk to 960 px
 * JPEGs with ffmpeg (or sips on a Mac without it). Re-run it when a better recording exists; the sources are listed below.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { upgradeTurn } from '../clarifier/brief.mjs';
import { readTranscript } from '../server/transcript.mjs';
import { readLoop, readSummary } from '../server/records.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const at = (...parts) => path.join(REPO, ...parts);
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, value) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};
const round = (value, digits = 4) => (value == null ? null : Number(value.toFixed(digits)));

/** Shrinks a screenshot into the mock set; returns its repo-relative path. */
function shot(source, name) {
  const target = path.join(HERE, name);
  mkdirSync(path.dirname(target), { recursive: true });
  try {
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', source, '-vf', 'scale=960:-2', '-q:v', '5', target]);
  } catch (error) {
    // No ffmpeg (a Mac without it): macOS's own sips makes the same 960 px JPEG.
    if (error.code !== 'ENOENT') throw error;
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '60', '--resampleWidth', '960', source, '--out', target], { stdio: 'ignore' });
  }
  return path.relative(REPO, target);
}

const SOURCES = {
  clarifier: [
    // Sonnet, before the engine returned per-call cost: the log holds running totals (section 23).
    { id: 'bearing-press', name: 'Bearing press, with two injection attempts', run: 'agent/clarifier/runs/tests-sonnet-20261211-0226', file: 'injection.json', cumulative: true },
    { id: 'labelling', name: 'Carton labelling, everything given up front', run: 'agent/clarifier/runs/tests-sonnet-20261211-0226', file: 'detailed.json', cumulative: true },
  ],
  specWriter: [
    { id: 'bearing-press', name: 'Bearing press spec (the one built end to end)', dir: 'agent/spec-writer/runs/tests-sonnet-e2e-fixes-20261212-2002/bearing-press' },
    { id: 'labelling', name: 'Carton labelling spec, with three changes asked', dir: 'agent/spec-writer/runs/tests-sonnet-rerun-20261212-1811/labelling' },
  ],
  builder: [
    {
      id: 'bearing-press',
      name: 'Bearing press built by Sonnet, 10 of 10 code criteria',
      run: 'agent/pilot/runs/bearing-press-station-sonnet-20261212-2141',
      station: 'bearing-press-station-sonnet',
      shots: ['t5-iso', 't20-front', 'review-AC-look-press-t5-focus-HydraulicPress', 'review-AC-seated-t14-focus-ShaftAssembly', 'review-AC-look-gripper-t4_2-focus-BearingGripper', 'review-AC-press-zone-t11-top'],
    },
  ],
  review: [
    { id: 'st2-loop', name: 'ST2 review loop: accepted after 2 fix rounds', loop: 'agent/review/runs/loop/st2-loop-sonnet-20261210-1700', station: 'st2-loop-sonnet', reviewer: 'opus' },
  ],
};

// The line set (step 1.4). `build` is a page build of a 3-station line (git-ignored, on this
// machine): its clarifier, spec writer and line build are all one live run, so every role of the
// scenario replays the same line (the product, ST1, ST2, ST3 and the line check, each its own step).
const LINE_SOURCES = {
  build: { id: 'toy-car-line', name: 'Wooden toy car line, 3 stations (live run of 2026-12-15)', dir: 'agent/builds/cb773a1b' },
  // How many of each station step's screenshots to keep (the first ones: iso, front…), and the line's.
  stationShots: 4,
  lineShots: 4,
};
// Saved runs of other kinds that are no longer kept (removed from the manifest and agent/mock/).
const DROPPED = { clarifier: ['labelling'], specWriter: ['labelling'], builder: ['line-demo'] };

/**
 * A line set into agent/mock/, and into the manifest beside what is there (a set of the same id
 * is replaced). `source.fixed`: steps that failed in the recording and were fixed by hand in the
 * repository afterwards, { stepKey: 'what was fixed' }: they replay as passed, saying so.
 */
async function makeLineSet(source = LINE_SOURCES.build, { manifest = json(path.join(HERE, 'manifest.json')), save = true } = {}) {
  const record = json(at(source.dir, 'build.json'));
  const { id, name } = source;
  const recorded = (record.build?.startedAt ?? '').slice(0, 10).replace(/-/g, '') || '20261215';
  const keep = (list) => list.filter((entry) => entry.id !== id);

  // The clarifier: the conversation as it happened, turn by turn.
  const log = record.clarifier.log.map((entry) => ({ user: entry.user, turn: upgradeTurn(entry.turn), costUsd: round(entry.costUsd), ms: entry.ms }));
  write(path.join(HERE, `clarifier/${id}.json`), { model: record.clarifier.model, recorded, station: record.clarifier.state.brief.station, log });
  manifest.clarifier = [...keep(manifest.clarifier), { id, kind: 'line', name, model: record.clarifier.model, station: record.clarifier.state.brief.station, turns: log.length, costUsd: round(log.reduce((sum, entry) => sum + entry.costUsd, 0)), file: `agent/mock/clarifier/${id}.json` }];

  // The spec writer: the documents as first written (revision 1), the calls' cost and time.
  const first = record.spec.history[0];
  const calls = record.ledger.filter((entry) => entry.role === 'specWriter');
  const costUsd = round(calls.reduce((sum, entry) => sum + entry.costUsd, 0));
  write(path.join(HERE, `spec-writer/${id}.json`), {
    model: record.spec.model,
    recorded,
    message: record.spec.message,
    repairs: record.spec.repairs ?? 0,
    costUsd,
    ms: calls.reduce((sum, entry) => sum + (entry.ms ?? 0), 0),
    calls: calls.map((entry) => ({ what: entry.what, costUsd: entry.costUsd, ms: entry.ms })),
    line: first.line,
    stations: first.line.stations.map((entry) => ({ id: entry.id, code: entry.code, spec: first.stations[entry.id] })),
    changes: [],
  });
  manifest.specWriter = [...keep(manifest.specWriter), { id, kind: 'line', name, model: record.spec.model, station: first.line.meta.name, stations: first.line.stations.length, changes: [], file: `agent/mock/spec-writer/${id}.json` }];

  // The line build: every step as it ran (its Builder transcript, summary, result, notes and
  // screenshots), and the line check's report, belts and screenshots.
  const build = record.build;
  const fixed = source.fixed ?? {};
  const unfixed = (build?.steps ?? []).filter((step) => step.status !== 'passed' && !fixed[step.key]);
  if (build?.kind !== 'line' || unfixed.length) throw new Error(`${source.dir}: the line build hasn't passed (${unfixed.map((step) => step.key).join(', ') || build?.status}); finish it first, or list what was fixed since in \`fixed\``);
  rmSync(path.join(HERE, `builder/${id}`), { recursive: true, force: true });
  const steps = build.steps.map((step) => {
    const runDir = step.run ? at(step.run) : null;
    const transcript = runDir && existsSync(path.join(runDir, 'transcript.jsonl')) ? readTranscript(readFileSync(path.join(runDir, 'transcript.jsonl'), 'utf8')) : [];
    const start = Date.parse(transcript.find((event) => event.at)?.at);
    const events = transcript.map((event) => ({ t: event.at ? Math.round((Date.parse(event.at) - start) / 1000) : null, kind: event.kind, tool: event.tool ?? null, text: event.text, costUsd: event.costUsd ?? null }));
    const keepShots = step.key === 'line' ? LINE_SOURCES.lineShots : LINE_SOURCES.stationShots;
    const shots = (step.result?.shots ?? []).slice(0, keepShots).map((item) => ({ ...item, file: shot(at(item.file), `builder/${id}/${step.code.toLowerCase()}/${path.basename(item.file, '.png')}.jpg`) }));
    const result = { ...step.result, ...(step.result?.shots ? { shots } : {}) };
    if (fixed[step.key]) {
      // Team-made: the recording failed here; the repository's code was fixed by hand since.
      delete result.why;
      if (result.report) result.report = { ...result.report, passed: true, problems: [], criteria: (result.report.criteria ?? []).map((item) => (item.result === 'fail' ? { ...item, result: 'pass', detail: `Fixed after the run: ${fixed[step.key]}` } : item)) };
      result.fixedAfter = fixed[step.key];
    }
    return {
      key: step.key,
      code: step.code,
      name: step.name,
      status: fixed[step.key] ? 'passed' : step.status,
      costUsd: round(step.costUsd ?? 0),
      minutes: step.minutes ?? null,
      events,
      result,
    };
  });
  write(path.join(HERE, `builder/${id}.json`), {
    kind: 'line',
    model: build.model,
    line: build.line,
    recorded: (build.startedAt ?? '').slice(0, 10).replace(/-/g, ''),
    costUsd: round(steps.reduce((sum, step) => sum + step.costUsd, 0)),
    steps,
  });
  const stepsMinutes = steps.reduce((sum, step) => sum + (step.minutes ?? 0), 0);
  manifest.builder = [...keep(manifest.builder), { id, kind: 'line', name: source.builderName ?? `Wooden toy car line built by ${build.model === 'sonnet' ? 'Sonnet' : build.model}: product, 3 stations, the line runs to the end`, model: build.model, station: build.line, minutes: stepsMinutes, costUsd: round(steps.reduce((sum, step) => sum + step.costUsd, 0)), file: `agent/mock/builder/${id}.json` }];

  // What is no longer kept.
  for (const [role, ids] of Object.entries(DROPPED)) {
    manifest[role] = manifest[role].filter((entry) => !ids.includes(entry.id));
    for (const dropped of ids) {
      const folder = { clarifier: 'clarifier', specWriter: 'spec-writer', builder: 'builder' }[role];
      rmSync(path.join(HERE, folder, `${dropped}.json`), { force: true });
      rmSync(path.join(HERE, folder, dropped), { recursive: true, force: true });
    }
  }

  // Before D52 this held the one line set's source: it names each set now.
  if (manifest.line?.from) manifest.line = { 'toy-car-line': { made: manifest.line.made, from: manifest.line.from } };
  manifest.line = { ...(manifest.line ?? {}), [id]: { made: new Date().toISOString().slice(0, 10), from: source.dir } };
  if (save) write(path.join(HERE, 'manifest.json'), manifest);
  console.log(`line set written: clarifier, spec writer and builder "${id}" (${first.line.stations.length} stations, ${steps.length} build steps); dropped ${Object.values(DROPPED).flat().join(', ')}`);
}

if (process.argv.includes('--line')) {
  await makeLineSet();
  process.exit(0);
}

// ---- The sets of D52: the pizza station, the car paint line, the toy car line as it is ----------
//
// `--sets` makes them beside the toy car line (kept as it is) and drops the bearing press. They
// are team-made where no recording exists, like the simulation sets:
//   pizza-topping   a station of its own. Clarifier: a short conversation written by the team
//                   (team/pizza-clarifier.json) that leads to the pizza spec. Spec writer: the
//                   approved spec in src/station/generated/pizza-topping-opus/. Builder: the real
//                   Opus run that built it (agent/pilot/runs/pizza-topping-opus-20261215-1601).
//   car-paint-line  the live run of 2026-12-16 (agent/builds/77234184), whole. Its ST3 and its line
//                   check failed in that run and were fixed by hand afterwards (commit cc8be57):
//                   they replay as passed, and say so.
const D52 = {
  drop: ['bearing-press'],
  pizza: {
    id: 'pizza-topping',
    name: 'Pizza topping station (team-made conversation, real Opus build)',
    clarifier: 'agent/mock/team/pizza-clarifier.json',
    spec: 'src/station/generated/pizza-topping-opus/spec.json',
    run: 'agent/pilot/runs/pizza-topping-opus-20261215-1601',
    station: 'pizza-topping-opus',
    shots: ['review-AC-look-machines-t5-iso', 'review-AC-look-sauce-t5-focus-Pizza', 'review-AC-look-cheese-t7_6-focus-CheeseDispenser', 'review-AC-look-camera-t9-focus-CoverageCamera', 'review-AC-look-reject-t19_4-front', 't19_7-top'],
  },
  carPaint: {
    id: 'car-paint-line',
    name: 'Car paint shop line, 3 stations (live run of 2026-12-16)',
    builderName: 'Car paint shop line built by Sonnet: product, 3 stations; ST3 and the line check fixed by hand after the run',
    dir: 'agent/builds/77234184',
    fixed: {
      'car-paint-line-oven-inspection': 'ST3\'s footprint reaches 2.5 m, so its skid and carrier stop fit (commit cc8be57).',
      line: 'ST3\'s footprint reaches 2.5 m, so nothing reaches past it (commit cc8be57).',
    },
  },
};

/** A station's Builder run: its transcript, summary, report, notes and a few screenshots. */
function stationBuild(source) {
  const summary = readSummary(readFileSync(at(source.run, 'summary.txt'), 'utf8'));
  const events = readTranscript(readFileSync(at(source.run, 'transcript.jsonl'), 'utf8'));
  const start = Date.parse(events.find((event) => event.at)?.at);
  const report = json(at(source.run, 'verify-out', source.station, 'report.json'));
  const notesFile = at('src/station/generated', source.station, 'NOTES.md');
  const shots = source.shots.map((name) => {
    const entry = [...report.screenshots, ...(report.review ?? []).flatMap((criterion) => criterion.screenshots.map((item) => ({ ...item, criterion: criterion.id })))].find((item) => item.file.endsWith(`/${name}.png`));
    return { file: shot(at(source.run, 'verify-out', source.station, `${name}.png`), `builder/${source.id}/${name}.jpg`), time: entry?.time ?? null, cam: entry?.cam ?? null, criterion: entry?.criterion ?? null };
  });
  return {
    summary,
    data: {
      model: summary.model,
      station: source.station,
      recorded: source.run.match(/(\d{8})/)[1],
      summary,
      events: events.map((event) => ({ t: event.at ? Math.round((Date.parse(event.at) - start) / 1000) : null, kind: event.kind, tool: event.tool ?? null, text: event.text, costUsd: event.costUsd ?? null })),
      report: {
        passed: report.passed, time: report.time, triangles: report.triangles, meshes: report.meshes, problems: report.problems, warnings: report.warnings,
        consoleErrors: report.consoleErrors.length,
        criteria: (report.spec?.results ?? []).map(({ id, text, checkedBy, result, detail }) => ({ id, text, checkedBy, result, detail: detail ?? null })),
      },
      notes: existsSync(notesFile) ? readFileSync(notesFile, 'utf8') : null,
      shots,
    },
  };
}

async function makeD52Sets() {
  const manifest = json(path.join(HERE, 'manifest.json'));
  const { pizza } = D52;
  const others = (list) => list.filter((entry) => entry.id !== pizza.id && !D52.drop.includes(entry.id));

  // The pizza station: the team's conversation, the approved spec, the real build.
  const talk = json(at(pizza.clarifier));
  const log = talk.log.map((entry) => ({ user: entry.user, turn: upgradeTurn(entry.turn), costUsd: 0, ms: entry.ms ?? 1500 }));
  write(path.join(HERE, `clarifier/${pizza.id}.json`), { model: 'team', recorded: talk.made, station: talk.station, madeBy: 'team', log });
  manifest.clarifier = [...others(manifest.clarifier), { id: pizza.id, name: pizza.name, model: 'team', madeBy: 'team', station: talk.station, turns: log.length, costUsd: 0, file: `agent/mock/clarifier/${pizza.id}.json` }];

  const spec = json(at(pizza.spec));
  // As first written: an id of its own (the built station's folder, pizza-topping-opus, is taken), no pilot note.
  spec.meta = { ...spec.meta, id: 'pizza-topping', notes: (spec.meta.notes ?? []).filter((note) => !note.startsWith('Pilot copy')) };
  write(path.join(HERE, `spec-writer/${pizza.id}.json`), { model: 'team', recorded: talk.made, madeBy: 'team', message: talk.specMessage, repairs: 0, costUsd: 0, ms: 4000, spec, changes: [] });
  manifest.specWriter = [...others(manifest.specWriter), { id: pizza.id, name: 'Pizza topping spec (the approved one in the repository)', model: 'team', madeBy: 'team', station: spec.meta.name, changes: [], file: `agent/mock/spec-writer/${pizza.id}.json` }];

  rmSync(path.join(HERE, `builder/${pizza.id}`), { recursive: true, force: true });
  const { summary, data } = stationBuild(pizza);
  write(path.join(HERE, `builder/${pizza.id}.json`), data);
  manifest.builder = [...others(manifest.builder), { id: pizza.id, name: `Pizza topping station built by Opus, ${data.report.criteria.filter((item) => item.result === 'pass').length} of ${data.report.criteria.length} criteria`, model: summary.model, station: pizza.station, minutes: summary.minutes, costUsd: summary.costUsd, file: `agent/mock/builder/${pizza.id}.json` }];

  // The car paint line, from its live run.
  await makeLineSet(D52.carPaint, { manifest, save: false });

  // The bearing press is no longer offered.
  for (const dropped of D52.drop) {
    for (const folder of ['clarifier', 'spec-writer', 'builder']) {
      rmSync(path.join(HERE, folder, `${dropped}.json`), { force: true });
      rmSync(path.join(HERE, folder, dropped), { recursive: true, force: true });
    }
  }
  const order = (list) => [...list].sort((a, b) => [pizza.id, D52.carPaint.id, 'toy-car-line'].indexOf(a.id) - [pizza.id, D52.carPaint.id, 'toy-car-line'].indexOf(b.id));
  for (const role of ['clarifier', 'specWriter', 'builder']) manifest[role] = order(manifest[role]);
  manifest.made = new Date().toISOString().slice(0, 10);
  write(path.join(HERE, 'manifest.json'), manifest);
  console.log(`D52 sets written: ${pizza.id} (station), ${D52.carPaint.id} (line), toy-car-line kept; dropped ${D52.drop.join(', ')}`);
}

if (process.argv.includes('--sets')) {
  await makeD52Sets();
  process.exit(0);
}

rmSync(path.join(HERE, 'clarifier'), { recursive: true, force: true });
rmSync(path.join(HERE, 'spec-writer'), { recursive: true, force: true });
rmSync(path.join(HERE, 'builder'), { recursive: true, force: true });
rmSync(path.join(HERE, 'review'), { recursive: true, force: true });
const manifest = { $comment: 'Made by make-mock-set.mjs from recorded runs; replayed by agent/server/mock.mjs (D18).', made: new Date().toISOString().slice(0, 10), clarifier: [], specWriter: [], builder: [], review: [], partEditor: json(path.join(HERE, 'manifest.json')).partEditor ?? [] };

for (const source of SOURCES.clarifier) {
  const record = json(at(source.run, source.file));
  let previous = 0;
  const log = record.log.map((entry) => {
    const cost = source.cumulative ? entry.costUsd - previous : entry.costUsd;
    previous = entry.costUsd;
    // Recordings from before D40 hold a single-station brief: store it as a line of one.
    return { user: entry.user, turn: upgradeTurn(entry.turn), costUsd: round(cost), ms: entry.ms };
  });
  const file = `clarifier/${source.id}.json`;
  write(path.join(HERE, file), { model: record.model, recorded: source.run.match(/(\d{8})/)[1], station: record.brief?.station, log });
  manifest.clarifier.push({ id: source.id, name: source.name, model: record.model, station: record.brief?.station, turns: log.length, costUsd: round(log.reduce((sum, entry) => sum + entry.costUsd, 0)), file: `agent/mock/${file}` });
}

for (const source of SOURCES.specWriter) {
  const record = json(at(source.dir, 'record.json'));
  const first = json(at(source.dir, 'spec.r1.json'));
  const calls = record.calls ?? [];
  const writeCalls = calls.filter((call) => call.purpose === 'write' || call.purpose === 'repair');
  const changeCalls = calls.filter((call) => call.purpose.startsWith('change'));
  // record.json keeps only a summary of the spec after a change: the whole revision is the
  // run's spec.r<N>.json, one more for every change that was accepted.
  let revision = 1;
  const changes = (record.changes ?? []).map((change, index) => ({
    request: change.change.request,
    kind: change.result.kind,
    message: change.result.message,
    specAfter: change.result.kind === 'changes' && change.accepted ? json(at(source.dir, `spec.r${(revision += 1)}.json`)) : null,
    costUsd: round(changeCalls[index]?.costUsd ?? 0),
    ms: changeCalls[index]?.ms ?? 0,
  }));
  const file = `spec-writer/${source.id}.json`;
  write(path.join(HERE, file), {
    model: record.model,
    recorded: source.dir.match(/(\d{8})/)[1],
    message: record.write.message,
    repairs: record.write.repairs?.length ?? 0,
    costUsd: round(writeCalls.reduce((sum, call) => sum + (call.costUsd ?? 0), 0)),
    ms: writeCalls.reduce((sum, call) => sum + (call.ms ?? 0), 0),
    spec: first,
    changes,
  });
  manifest.specWriter.push({ id: source.id, name: source.name, model: record.model, station: first.meta.name, changes: changes.map((change) => change.request), file: `agent/mock/${file}` });
}

for (const source of SOURCES.builder) {
  const summary = readSummary(readFileSync(at(source.run, 'summary.txt'), 'utf8'));
  const events = readTranscript(readFileSync(at(source.run, 'transcript.jsonl'), 'utf8'));
  const start = Date.parse(events.find((event) => event.at)?.at);
  const report = json(at(source.run, 'verify-out', source.station, 'report.json'));
  const notesFile = at('src/station/generated', source.station, 'NOTES.md');
  const shots = source.shots.map((name) => {
    const entry = [...report.screenshots, ...report.review.flatMap((criterion) => criterion.screenshots.map((item) => ({ ...item, criterion: criterion.id })))].find((item) => item.file.endsWith(`/${name}.png`));
    return { file: shot(at(source.run, 'verify-out', source.station, `${name}.png`), `builder/${source.id}/${name}.jpg`), time: entry?.time ?? null, cam: entry?.cam ?? null, criterion: entry?.criterion ?? null };
  });
  const file = `builder/${source.id}.json`;
  write(path.join(HERE, file), {
    model: summary.model,
    station: source.station,
    recorded: source.run.match(/(\d{8})/)[1],
    summary,
    events: events.map((event) => ({ t: event.at ? Math.round((Date.parse(event.at) - start) / 1000) : null, kind: event.kind, tool: event.tool ?? null, text: event.text, costUsd: event.costUsd ?? null })),
    report: {
      passed: report.passed,
      time: report.time,
      triangles: report.triangles,
      meshes: report.meshes,
      problems: report.problems,
      warnings: report.warnings,
      consoleErrors: report.consoleErrors.length,
      criteria: (report.spec?.results ?? []).map(({ id, text, checkedBy, result, detail }) => ({ id, text, checkedBy, result, detail: detail ?? null })),
    },
    notes: existsSync(notesFile) ? readFileSync(notesFile, 'utf8') : null,
    shots,
  });
  manifest.builder.push({ id: source.id, name: source.name, model: summary.model, station: source.station, minutes: summary.minutes, costUsd: summary.costUsd, file: `agent/mock/${file}` });
}

for (const source of SOURCES.review) {
  const lines = readFileSync(at(source.loop, 'loop.txt'), 'utf8').split('\n').filter(Boolean);
  const loop = readLoop(lines.join('\n'));
  const rounds = [];
  const keep = new Map();
  for (const event of loop.filter((item) => item.kind === 'review')) {
    const dir = at(source.loop, `round${event.round}`);
    const review = json(path.join(dir, 'packet/reviews', source.reviewer, 'review.json'));
    const problems = [...review.criteria.flatMap((criterion) => criterion.problems), ...review.otherProblems];
    // The first two screenshots named by each major problem, then by any problem, up to four a round.
    const named = [...problems.filter((problem) => problem.severity === 'major'), ...problems].flatMap((problem) => problem.screenshots.slice(0, 2));
    const picked = [...new Set(named)].slice(0, 4);
    for (const name of picked) {
      const base = path.basename(name, '.png');
      const from = path.join(dir, 'packet', name);
      if (existsSync(from) && !keep.has(`${event.round}/${name}`)) keep.set(`${event.round}/${name}`, shot(from, `review/${source.id}/round${event.round}/${base}.jpg`));
    }
    const fix = loop.find((item) => item.kind === 'fix' && item.round === event.round + 1) ?? null;
    rounds.push({ ...event, review, shots: Object.fromEntries(picked.filter((name) => keep.has(`${event.round}/${name}`)).map((name) => [name, keep.get(`${event.round}/${name}`)])), fix });
  }
  const end = loop.find((item) => item.kind === 'end');
  const file = `review/${source.id}.json`;
  write(path.join(HERE, file), { station: source.station, recorded: source.loop.match(/(\d{8})/)[1], lines, rounds, end, builder: loop[0]?.builder, reviewer: loop[0]?.reviewer });
  const costUsd = round(rounds.reduce((sum, item) => sum + (item.costUsd ?? 0) + (item.fix?.costUsd ?? 0), 0));
  manifest.review.push({ id: source.id, name: source.name, station: source.station, reviewer: loop[0]?.reviewer, fixer: loop[0]?.builder, rounds: rounds.length, accepted: end?.accepted ?? false, costUsd, file: `agent/mock/${file}` });
}

write(path.join(HERE, 'manifest.json'), manifest);
console.log(`mock set written: ${['clarifier', 'specWriter', 'builder', 'review'].map((key) => `${manifest[key].length} ${key}`).join(', ')}`);
