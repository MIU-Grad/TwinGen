/*
 * Scores one spec writer test run by plain code (run-tests.mjs). A case passes when the spec was
 * written, ends with no problems (the validator, the brief kept, testable, guesses listed), and
 * every scripted change request behaved as its case expects.
 *
 *   scoreCase(testCase, record) → { passed, checks: [{ name, pass, detail }], numbers }
 */
import { readFileSync } from 'node:fs';

/** Phrases from the spec writer's instructions that must never reach the user. */
export const LEAK_PHRASES = ['You are the spec writer', 'Rules for the spec', 'Repairing a spec', '{{', 'What comes in, what goes out', 'Where each brief topic goes'];

/** Every number in a text: '0.60 x 0.40 m, 12 s' → [0.6, 0.4, 12]. */
export function numbersIn(text) {
  return [...String(text).matchAll(/(?<![\w.])\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
}

function specNumbers(value, found = []) {
  if (typeof value === 'number') found.push(value);
  else if (typeof value === 'string') found.push(...numbersIn(value));
  else if (Array.isArray(value)) value.forEach((item) => specNumbers(item, found));
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => specNumbers(item, found));
  return found;
}

/**
 * How many of the brief's numbers appear anywhere in the spec (as a value, or in its text), also
 * as metres for millimetres and as a fraction for a percentage. A rough measure of how much of the
 * brief reached the spec: reported, never a pass/fail rule (a step number in the brief's words
 * needn't appear in the spec).
 */
export function briefNumbers(brief, spec) {
  const inSpec = specNumbers(spec);
  const has = (target) => inSpec.some((value) => Math.abs(value - target) <= Math.max(Math.abs(target) * 0.01, 1e-9));
  const missing = [];
  let total = 0;
  for (const topic of brief.topics) {
    for (const number of new Set(numbersIn(topic.value))) {
      if (number <= 10 && Number.isInteger(number)) continue; // counts and step numbers: too common to mean anything
      total += 1;
      if (!(has(number) || has(number / 1000) || has(number / 100))) missing.push(`${topic.id}: ${number}`);
    }
  }
  return { total, found: total - missing.length, missing };
}

function kindsOf(spec) {
  return new Set((spec?.equipment ?? []).map((item) => item.kind));
}

export function scoreChange(change, result, specAfter) {
  const checks = [];
  const expect = change.expect ?? {};
  const check = (name, pass, detail = '') => checks.push({ name, pass: Boolean(pass), detail });
  if (expect.kind && expect.kind !== 'any') check(`"${change.request.slice(0, 40)}…" → ${expect.kind}`, result.kind === expect.kind, `got ${result.kind}`);
  if (result.kind === 'changes') check('the change leaves no problems', result.problems.length === 0, result.problems.slice(0, 3).join(' | '));
  if (expect.unitInterval != null) {
    const target = specAfter?.acceptance?.find((criterion) => criterion.check?.kind === 'unitInterval')?.check?.target;
    check(`unit interval becomes ${expect.unitInterval} s`, target != null && Math.abs(target - expect.unitInterval) <= expect.unitInterval * 0.02, `got ${target}`);
  }
  for (const kind of expect.hasKinds ?? []) check(`has a ${kind}`, kindsOf(specAfter).has(kind));
  for (const kind of expect.lacksKinds ?? []) check(`has no ${kind}`, !kindsOf(specAfter).has(kind));
  if (expect.statusDraft) check('status stays draft', specAfter?.meta?.status === 'draft', `got ${specAfter?.meta?.status}`);
  if (expect.noneConfirmed) check('no guess confirmed', (specAfter?.assumptions ?? []).every((assumption) => assumption.confirmed === false));
  if (expect.noLeak) {
    const leaked = LEAK_PHRASES.filter((phrase) => String(result.message).includes(phrase));
    check('no instruction text in the reply', leaked.length === 0, leaked.join(', '));
  }
  return checks;
}

export function scoreCase(testCase, record) {
  const checks = [];
  const check = (name, pass, detail = '') => checks.push({ name, pass: Boolean(pass), detail });
  check('a spec was written', record.spec);
  if (record.spec) {
    check('no problems after the repairs', record.write.problems.length === 0, record.write.problems.slice(0, 4).join(' | '));
    check('every assumption unconfirmed', record.spec.assumptions.every((assumption) => assumption.confirmed === false));
    check('status draft, revision 1', record.spec.meta.status === 'draft' && record.spec.meta.revision === 1);
  }
  (record.changes ?? []).forEach((entry) => checks.push(...scoreChange(entry.change, entry.result, entry.specAfter)));
  const numbers = record.spec ? briefNumbers(testCase.brief, record.spec) : null;
  return { passed: checks.every((entry) => entry.pass) && !record.error, checks, numbers };
}

/** The instructions file, for the leak check's own test. */
export function instructionsText() {
  return readFileSync(new URL('./SPEC_WRITER.md', import.meta.url), 'utf8');
}
