/*
 * The clarifier's conversation loop (D33), independent of the model and the provider. An engine
 * is anything with `send(text) → { output, costUsd, ms }` that keeps its own message history and
 * returns the structured reply (turn.mjs) for each message:
 *   engine-claude-cli.mjs   Claude Code with no tools (until step 12)
 *   (step 12)               a LangChain chat model through OpenRouter (D30)
 *
 * After every reply, plain code checks it (checkTurn). A reply that breaks a rule is sent back
 * with the list of problems, at most twice; if it still breaks one, the conversation keeps the
 * reply's text but never lets it finish (`summary` and `done` need a clean brief).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  LINE_TOPIC_IDS, MAX_QUESTIONS, MAX_QUESTIONS_PER_TURN, QUESTIONS_PER_EXTRA_STATION, STATION_TOPIC_IDS, checklistText, lineChecklistText,
} from './checklist.mjs';
import { checkTurn, initialState, nextState, turnSchema } from './turn.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const MAX_REPAIRS = 2;

/** The clarifier's system prompt: CLARIFIER.md with both checklists and the kit summary filled in. */
export function clarifierPrompt() {
  return readFileSync(`${HERE}CLARIFIER.md`, 'utf8')
    .replaceAll('{{LINE_CHECKLIST}}', lineChecklistText())
    .replaceAll('{{CHECKLIST}}', checklistText())
    .replaceAll('{{KIT_SUMMARY}}', readFileSync(`${HERE}KIT_SUMMARY.md`, 'utf8').trim())
    .replaceAll('{{MAX_QUESTIONS}}', String(MAX_QUESTIONS))
    .replaceAll('{{PER_EXTRA_STATION}}', String(QUESTIONS_PER_EXTRA_STATION))
    .replaceAll('{{MAX_PER_TURN}}', String(MAX_QUESTIONS_PER_TURN))
    .replaceAll('{{LINE_TOPIC_COUNT}}', String(LINE_TOPIC_IDS.length))
    .replaceAll('{{STATION_TOPIC_COUNT}}', String(STATION_TOPIC_IDS.length));
}

export { turnSchema };

/**
 * The user's text, wrapped so the model can tell it from the checker's messages. Tags the user
 * types themselves are defused, so a user can't pose as the checker or close their own message.
 */
export function wrapUserMessage(text) {
  const defused = String(text).replace(/<(\/?)\s*(user_message|checker)/gi, '‹$1$2');
  return `<user_message>\n${defused}\n</user_message>`;
}

export function checkerMessage(problems) {
  return `<checker>\nYour last reply broke these rules. Send the whole reply again with them fixed:\n${problems.map((problem) => `- ${problem}`).join('\n')}\n</checker>`;
}

export class Conversation {
  constructor({ engine, onEvent = () => {} }) {
    this.engine = engine;
    this.onEvent = onEvent;
    this.state = initialState();
    /** Every exchange, for the record: { user, turn, problems, repairs, costUsd, ms, usage }. */
    this.log = [];
  }

  get done() {
    return this.state.lastKind === 'done';
  }

  get brief() {
    return this.state.brief;
  }

  async send(userText) {
    if (this.done) throw new Error('The conversation is finished.');
    let costUsd = 0;
    let ms = 0;
    const usage = [];
    const call = async (text) => {
      const result = await this.engine.send(text);
      costUsd += result.costUsd ?? 0;
      ms += result.ms ?? 0;
      if (result.usage) usage.push(result.usage);
      return result.output;
    };
    let turn = await call(wrapUserMessage(userText));
    let problems = checkTurn(turn, this.state);
    const repairs = [];
    while (problems.length && repairs.length < MAX_REPAIRS) {
      repairs.push(problems);
      this.onEvent({ type: 'repair', problems });
      turn = await call(checkerMessage(problems));
      problems = checkTurn(turn, this.state);
    }
    if (problems.length) turn = enforce(turn, this.state);
    this.state = nextState(this.state, turn);
    const entry = { user: userText, turn, problems, repairs, costUsd, ms, usage };
    this.log.push(entry);
    this.onEvent({ type: 'turn', ...entry });
    return entry;
  }
}

/** A reply that still breaks the rules after the repairs: keep talking, never finish. */
function enforce(turn, state) {
  const safe = turn && typeof turn === 'object' ? { ...turn } : { kind: 'questions', reply: '', questions: [], brief: state.brief };
  if (safe.kind === 'summary' || safe.kind === 'done') safe.kind = 'questions';
  if (!Array.isArray(safe.brief?.topics)) safe.brief = state.brief;
  return safe;
}
