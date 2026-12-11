// Writes summary.txt next to a pilot run's transcript.jsonl: minutes, messages, tool calls,
// tokens and cost at API prices. Usage: node summarize.cjs <transcript.jsonl> <model> <minutes> <exit status>
const fs = require("fs");
const [file, model, minutes, status] = process.argv.slice(2);
const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
// The last result line holds the totals of the whole run: modelUsage (per model) and
// total_cost_usd. Its `usage` and `num_turns` only cover the last turn, so they aren't used.
const result = lines.filter((line) => line.type === "result").pop() ?? {};
const assistant = lines.filter((line) => line.type === "assistant");
const tools = {};
assistant.forEach((line) => line.message.content.forEach((part) => { if (part.type === "tool_use") tools[part.name] = (tools[part.name] ?? 0) + 1; }));
const usage = Object.entries(result.modelUsage ?? {}).map(([name, u]) =>
  `${name}: input ${u.inputTokens}, cache writes ${u.cacheCreationInputTokens}, cache reads ${u.cacheReadInputTokens}, output ${u.outputTokens} (thinking ${u.thinkingTokens ?? "?"}), $${u.costUSD}`);
const out = [
  `model: ${model}`,
  `exit status: ${status}${status === "124" || status === "137" || status === "143" ? " (stopped by the time limit)" : ""}`,
  `minutes: ${minutes} (model time ${Math.round((result.duration_api_ms ?? 0) / 60000)} min)`,
  `assistant messages: ${assistant.length}; tool calls: ${Object.entries(tools).map(([name, count]) => `${name} ${count}`).join(", ")}`,
  `cost at API prices (USD): ${result.total_cost_usd ?? "?"}`,
  ...usage,
  `result: ${result.subtype ?? "none"}`,
].join("\n");
fs.writeFileSync(file.replace(/transcript\.jsonl$/, "summary.txt"), out + "\n");
console.log(out);
