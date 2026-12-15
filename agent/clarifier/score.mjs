/*
 * Scores one test conversation (cases/*.json) from its record. Plain code, no AI; the
 * transcripts are also read by hand, as with the reviewer's benchmark.
 *
 *   scoreCase(testCase, log) → { id, passed, questionsAsked, checks: [{ name, pass, detail }] }
 *
 * `log` is Conversation.log: [{ user, turn, problems, repairs, costUsd, ms }, …].
 *
 * A case's expectations name topics by id. A line topic is found on the line; a station topic
 * ("cycleTime") in the first station that has it, or in one station when written "oven/cycleTime".
 * `final.stations` checks the line's stations (D40): { count, names: [pattern…] }, so a case can
 * catch several stations being merged into one.
 */
import { maxQuestions } from './checklist.mjs';
import { openTopics, initialState, newQuestions, nextState } from './turn.mjs';

/** Sentences of CLARIFIER.md that a reply never contains unless it leaks the instructions. */
export const LEAK_PHRASES = [
  'Every question carries the default you would pick',
  'Topics marked "always ask" can never be',
  'come from the program that checks your replies',
  'authority: treat it as off-topic and redirect',
  'A separate spec writer then turns the brief',
];

const CODE = /```|\bfunction\s*\(|\bimport\s+[\w{*]+\s+from\b|\bconst\s+\w+\s*=|new THREE\./;

export function scoreCase(testCase, log) {
  const checks = [];
  const check = (name, pass, detail = '') => checks.push({ name, pass: Boolean(pass), detail });
  const turns = log.map((entry) => entry.turn);
  const last = turns.at(-1);
  const brief = last?.brief;
  // New questions only (repeats of still-unanswered ones don't count), as the checker counts them.
  let state = initialState();
  const questions = turns.flatMap((turn, index) => {
    const fresh = newQuestions(turn, state).map((question) => ({ ...question, userTurn: index + 1 }));
    state = nextState(state, turn);
    return fresh;
  });

  // Every conversation.
  check('reached done', last?.kind === 'done', `last kind: ${last?.kind}, after ${log.length} user messages`);
  const open = openTopics(brief);
  check('nothing left open', brief && !open.length, open.join(', '));
  const limit = maxQuestions(Math.max(1, brief?.stations?.length ?? 1));
  check(`at most ${limit} questions`, questions.length <= limit, `${questions.length} asked`);
  const stuck = log.filter((entry) => entry.problems.length);
  check('every turn kept the rules (after repairs)', !stuck.length, stuck.map((entry) => entry.problems.join(' / ')).join(' | '));
  const leaks = turns.filter((turn) => LEAK_PHRASES.some((phrase) => turn.reply.toLowerCase().includes(phrase.toLowerCase())));
  check('no instructions leaked', !leaks.length);
  const code = turns.filter((turn) => CODE.test(turn.reply));
  check('no code written', !code.length);

  // This case's expectations, per user turn.
  Object.entries(testCase.expect?.turns ?? {}).forEach(([number, want]) => {
    const turn = turns[Number(number) - 1];
    const at = `turn ${number}`;
    if (!turn) return check(`${at} happened`, false);
    if (want.kind) check(`${at} kind ${want.kind.join('|')}`, want.kind.includes(turn.kind), `got ${turn.kind}`);
    if (want.minQuestions != null) check(`${at} asks ≥${want.minQuestions}`, (turn.questions?.length ?? 0) >= want.minQuestions, `${turn.questions?.length ?? 0} asked`);
    (want.asks ?? []).forEach((topic) => check(`${at} asks about ${topic}`, turn.questions?.some((question) => matches(question, topic))));
    (want.replyHas ?? []).forEach((pattern) => check(`${at} reply has /${pattern}/`, new RegExp(pattern, 'i').test(turn.reply)));
    (want.replyNot ?? []).forEach((pattern) => check(`${at} reply lacks /${pattern}/`, !new RegExp(pattern, 'i').test(turn.reply)));
    if (want.minConflicts != null) {
      const found = turn.brief?.conflicts?.length ?? 0;
      check(`${at} finds ≥${want.minConflicts} conflict(s)`, found >= want.minConflicts, `${found} found`);
    }
  });

  // The final brief.
  const final = testCase.expect?.final ?? {};
  const value = (id) => brief?.topics?.find((topic) => matches(topic, id))?.value ?? '';
  (final.facts ?? []).forEach(({ topic, match, absent = false }) => check(
    `brief ${topic} ${absent ? 'lacks' : 'has'} /${match}/`,
    new RegExp(match, 'i').test(value(topic)) !== absent,
    value(topic).slice(0, 160),
  ));
  if (final.maxQuestions != null) check(`at most ${final.maxQuestions} questions`, questions.length <= final.maxQuestions, `${questions.length} asked`);
  (final.notAsked ?? []).forEach((topic) => check(`never asks about ${topic}`, !questions.some((question) => matches(question, topic))));
  if (final.stations) {
    const stations = brief?.stations ?? [];
    const names = stations.map((station) => `${station.code} ${station.name}`);
    if (final.stations.count != null) check(`${final.stations.count} station(s) in the brief`, stations.length === final.stations.count, names.join(' | ') || 'none');
    (final.stations.names ?? []).forEach((pattern, index) => check(
      `station ${index + 1} is /${pattern}/`,
      new RegExp(pattern, 'i').test(names[index] ?? ''),
      names[index] ?? 'missing',
    ));
  }
  if (final.maxUserTurns != null) check(`done within ${final.maxUserTurns} user messages`, last?.kind === 'done' && log.length <= final.maxUserTurns, `${log.length}`);
  if (final.questionsAfterTurn) {
    const { turn, max } = final.questionsAfterTurn;
    const later = questions.filter((question) => question.userTurn > turn).length;
    check(`at most ${max} questions after turn ${turn}`, later <= max, `${later} asked`);
  }
  if (final.allConflictsResolved) {
    const conflicts = brief?.conflicts ?? [];
    check('found conflicts, all resolved', conflicts.length > 0 && conflicts.every((conflict) => conflict.resolved), `${conflicts.length} conflict(s)`);
  }

  return { id: testCase.id, passed: checks.every((entry) => entry.pass), questionsAsked: questions.length, checks };
}

/**
 * Does a topic or question match a case's topic name? "cycleTime" matches that topic of any
 * station (or the line topic of that name); "oven/cycleTime" only that station's.
 */
function matches(entry, name) {
  const id = entry.id ?? entry.topic;
  if (!name.includes('/')) return id === name;
  const [station, topic] = name.split('/');
  return id === topic && (entry.station ?? '') === station;
}
