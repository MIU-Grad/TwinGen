# The spec writer (D16, D27, D35)

The second role of the Station Builder: it turns the clarifier's **brief** into the station's
**spec** (`src/spec/station-spec.schema.json`), the document the user approves before anything is
built, and changes it when the user asks (D12). See `docs/STATION_BUILDER_AGENT.md`, section 24.

- **The model writes; plain code decides.** After every reply, `checks.mjs` runs the validator
  (`src/spec/validateSpec.js`) and four more layers. **The brief kept:** the cycle time, floor
  size, robot kinds, product size, screw count and scrap rate the brief settled are in the spec,
  unless an assumption points at the value and says why. **Testable:** the code criteria the build
  loop needs are there, plus a reviewer criterion and a part-placement check. **Guesses listed:**
  every topic the clarifier assumed has an assumption on the "Things I guessed" card.
  **Ownership:** the station id is new and never changes; neighbours exist.
- **Repairs are patches.** Problems go back as a `<checker>` message (at most 3 rounds; the
  validator's warnings once); the writer answers with JSON Patch operations, not a whole new spec.
- **Changes are patches too (D12).** "Make it 10 s per carton" comes back as a patch; code
  applies it, checks it and lists the before/after in words ("Acceptance › Cycle time › Target:
  12 → 10"); the user accepts it (revision n + 1) or not. Approving sets the status and marks
  every guess as checked.
- **The program owns some fields:** the format, `meta.status`, `meta.revision`, the units,
  `meta.id` once a spec exists, and every assumption's `confirmed`. Whatever a reply says, code
  sets them, so no request (or injected text) can approve a spec or confirm its guesses.
- **Model-independent and stateless:** one system prompt (`SPEC_WRITER.md` with the format, the
  handbook's spec-relevant sections, the approved ST2 spec as a worked example and the stations
  that exist, about 30,000 tokens, cached), **no tools**, one plain-text JSON reply per call. Each
  call carries the brief, the current spec and the request, so nothing depends on a chat history.
  Until step 12 the engine is the clarifier's (`claude -p` with every tool off); in step 12 a
  LangChain chat model through OpenRouter takes its place (D30).

| File | What it does |
|---|---|
| `SPEC_WRITER.md`, `prompt.mjs` | The instructions, and the system prompt built from them and the repo's own files. |
| `checks.mjs` | The checks on every spec, and the readers that take numbers out of the brief's words. |
| `patch.mjs` | Applies JSON Patch operations; before/after in words. |
| `writer.mjs` | The loop: write, repair, propose a change, accept, approve. |
| `write.mjs`, `write.sh` | Turn a brief into a spec and change it in the terminal (`write.sh` runs it in the sandbox). |
| `cases/*.json` | Seven test briefs (the clarifier's seven test conversations, Sonnet's final briefs), with scripted change requests. |
| `run-tests.mjs`, `run-tests.sh`, `score.mjs` | Run and score the test cases (`run-tests.sh` runs them in the sandbox). |
| `spec-writer.test.mjs` | Unit tests (`npm test`), with a fake model. |
| `json-hook.mjs`, `register-json.mjs` | Let plain Node import the validator, which imports its schema the Vite way. |

## Running it

Signed in like the pilot (`agent/pilot/README.md`: a `claude setup-token` token in
`~/.config/twingen-pilot/token.env`). The container is the pilot's image with only
`api.anthropic.com` reachable; the repo's `agent/` and `src/` are mounted read-only.

```bash
agent/clarifier/chat.sh                                   # talk to the clarifier → runs/chat-…/brief.json
agent/spec-writer/write.sh agent/clarifier/runs/chat-…/brief.json   # → the spec, then type changes
agent/spec-writer/write.sh agent/spec-writer/cases/3-springs.json   # a test brief works too
agent/spec-writer/run-tests.sh sonnet                     # the seven test cases
agent/spec-writer/run-tests.sh opus -- --cases labelling,battery-pack
```

Records go to `agent/spec-writer/runs/` (git-ignored): every call's cost and time, the checker's
problems, and each revision of the spec.
