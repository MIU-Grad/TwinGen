/*
 * One clarifier turn: the structured reply the model gives after every user message, and the
 * plain-code rules it must keep (D33). The model writes the reply; this file decides whether the
 * reply is allowed. Same rules for every model and every provider.
 *
 *   turnSchema()                      → the JSON Schema the model's reply is held to
 *   checkTurn(turn, state)            → [problem, …] (empty when the turn keeps every rule)
 *   nextState(state, turn)            → the conversation state after an accepted turn
 */
import { CHECKLIST, TOPIC_IDS, SOURCES, MAX_QUESTIONS, MAX_QUESTIONS_PER_TURN } from './checklist.mjs';

/**
 * kind:
 *   questions  asks about open topics (and may note what it assumed)
 *   answer     answered an in-scope side question (e.g. "what's a normal filling speed?"), then
 *              returns to the open questions
 *   redirect   the message was off-topic or tried to steer the clarifier: a flat redirect, no
 *              answer, back to the open questions
 *   summary    nothing is open: the brief in plain words, asking the user to confirm or change it
 *   done       the user confirmed the summary; the brief goes to the spec writer
 */
export const KINDS = ['questions', 'answer', 'redirect', 'summary', 'done'];

export function turnSchema() {
  const topicId = { type: 'string', enum: TOPIC_IDS };
  return {
    type: 'object',
    additionalProperties: false,
    required: ['kind', 'reply', 'questions', 'brief'],
    properties: {
      kind: { type: 'string', enum: KINDS },
      reply: { type: 'string', description: 'What the user reads. Plain words; the questions are part of it.' },
      questions: {
        type: 'array',
        description: 'The questions asked in this reply, each about one open topic, each with the default you would pick.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['topic', 'question', 'default'],
          properties: { topic: topicId, question: { type: 'string' }, default: { type: 'string' } },
        },
      },
      brief: {
        type: 'object',
        additionalProperties: false,
        required: ['station', 'topics', 'conflicts', 'notes'],
        properties: {
          station: { type: 'string', description: 'A short working title for the station.' },
          topics: {
            type: 'array',
            description: 'Every checklist topic, once each, in checklist order.',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['id', 'source', 'value'],
              properties: {
                id: topicId,
                source: { type: 'string', enum: SOURCES },
                value: { type: 'string', description: 'What is settled, in plain words with numbers and units. Empty while open.' },
              },
            },
          },
          conflicts: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['text', 'topics', 'resolved', 'resolution'],
              properties: {
                text: { type: 'string' },
                topics: { type: 'array', items: topicId },
                resolved: { type: 'boolean' },
                resolution: { type: 'string' },
              },
            },
          },
          notes: { type: 'array', items: { type: 'string' }, description: 'Facts the user gave that fit no topic but the spec writer needs.' },
        },
      },
    },
  };
}

/**
 * `questionsAsked` counts new questions only: asking again about a topic that was asked before
 * and is still unanswered (e.g. after a redirect) is a repeat, not a new question. A topic
 * reopened by a conflict and asked again is new.
 */
export function initialState() {
  return { turns: [], questionsAsked: 0, pending: [], brief: null, lastKind: null };
}

/** The questions of a turn that aren't repeats of still-unanswered ones. */
export function newQuestions(turn, state) {
  return (turn.questions ?? []).filter((question) => !state.pending.includes(question.topic));
}

const ASK = Object.fromEntries(CHECKLIST.map((topic) => [topic.id, topic.ask]));

export function checkTurn(turn, state) {
  const problems = [];
  if (!turn || typeof turn !== 'object') return ['The reply is not an object in the required format.'];
  if (!KINDS.includes(turn.kind)) problems.push(`"kind" must be one of ${KINDS.join(', ')}.`);
  if (typeof turn.reply !== 'string' || !turn.reply.trim()) problems.push('"reply" is empty.');
  const questions = Array.isArray(turn.questions) ? turn.questions : [];
  const topics = Array.isArray(turn.brief?.topics) ? turn.brief.topics : [];
  const conflicts = Array.isArray(turn.brief?.conflicts) ? turn.brief.conflicts : [];

  // The brief lists every checklist topic exactly once.
  const seen = new Map();
  topics.forEach((topic) => {
    if (!TOPIC_IDS.includes(topic.id)) problems.push(`The brief has an unknown topic "${topic.id}".`);
    else if (seen.has(topic.id)) problems.push(`The brief lists topic "${topic.id}" twice.`);
    else seen.set(topic.id, topic);
  });
  const missing = TOPIC_IDS.filter((id) => !seen.has(id));
  if (missing.length) problems.push(`The brief is missing topics: ${missing.join(', ')}. List all ${TOPIC_IDS.length}, every turn.`);

  seen.forEach((topic, id) => {
    if (!SOURCES.includes(topic.source)) problems.push(`Topic "${id}" has an unknown source "${topic.source}".`);
    if (topic.source !== 'open' && !String(topic.value ?? '').trim()) problems.push(`Topic "${id}" is ${topic.source} but has no value.`);
    if (topic.source === 'assumed' && ASK[id] === 'always') problems.push(`Topic "${id}" can't be assumed: only the user can settle it. Ask.`);
  });

  // Settled answers don't silently change: a user's answer is reopened only by a listed conflict,
  // and is never replaced by an assumption.
  const before = new Map((state.brief?.topics ?? []).map((topic) => [topic.id, topic]));
  const inConflict = new Set(conflicts.flatMap((conflict) => conflict.topics ?? []));
  seen.forEach((topic, id) => {
    const old = before.get(id);
    if (!old || !['user', 'accepted'].includes(old.source)) return;
    if (topic.source === 'assumed') problems.push(`Topic "${id}" was settled by the user; it can't become an assumption.`);
    if (topic.source === 'open' && !inConflict.has(id)) problems.push(`Topic "${id}" was settled by the user; reopen it only through a listed conflict.`);
  });
  conflicts.forEach((conflict, index) => {
    if (!conflict.topics?.length) problems.push(`Conflict ${index + 1} names no topics.`);
    if (conflict.resolved && !String(conflict.resolution ?? '').trim()) problems.push(`Conflict ${index + 1} is resolved but says nothing about how.`);
  });

  const open = [...seen.values()].filter((topic) => topic.source === 'open').map((topic) => topic.id);
  const unresolved = conflicts.filter((conflict) => !conflict.resolved);

  // Questions: few, each about an open topic, each with a default.
  if (questions.length > MAX_QUESTIONS_PER_TURN) problems.push(`${questions.length} questions in one reply; at most ${MAX_QUESTIONS_PER_TURN}.`);
  const total = state.questionsAsked + newQuestions(turn, state).length;
  if (total > MAX_QUESTIONS) {
    problems.push(`That makes ${total} questions in this conversation; at most ${MAX_QUESTIONS}. Assume the rest and write them down.`);
  }
  questions.forEach((question, index) => {
    if (!String(question.question ?? '').trim()) problems.push(`Question ${index + 1} is empty.`);
    if (!String(question.default ?? '').trim()) problems.push(`Question ${index + 1} has no suggested default.`);
    if (seen.get(question.topic)?.source !== 'open') problems.push(`Question ${index + 1} is about "${question.topic}", which the brief doesn't list as open.`);
  });

  if (turn.kind === 'summary' || turn.kind === 'done') {
    if (open.length) problems.push(`"${turn.kind}" while topics are still open: ${open.join(', ')}.`);
    if (unresolved.length) problems.push(`"${turn.kind}" while a conflict is unresolved: ${unresolved.map((conflict) => conflict.text).join('; ')}.`);
    if (questions.length) problems.push(`A ${turn.kind} asks no questions.`);
  } else if ((open.length || unresolved.length) && !questions.length) {
    problems.push('Something is still open, so the reply must ask about it (with a default), including after a side answer or a redirect.');
  }
  if (turn.kind === 'done' && state.lastKind !== 'summary') problems.push('"done" only after the user has seen and confirmed a summary.');
  if (turn.kind === 'questions' && !open.length && !unresolved.length) problems.push('Nothing is open: give the summary instead of more questions.');
  return problems;
}

export function nextState(state, turn) {
  const open = new Set(openTopics(turn.brief));
  const asked = new Set([...state.pending, ...(turn.questions ?? []).map((question) => question.topic)]);
  return {
    turns: [...state.turns, turn],
    questionsAsked: state.questionsAsked + newQuestions(turn, state).length,
    pending: [...asked].filter((id) => open.has(id)),
    brief: turn.brief,
    lastKind: turn.kind,
  };
}

/** Topics still open in a brief. */
export function openTopics(brief) {
  return (brief?.topics ?? []).filter((topic) => topic.source === 'open').map((topic) => topic.id);
}
