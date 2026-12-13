/*
 * Reads a Claude Code stream-json transcript (the pilot's and the fixer's transcript.jsonl) one
 * line at a time, into the few things the build screen shows: what the agent is doing now, how
 * long it has run, and the cost so far. Used live (tailing the file while the sandbox runs) and
 * to make the mock set's replay.
 *
 *   readLine(line) → { at, kind: 'tool' | 'say' | 'result', tool?, text, costUsd? } | null
 */

const WORK = /^\/work\/(src\/)?/;
const short = (text, length = 96) => {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
};
const file = (value) => String(value ?? '').replace(WORK, '').replace(/^station\/generated\/[^/]+\//, '');

/** One tool call in plain words: "Read kit/HANDBOOK.md", "Ran npm run verify -- …". */
export function describeTool(name, input = {}) {
  switch (name) {
    case 'Read': return `Read ${file(input.file_path)}`;
    case 'Write': return `Wrote ${file(input.file_path)}`;
    case 'Edit': return `Edited ${file(input.file_path)}`;
    case 'Bash': return `Ran ${short(String(input.command ?? '').replace(/^cd \S+\s*(&&|;)\s*/, ''), 88)}`;
    case 'Monitor': return `Watching ${short(input.description ?? input.command ?? 'a background task', 80)}`;
    case 'Grep': return `Searched for ${short(input.pattern, 60)}`;
    case 'Glob': return `Listed ${short(input.pattern, 60)}`;
    case 'Task': case 'Agent': return `Started a helper: ${short(input.description, 70)}`;
    case 'ScheduleWakeup': return 'Waiting for a background task';
    default: return name;
  }
}

export function readLine(line) {
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    return null;
  }
  const at = event.timestamp ?? event.written_at ?? null;
  if (event.type === 'assistant') {
    const content = event.message?.content ?? [];
    const tool = content.find((part) => part.type === 'tool_use');
    if (tool) return { at, kind: 'tool', tool: tool.name, text: describeTool(tool.name, tool.input) };
    const said = content.filter((part) => part.type === 'text').map((part) => part.text).join(' ');
    if (said.trim()) return { at, kind: 'say', text: short(said, 200) };
    return null;
  }
  if (event.type === 'result') {
    return { at, kind: 'result', text: event.subtype === 'success' ? 'Finished its turn' : `Stopped: ${event.subtype}`, costUsd: event.total_cost_usd ?? null };
  }
  return null;
}

/** A whole transcript's text → events, oldest first. */
export function readTranscript(text) {
  return String(text).split('\n').filter(Boolean).map(readLine).filter(Boolean);
}
