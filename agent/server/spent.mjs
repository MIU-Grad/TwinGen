/*
 * The settings page's Spent column (D17): real spend per role, at API prices, read from the run
 * records on this machine (git-ignored) and from the builds made in the app. On the subscription
 * nothing is billed per token; these are the token counts priced at the API rates, the same way
 * every cost in the plan is measured (D28 (5)).
 *
 * No double counting: the builder, fixer and reviewer always leave a run record (the sandbox
 * scripts write one, whoever starts them), so they are read from the records only; the clarifier
 * and the spec writer leave one only when run from the terminal, so app builds add theirs.
 * The part editor runs outside the sandbox and keeps its own log.
 * Mock runs cost nothing and are not counted.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { readLoop, readSummary, stampOf } from './records.mjs';
import { readEditLog } from '../editor/editor.mjs';
import { REPO } from './sandbox.mjs';

const at = (...parts) => path.join(REPO, ...parts);
const dirs = (folder) => (existsSync(folder) ? readdirSync(folder).filter((name) => statSync(path.join(folder, name)).isDirectory()) : []);
const json = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
};
const text = (file) => {
  try { return readFileSync(file, 'utf8'); } catch { return null; }
};
const shortModel = (model) => String(model ?? '').replace(/^claude-/, '').replace(/-5-5$/, '') || null;

// Clarifier runs written before the engine returned per-call costs hold running totals in each
// turn's costUsd (section 23, "Tooling lesson"): the fix landed between 02:26 and 02:32 on 2026-12-11.
const RUNNING_TOTALS_BEFORE = '2026-12-11T02:30:00';

function clarifierRuns() {
  const root = at('agent/clarifier/runs');
  return dirs(root).flatMap((run) => readdirSync(path.join(root, run)).filter((name) => name.endsWith('.json') && name !== 'results.json').map((name) => {
    const record = json(path.join(root, run, name));
    if (!record?.log) return null;
    const when = stampOf(run);
    const costs = record.log.map((entry) => entry.costUsd ?? 0);
    const costUsd = when && when < RUNNING_TOTALS_BEFORE ? (costs.at(-1) ?? 0) : costs.reduce((sum, cost) => sum + cost, 0);
    return { role: 'clarifier', at: when, label: `${run} · ${name.replace('.json', '')}`, model: shortModel(record.model), costUsd, source: `agent/clarifier/runs/${run}` };
  })).filter(Boolean);
}

function specWriterRuns() {
  const root = at('agent/spec-writer/runs');
  return dirs(root).flatMap((run) => dirs(path.join(root, run)).map((name) => {
    const record = json(path.join(root, run, name, 'record.json')) ?? json(path.join(root, run, name, 'log.json'));
    if (!record) return null;
    return { role: 'specWriter', at: stampOf(run), label: `${run} · ${name}`, model: shortModel(record.model), costUsd: record.costUsd ?? 0, source: `agent/spec-writer/runs/${run}` };
  })).filter(Boolean);
}

function pilotRuns() {
  const root = at('agent/pilot/runs');
  return dirs(root).map((run) => {
    const summary = readSummary(text(path.join(root, run, 'summary.txt')));
    if (summary.costUsd == null) return null;
    return { role: 'builder', at: stampOf(run), label: run, model: shortModel(summary.model), costUsd: summary.costUsd, minutes: summary.minutes, source: `agent/pilot/runs/${run}` };
  }).filter(Boolean);
}

function reviewRuns() {
  const entries = [];
  const loops = at('agent/review/runs/loop');
  for (const run of dirs(loops)) {
    const events = readLoop(text(path.join(loops, run, 'loop.txt')));
    const start = events.find((event) => event.kind === 'start');
    for (const event of events) {
      if (event.kind === 'review' && event.costUsd != null) entries.push({ role: 'reviewer', at: stampOf(run), label: `${run} · review ${event.round}`, model: start?.reviewer ?? null, costUsd: event.costUsd, source: `agent/review/runs/loop/${run}` });
      if (event.kind === 'fix' && event.costUsd != null) entries.push({ role: 'fixer', at: stampOf(run), label: `${run} · fix ${event.round}`, model: start?.builder ?? null, costUsd: event.costUsd, source: `agent/review/runs/loop/${run}` });
    }
  }
  // The benchmark's reviews (planted defects): packet/reviews/<model>/summary.txt.
  const bench = at('agent/review/runs/bench');
  for (const defect of dirs(bench)) {
    const reviews = path.join(bench, defect, 'packet/reviews');
    for (const model of dirs(reviews)) {
      const summary = readSummary(text(path.join(reviews, model, 'summary.txt')));
      if (summary.costUsd == null) continue;
      const when = existsSync(path.join(reviews, model, 'summary.txt')) ? statSync(path.join(reviews, model, 'summary.txt')).mtime.toISOString().slice(0, 19) : null;
      entries.push({ role: 'reviewer', at: when, label: `benchmark · ${defect}`, model, costUsd: summary.costUsd, source: `agent/review/runs/bench/${defect}` });
    }
  }
  return entries;
}

/** Clarifier and spec writer calls made in app builds (the store's per-build ledger). */
function appRuns(builds) {
  return builds.flatMap((build) => (build.ledger ?? [])
    .filter((entry) => (entry.role === 'clarifier' || entry.role === 'specWriter') && entry.runsOn !== 'mock' && entry.costUsd > 0)
    .map((entry) => ({ role: entry.role, at: entry.at, label: `${build.title} · ${entry.what}`, model: entry.model, costUsd: entry.costUsd, source: `app build ${build.id}` })));
}

/** The part editor's calls, kept or not (agent/editor/editor.mjs). */
function editRuns() {
  return readEditLog().filter((entry) => entry.costUsd > 0)
    .map((entry) => ({ role: 'partEditor', at: entry.at.slice(0, 19), label: `${entry.line} · ${entry.part}`, model: entry.model, costUsd: entry.costUsd, source: `"${entry.request}"` }));
}

/** { roles: { <role>: { totalUsd, runs: [...] } }, totalUsd } with runs newest first. */
export function spentByRole(builds = []) {
  const all = [...clarifierRuns(), ...specWriterRuns(), ...pilotRuns(), ...reviewRuns(), ...appRuns(builds), ...editRuns()];
  const roles = {};
  for (const entry of all) {
    // Each run counts as the cents the page shows, so a role's total is the sum of its rows.
    const cents = Math.round(entry.costUsd * 100);
    roles[entry.role] ??= { cents: 0, runs: [] };
    roles[entry.role].cents += cents;
    roles[entry.role].runs.push({ ...entry, costUsd: cents / 100 });
  }
  Object.values(roles).forEach((role) => {
    role.totalUsd = role.cents / 100;
    delete role.cents;
    role.runs.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  });
  const totalUsd = Math.round(Object.values(roles).reduce((sum, role) => sum + role.totalUsd, 0) * 100) / 100;
  return { roles, totalUsd };
}
