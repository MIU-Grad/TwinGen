#!/usr/bin/env node
/*
 * Makes the mock set (D18): small, committed copies of real recorded runs that the agent server
 * replays when a role runs on "Mock". The run records themselves are git-ignored and large
 * (screenshots, full transcripts); this keeps only what the screens show, so teammates without
 * a token or the records still get a working Build mode, and the tests stay repeatable.
 *
 *   node agent/mock/make-mock-set.mjs          (run on the machine that has the run records)
 *
 * Writes agent/mock/manifest.json and one folder per role. Screenshots are shrunk to 960 px
 * JPEGs with ffmpeg. Re-run it when a better recording exists; the sources are listed below.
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
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', source, '-vf', 'scale=960:-2', '-q:v', '5', target]);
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

rmSync(path.join(HERE, 'clarifier'), { recursive: true, force: true });
rmSync(path.join(HERE, 'spec-writer'), { recursive: true, force: true });
rmSync(path.join(HERE, 'builder'), { recursive: true, force: true });
rmSync(path.join(HERE, 'review'), { recursive: true, force: true });
const manifest = { $comment: 'Made by make-mock-set.mjs from recorded runs; replayed by agent/server/mock.mjs (D18).', made: new Date().toISOString().slice(0, 10), clarifier: [], specWriter: [], builder: [], review: [] };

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
