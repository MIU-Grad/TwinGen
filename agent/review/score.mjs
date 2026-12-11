// Scores the visual reviewer on the planted defects (step 10, D32):
//
//   node agent/review/score.mjs [bench folder]        (default agent/review/runs/bench)
//
// For every variant folder (named after its file in agent/review/defects/) and every review in
// <variant>/packet/reviews/<model>/review.json: which planted defects were caught, which were
// missed, and which criteria failed with no planted cause (false alarms). A defect counts as
// caught when a reported problem (under a failed criterion or under otherProblems) names what it
// is about (`about`) and what is wrong with it (`match`). Read the reviews too: a false alarm on
// the original can be a real fault of the hand-written station, and a match can be luck.
// Writes <bench folder>/score.json and prints a table.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const bench = process.argv[2] ?? path.join(HERE, 'runs', 'bench');
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** Every problem the review reports, with the criterion it came under (null for otherProblems). */
function reportedProblems(review) {
  const fromCriteria = review.criteria
    .filter((entry) => entry.verdict !== 'pass')
    .flatMap((entry) => (entry.problems.length ? entry.problems : [{ severity: 'major', what: entry.seen, where: '', fix: '' }])
      .map((problem) => ({ ...problem, criterion: entry.id, verdict: entry.verdict })));
  return [...fromCriteria, ...review.otherProblems.map((problem) => ({ ...problem, criterion: null, verdict: 'fail' }))];
}

const text = (problem) => `${problem.what} ${problem.where} ${problem.fix}`;

export function scoreReview(variant, review) {
  const problems = reportedProblems(review);
  const explains = (defect, problem) => new RegExp(defect.about, 'i').test(text(problem)) && new RegExp(defect.match, 'i').test(text(problem));
  const defects = variant.defects.map((defect) => {
    const hits = problems.filter((problem) => problem.verdict === 'fail' && explains(defect, problem));
    return { id: defect.id, caught: hits.length > 0, under: [...new Set(hits.map((hit) => hit.criterion ?? 'otherProblems'))] };
  });
  const planted = new Set([...variant.defects.flatMap((defect) => defect.criteria), ...variant.mayFail]);
  const falseAlarms = review.criteria.filter((entry) => entry.verdict === 'fail' && !planted.has(entry.id)).map((entry) => entry.id);
  const unexplained = review.otherProblems
    .filter((problem) => problem.severity === 'major' && !variant.defects.some((defect) => explains(defect, problem)))
    .map((problem) => `${problem.where}: ${problem.what}`);
  const unsure = review.criteria.filter((entry) => entry.verdict === 'unsure').map((entry) => entry.id);
  return { defects, falseAlarms, unexplained, unsure };
}

function summaryOf(folder) {
  const file = path.join(folder, 'summary.txt');
  if (!existsSync(file)) return {};
  const summary = readFileSync(file, 'utf8');
  return { cost: Number(summary.match(/cost at API prices \(USD\): ([\d.]+)/)?.[1]), minutes: Number(summary.match(/^minutes: (\d+)/m)?.[1]) };
}

const rows = [];
for (const name of existsSync(bench) ? readdirSync(bench).sort() : []) {
  const defectFile = path.join(HERE, 'defects', `${name}.json`);
  const reviews = path.join(bench, name, 'packet', 'reviews');
  if (!existsSync(defectFile) || !existsSync(reviews)) continue;
  const variant = read(defectFile);
  for (const model of readdirSync(reviews).sort()) {
    const file = path.join(reviews, model, 'review.json');
    if (!existsSync(file)) {
      rows.push({ variant: name, model, error: 'no review.json' });
      continue;
    }
    rows.push({ variant: name, model, ...scoreReview(variant, read(file)), ...summaryOf(path.join(reviews, model)) });
  }
}

writeFileSync(path.join(bench, 'score.json'), `${JSON.stringify(rows, null, 2)}\n`);
for (const row of rows) {
  if (row.error) {
    console.log(`${row.variant} · ${row.model}: ${row.error}`);
    continue;
  }
  const caught = row.defects.filter((defect) => defect.caught).length;
  console.log(`${row.variant} · ${row.model}: caught ${caught}/${row.defects.length}, false alarms ${row.falseAlarms.length}, unexplained major ${row.unexplained.length}, unsure ${row.unsure.length} · $${row.cost ?? '?'}, ${row.minutes ?? '?'} min`);
  row.defects.forEach((defect) => console.log(`    ${defect.caught ? '✓' : '✗'} ${defect.id}${defect.caught ? ` (under ${defect.under.join(', ')})` : ''}`));
  row.falseAlarms.forEach((id) => console.log(`    ! false alarm: ${id}`));
  row.unexplained.forEach((what) => console.log(`    ? ${what}`));
  if (row.unsure.length) console.log(`    ~ unsure: ${row.unsure.join(', ')}`);
}
const models = [...new Set(rows.filter((row) => !row.error).map((row) => row.model))];
for (const model of models) {
  const mine = rows.filter((row) => row.model === model && !row.error);
  const all = mine.flatMap((row) => row.defects);
  const cost = mine.reduce((sum, row) => sum + (row.cost || 0), 0);
  console.log(`TOTAL ${model}: caught ${all.filter((defect) => defect.caught).length}/${all.length}, false alarms ${mine.reduce((sum, row) => sum + row.falseAlarms.length, 0)}, $${cost.toFixed(2)} for ${mine.length} reviews`);
}
