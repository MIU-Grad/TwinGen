/*
 * The part editor on Mock (D18): a saved edit is given back instead of calling Claude. It goes
 * through the same checks as a live one, so it only fits the line it was made on; on any other
 * part the reply says which one to click.
 */
import { mockSet, wait } from '../server/mock.mjs';

const THINKING_MS = 1500;

export function mockEditEngine({ setId, delayMs = THINKING_MS }) {
  const { data } = mockSet('partEditor', setId);
  return {
    async send(_text, { line, target, targets = [target] }) {
      await wait(delayMs);
      const base = line.replace(/-edited(-\d+)?$/, '');
      const saved = targets.length === 1 && data.edits.find((edit) => edit.station === target.station && edit.machine === target.machine && base === data.line);
      if (saved) return { output: structuredClone(saved.reply), costUsd: 0 };
      const known = data.edits.map((edit) => `${edit.station.toUpperCase()} › ${edit.machine}`).join(', ');
      return { output: { kind: 'refuse', message: `The part editor runs on Mock, which only knows saved edits of ${data.line}: ${known}. Choose Subscription for it on the Crew page to change any part.` }, costUsd: 0 };
    },
  };
}
