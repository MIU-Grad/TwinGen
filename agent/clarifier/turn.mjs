/*
 * One clarifier turn: the structured reply the model gives after every user message, and the
 * plain-code rules it must keep (D33, D40). The model writes the reply; this file decides whether
 * the reply is allowed. Same rules for every model and every provider.
 *
 *   turnSchema()                      → the JSON Schema the model's reply is held to
 *   checkTurn(turn, state)            → [problem, …] (empty when the turn keeps every rule)
 *   nextState(state, turn)            → the conversation state after an accepted turn
 *
 * The brief covers a whole line (brief.mjs has its shape): the line's topics once, and each
 * listed station's topics once per station. Topics, questions and conflicts name a topic by its
 * id plus its station ('' for a line topic); the state keys them with topicKey().
 *
 * The rule that keeps a line a line: a station once in the brief can't silently disappear. Before
 * D40 the clarifier asked about one station, so a description of several was merged into one;
 * now merging or dropping a station needs a conflict on the `stations` topic, answered by the user.
 */
import { BRIEF_TOPIC_IDS, LINE_TOPIC_IDS, MAX_QUESTIONS_PER_TURN, SOURCES, STATION_TOPIC_IDS, TOPIC_BY_ID, maxQuestions } from './checklist.mjs';
import { topicKey, upgradeBrief } from './brief.mjs';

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

/** A station's id in the brief: also its folder name and manifest id later, so lower-case. */
const STATION_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function turnSchema() {
  const topicId = { type: 'string', enum: BRIEF_TOPIC_IDS };
  const stationRef = { type: 'string', description: "The station's id for a station topic; '' for a line topic." };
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
          required: ['topic', 'station', 'question', 'default'],
          properties: { topic: topicId, station: stationRef, question: { type: 'string' }, default: { type: 'string' } },
        },
      },
      brief: {
        type: 'object',
        additionalProperties: false,
        required: ['station', 'stations', 'topics', 'conflicts', 'notes'],
        properties: {
          station: { type: 'string', description: 'A short working title for the line (for a line of one station, the station).' },
          stations: {
            type: 'array',
            description: 'The stations of the line in flow order; every station the user names is its own entry. Empty until known.',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['id', 'code', 'name'],
              properties: {
                id: { type: 'string', description: 'Lower-case id, e.g. dough-press; never changed once given.' },
                code: { type: 'string', description: 'Short code, e.g. ST1.' },
                name: { type: 'string' },
              },
            },
          },
          topics: {
            type: 'array',
            description: 'Every line topic once (station ""), then every station topic once for each listed station.',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['id', 'station', 'source', 'value'],
              properties: {
                id: topicId,
                station: stationRef,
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
                topics: {
                  type: 'array',
                  items: { type: 'object', additionalProperties: false, required: ['topic', 'station'], properties: { topic: topicId, station: stationRef } },
                },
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
 * reopened by a conflict and asked again is new. `pending` holds topic keys (topicKey()).
 */
export function initialState() {
  return { turns: [], questionsAsked: 0, pending: [], brief: null, lastKind: null };
}

const keyOf = (entry) => topicKey(entry?.topic ?? entry?.id, entry?.station ?? '');

/** How a topic key reads in a problem: "cycleTime" or "cycleTime" of station "oven". */
function named(key) {
  const [station, topic] = key.includes('/') ? key.split('/') : ['', key];
  return station ? `"${topic}" of station "${station}"` : `"${topic}"`;
}

/** The questions of a turn that aren't repeats of still-unanswered ones. */
export function newQuestions(turn, state) {
  return (turn.questions ?? []).filter((question) => !state.pending.includes(keyOf(question)));
}

/** The stations a brief lists, and what is wrong with the list. */
function checkStations(brief, problems) {
  const stations = Array.isArray(brief?.stations) ? brief.stations : [];
  if (!Array.isArray(brief?.stations)) problems.push('The brief has no "stations" list. List the line\'s stations in order (empty only while they are unknown).');
  const ids = new Set();
  stations.forEach((station, index) => {
    const at = `Station ${index + 1}`;
    if (!STATION_ID.test(String(station?.id ?? ''))) problems.push(`${at} has the id "${station?.id}"; use lower-case letters, digits and dashes (e.g. dough-press).`);
    else if (ids.has(station.id)) problems.push(`${at} has the id "${station.id}", which another station has.`);
    ids.add(station?.id);
    if (!String(station?.name ?? '').trim()) problems.push(`${at} has no name.`);
    if (!String(station?.code ?? '').trim()) problems.push(`${at} has no code.`);
  });
  return stations;
}

export function checkTurn(turn, state) {
  const problems = [];
  if (!turn || typeof turn !== 'object') return ['The reply is not an object in the required format.'];
  if (!KINDS.includes(turn.kind)) problems.push(`"kind" must be one of ${KINDS.join(', ')}.`);
  if (typeof turn.reply !== 'string' || !turn.reply.trim()) problems.push('"reply" is empty.');
  const questions = Array.isArray(turn.questions) ? turn.questions : [];
  const topics = Array.isArray(turn.brief?.topics) ? turn.brief.topics : [];
  const conflicts = Array.isArray(turn.brief?.conflicts) ? turn.brief.conflicts : [];
  const stations = checkStations(turn.brief, problems);
  const stationIds = new Set(stations.map((station) => station.id));

  // The brief lists every line topic once, and every station topic once for each station.
  const seen = new Map();
  topics.forEach((topic) => {
    const station = topic.station ?? '';
    const key = topicKey(topic.id, station);
    if (!BRIEF_TOPIC_IDS.includes(topic.id)) return problems.push(`The brief has an unknown topic "${topic.id}".`);
    if (LINE_TOPIC_IDS.includes(topic.id) && station) return problems.push(`"${topic.id}" is a line topic: give it once, with station "".`);
    if (STATION_TOPIC_IDS.includes(topic.id) && !station) return problems.push(`"${topic.id}" is a station topic: give it once for each station, with that station's id.`);
    if (station && !stationIds.has(station)) return problems.push(`Topic ${named(key)} is for a station the brief doesn't list.`);
    if (seen.has(key)) return problems.push(`The brief lists topic ${named(key)} twice.`);
    seen.set(key, topic);
  });
  const expected = [...LINE_TOPIC_IDS, ...stations.flatMap((station) => STATION_TOPIC_IDS.map((id) => topicKey(id, station.id)))];
  const missing = expected.filter((key) => !seen.has(key));
  if (missing.length) {
    problems.push(`The brief is missing topics: ${missing.join(', ')}. List every line topic once and every station topic once per station, every turn.`);
  }

  seen.forEach((topic, key) => {
    if (!SOURCES.includes(topic.source)) problems.push(`Topic ${named(key)} has an unknown source "${topic.source}".`);
    if (topic.source !== 'open' && !String(topic.value ?? '').trim()) problems.push(`Topic ${named(key)} is ${topic.source} but has no value.`);
    if (topic.source === 'assumed' && TOPIC_BY_ID[topic.id].ask === 'always') problems.push(`Topic ${named(key)} can't be assumed: only the user can settle it. Ask.`);
  });
  const stationList = seen.get('stations');
  if (stationList && stationList.source !== 'open' && !stations.length) problems.push('"stations" is settled but the brief lists no stations.');

  // Settled answers don't silently change: a user's answer is reopened only by a listed conflict,
  // and is never replaced by an assumption.
  const before = upgradeBrief(state.brief);
  const old = new Map((before?.topics ?? []).map((topic) => [keyOf(topic), topic]));
  const inConflict = new Set(conflicts.flatMap((conflict) => (conflict.topics ?? []).map(keyOf)));
  seen.forEach((topic, key) => {
    const previous = old.get(key);
    if (!previous || !['user', 'accepted'].includes(previous.source)) return;
    if (topic.source === 'assumed') problems.push(`Topic ${named(key)} was settled by the user; it can't become an assumption.`);
    if (topic.source === 'open' && !inConflict.has(key)) problems.push(`Topic ${named(key)} was settled by the user; reopen it only through a listed conflict.`);
  });

  // Every station stays its own station: one in the brief before can only go through a conflict
  // on "stations", which the user answers (never merged or dropped quietly).
  const gone = (before?.stations ?? []).filter((station) => !stationIds.has(station.id));
  if (gone.length && !inConflict.has('stations')) {
    problems.push(`Station${gone.length > 1 ? 's' : ''} ${gone.map((station) => `"${station.id}"`).join(', ')} ${gone.length > 1 ? 'were' : 'was'} in the brief and ${gone.length > 1 ? 'are' : 'is'} gone. Every station the user named stays its own station; to merge or drop one, list a conflict on "stations" and ask the user.`);
  }

  conflicts.forEach((conflict, index) => {
    if (!conflict.topics?.length) problems.push(`Conflict ${index + 1} names no topics.`);
    (conflict.topics ?? []).forEach((ref) => {
      if (!BRIEF_TOPIC_IDS.includes(ref?.topic)) problems.push(`Conflict ${index + 1} names an unknown topic "${ref?.topic}".`);
    });
    if (conflict.resolved && !String(conflict.resolution ?? '').trim()) problems.push(`Conflict ${index + 1} is resolved but says nothing about how.`);
  });

  const open = [...seen.entries()].filter(([, topic]) => topic.source === 'open').map(([key]) => key);
  const unresolved = conflicts.filter((conflict) => !conflict.resolved);

  // Questions: few, each about an open topic, each with a default. A line may ask a few more.
  const limit = maxQuestions(Math.max(1, stations.length));
  if (questions.length > MAX_QUESTIONS_PER_TURN) problems.push(`${questions.length} questions in one reply; at most ${MAX_QUESTIONS_PER_TURN}.`);
  const total = state.questionsAsked + newQuestions(turn, state).length;
  if (total > limit) {
    problems.push(`That makes ${total} questions in this conversation; at most ${limit} for ${Math.max(1, stations.length)} station(s). Assume the rest and write them down.`);
  }
  questions.forEach((question, index) => {
    if (!String(question.question ?? '').trim()) problems.push(`Question ${index + 1} is empty.`);
    if (!String(question.default ?? '').trim()) problems.push(`Question ${index + 1} has no suggested default.`);
    const key = keyOf(question);
    if (seen.get(key)?.source !== 'open') problems.push(`Question ${index + 1} is about ${named(key)}, which the brief doesn't list as open.`);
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
  const asked = new Set([...state.pending, ...(turn.questions ?? []).map(keyOf)]);
  return {
    turns: [...state.turns, turn],
    questionsAsked: state.questionsAsked + newQuestions(turn, state).length,
    pending: [...asked].filter((key) => open.has(key)),
    brief: turn.brief,
    lastKind: turn.kind,
  };
}

/** Keys of the topics still open in a brief ('layout', 'oven/cycleTime'). */
export function openTopics(brief) {
  return (brief?.topics ?? []).filter((topic) => topic.source === 'open').map(keyOf);
}
