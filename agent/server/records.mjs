/*
 * Readers for the plain-text records the sandbox scripts write: the pilot's and the fixer's
 * summary.txt (agent/pilot/summarize.cjs) and the review loop's loop.txt (run-loop.sh). Plain
 * code, no guessing: a line that isn't there gives null.
 */

const number = (text) => (text == null ? null : Number(text));

/** summary.txt → { model, exitStatus, minutes, modelMinutes, costUsd, result, toolCalls } */
export function readSummary(text) {
  const source = String(text ?? '');
  const field = (pattern) => source.match(pattern)?.[1] ?? null;
  const minutes = source.match(/^minutes:\s*(\d+(?:\.\d+)?)(?:\s*\(model time (\d+(?:\.\d+)?) min\))?/m);
  return {
    model: field(/^model:\s*(\S+)/m),
    exitStatus: number(field(/^exit status:\s*(\d+)/m)),
    minutes: number(minutes?.[1]),
    modelMinutes: number(minutes?.[2]),
    costUsd: number(field(/^cost at API prices \(USD\):\s*([\d.]+)/m)),
    result: field(/^result:\s*(.+)$/m),
    toolCalls: field(/tool calls:\s*(.+)$/m),
  };
}

/**
 * One line of loop.txt → a loop event:
 *   { kind: 'start', builder, reviewer }                         "loop: <slug>, builder sonnet, reviewer opus, …"
 *   { kind: 'review', round, accepted, codeChecks, failed, unsure, major, minor, costUsd }
 *   { kind: 'fix', round, minutes, modelMinutes, costUsd }
 *   { kind: 'end', accepted, fixRounds }                         "loop: accepted after 2 fix rounds"
 *   { kind: 'finished' }                                         "loop: finished …"
 */
export function readLoopLine(line) {
  const text = String(line ?? '').trim();
  let match = text.match(/^loop: (\S+), builder (\w+), reviewer (\w+)/);
  if (match) return { kind: 'start', slug: match[1], builder: match[2], reviewer: match[3] };
  match = text.match(/^round (\d+) review: (accepted|fix) · code checks (pass|FAIL) · failed (.+?) · unsure (.+?) · (\d+) major, (\d+) minor problems(?: · cost at API prices \(USD\): ([\d.]+))?/);
  if (match) {
    const list = (value) => (value === 'none' ? [] : value.split(',').map((item) => item.trim()));
    return {
      kind: 'review',
      round: Number(match[1]),
      accepted: match[2] === 'accepted',
      codeChecks: match[3] === 'pass',
      failed: list(match[4]),
      unsure: list(match[5]),
      major: Number(match[6]),
      minor: Number(match[7]),
      costUsd: number(match[8]),
    };
  }
  match = text.match(/^fix round (\d+):(.*)$/);
  if (match) {
    const summary = readSummary(match[2].replace(/(minutes:|cost at)/g, '\n$1'));
    return { kind: 'fix', round: Number(match[1]), minutes: summary.minutes, modelMinutes: summary.modelMinutes, costUsd: summary.costUsd };
  }
  match = text.match(/^loop: accepted after (\d+) fix rounds?/);
  if (match) return { kind: 'end', accepted: true, fixRounds: Number(match[1]) };
  match = text.match(/^loop: (\d+) fix rounds done/);
  if (match) return { kind: 'end', accepted: false, fixRounds: Number(match[1]) };
  if (/^loop: finished/.test(text)) return { kind: 'finished' };
  return null;
}

export function readLoop(text) {
  return String(text ?? '').split('\n').map(readLoopLine).filter(Boolean);
}

/** A run folder's time stamp (…-20261212-2141 or …-20261211-0226) → ISO date-time, or null. */
export function stampOf(name) {
  const match = String(name).match(/(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})?/);
  if (!match) return null;
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] ?? '00'}`;
}
