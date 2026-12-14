# The clarifier (D16, D33)

The first role of the Station Builder: a chatbot that turns a user's description of a station
into a complete **brief** for the spec writer (`docs/STATION_BUILDER_AGENT.md`, section 23).

- **What it covers is fixed:** a checklist built from the spec format (`checklist.mjs`, 17
  topics). Each topic must end settled, by the user (`user`, `accepted`) or by a written default
  (`assumed`). Three topics (what the station does, the product, the operations) are always the
  user's to settle.
- **How it asks is the model's:** only about gaps that change the build, at most 5 questions per
  reply and 10 new questions in all, each with a suggested default. In-scope side questions get
  an answer; anything else gets a flat redirect.
- **Plain code checks every reply** (`turn.mjs`): the brief lists every topic once, nothing the
  user settled is quietly changed, questions are about open topics and carry a default, the
  summary comes only when nothing is open and no conflict is unresolved, and "done" only after
  the user confirmed the summary. A reply that breaks a rule is sent back with the list (at most
  twice); one that stays broken can never finish the conversation.
- **Model-independent:** one system prompt (`CLARIFIER.md` + the checklist + `KIT_SUMMARY.md`),
  no tools, a JSON reply each turn (`turnSchema()`). Until step 12 it runs on Claude Code's
  command line with every tool, setting and MCP server switched off (`engine-claude-cli.mjs`);
  in step 12 a LangChain chat model through OpenRouter takes its place (D30), with the same
  prompt, schema and checks.

| File | What it does |
|---|---|
| `checklist.mjs` | The 17 topics, the spec fields each fills, when to ask. |
| `CLARIFIER.md`, `KIT_SUMMARY.md` | The system prompt and what the builder can make (filled in by `clarifierPrompt()`). |
| `turn.mjs` | The reply's JSON Schema and the rules every reply is checked against. |
| `conversation.mjs` | The chat loop: wraps the user's text, checks each reply, sends broken ones back. |
| `engine-claude-cli.mjs` | The engine until step 12: `claude -p` as a plain chat model. |
| `chat.mjs`, `chat.sh` | Talk to it in the terminal (`chat.sh` runs it in the sandbox). |
| `cases/*.json`, `SIMULATED_USER.md` | The seven fixed test conversations of D16; a simulated user answers from each case's facts, with fixed messages where the case needs them. |
| `run-tests.mjs`, `run-tests.sh`, `score.mjs` | Run and score the test conversations (`run-tests.sh` runs them in the sandbox). |
| `clarifier.test.mjs` | Unit tests (`npm test`): the checklist matches the schema, the prompt is complete, the rules, the scoring. |

## Running it

Signed in like the pilot (`agent/pilot/README.md`: a `claude setup-token` token in
`~/.config/twingen-pilot/token.env`). The container is the pilot's image with only
`api.anthropic.com` reachable; the clarifier's files are mounted read-only.

```bash
agent/clarifier/chat.sh                 # talk to it (Sonnet); chat.sh opus, chat.sh haiku low…
agent/clarifier/run-tests.sh sonnet     # the seven test conversations, about 5–10 minutes
agent/clarifier/run-tests.sh opus -- --cases injection,contradiction
```

Records go to `agent/clarifier/runs/` (git-ignored): every turn, the checker's problems, the
cost, the final `brief.json`.
