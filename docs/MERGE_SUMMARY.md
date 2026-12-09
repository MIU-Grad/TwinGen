# Merging DT_station_gen into TwinGen: full summary

Last updated: 9 December 2026. Branch: `merge/dt-station-gen` (19 commits on top of `main`, not pushed).

This document covers everything done in the merge, from the first inventory to the last UI change: what was brought over from DT_station_gen, how it fits into TwinGen, what works today, what does not, and how to try it yourself. The design rationale lives in [STATION_BUILDER_AGENT.md](STATION_BUILDER_AGENT.md) (section 21 and decisions D28 to D33); this is the readable overview.

---

## At a glance

| Area | Status |
|---|---|
| Component library (77 components, 32 ops, products) on TwinGen's kit | Works |
| Spec format, compiler, generated station folders | Works; 2 converted lines (12 scenes) pass `npm run verify` |
| DT's checks inside TwinGen's verify report | Works |
| LLM layer (Claude API, OpenAI, Mock), cache, ledger, spending caps | Works on Mock; OpenAI key is in place; **no live call has been made yet** |
| Station Builder page: 4 steps (Crew, Brief, Documents, Build) | Works |
| Meet the crew: guided walkthrough, presets, per-role model choice | Works |
| Spec extraction crew (Clarifier, Spec writer) | Works; plain code, the model only words the questions |
| Builder with approval gates, checks, Fixer, Part editor | Works in the scripted $0 rehearsal the tests use; live building not yet tried |
| `npm run demo` (whole flow in the terminal, $0) | Works |
| Simulation crew (SimPy) | Not built; DT's work archived untouched |
| Visual reviewer | Not built; its text critic is kept as a hidden helper |
| LangGraph | Not used yet; the orchestrator already uses its node names |
| Component gallery, benchmark runner | Not brought over (see section 6) |
| Safety net: tests, lint, build, scene fingerprints | All green; every hand-written scene identical to `main` |

---

## 1. Starting point

**TwinGen** is our digital twin app: hand-written stations built on a shared kit (`src/station/kit/`), each described by a `spec.json`, shown in a 3D twin page.

**DT_station_gen** (a project from the Intelligent Agents course, used read-only) had a generic component library, a compiler from a line description to running stations, a three-document spec flow (brief, constitution, plan), an LLM Builder that assembles stations phase by phase, a deterministic reviewer, an editor with undo, recorded model answers for free replays, and a SimPy simulation.

**The goal:** bring DT's generation abilities into TwinGen, so a user can describe a station line in words and the agent builds it as real TwinGen stations, with the user approving every step.

**Rules we set for the merge:**

- The kit stays the one shared base. Generated stations go in `src/station/generated/<slug>/` with a `manifest.js` and run through `cycleStation`.
- `spec.json` is the single source of truth. The handbook is updated with any kit change.
- Every generated station passes `npm run verify`.
- Safety net after every step: tests, lint, build, and scene fingerprints of every hand-written scene at 0, 5, 15, 40 and 100 s must not change.
- Nothing under `src/` imports `agent/`; the agent is reached only through `/api/*`.
- Allowed new dependencies: zod, openai, lucide, fflate. Anything else needs approval (`@anthropic-ai/sdk` is still waiting).
- One commit per item, never push.
- Secrets: never copy DT's `.env`, `.agent-cache/`, `node_modules/` or git history; never print a key; no live model calls without asking.
- Naming: the Clarifier and Spec writer group is the **Spec extraction crew** (never "intake" or "requirement gathering").

---

## 2. How the merge was done, step by step

Every row is one commit. Each one passed the safety net before the next began.

| # | Commit | What it did |
|---|---|---|
| 1 | `5c48435` | **Merge plan.** Inventory of every DT module with a decision (bring in, adapt, leave out) and the conflict it raises; the scene fingerprint turned into a script (`npm run fingerprint`) and a baseline recorded. |
| 2 | `29e482d` | **Component library** copied into `src/station/library/` and rewired onto our kit: geometry, step sequencer, environment, IK and the ABB robot model come from TwinGen; library-only helpers stay local so no existing scene's motion can change. |
| 3 | `db33988` | **Spec format** extended to hold library stations, plus the adapter that turns `spec.json` into DT's build IR. |
| 4 | `60a4ee1` | **Compiler** writes one folder per station with a `manifest.js` (`npm run compile`). DT's printer and lubricant lines converted to `spec.json` (`printer-line-gen`, `lubricant-line-gen`); all 12 scenes pass `npm run verify`. |
| 5 | `525739b` | **Merged checks.** DT's deterministic reviewer runs in `src/verify/library/` and reports in TwinGen's format (check, severity, file, JSON Pointer, hint). |
| 6 | `8104c6e` | **LLM layer** made provider-neutral: Claude API, OpenAI and Mock behind one call; cache, ledger and spending caps per session, per station and in total. |
| 7 | `c92aa88` | Lint fix in the Builder. |
| 8 | `7ffb587` | **Crew as validated data** (zod), settings in `agent/config/`, and the agent API served by a Vite dev plugin. |
| 9 | `060444a` | **Meet the crew page** (`agent.html`); the user's crew choices kept local (git-ignored). |
| 10 | `21c1e5c` | **Spec extraction crew:** deterministic Clarifier and Spec writer with JSON Patch, undo and approve; the New station page. |
| 11 | `8f0c35a` | **Orchestrator** (LangGraph node names), Builder approval gates showing `spec.json` diffs, checks, Fixer loop, Part editor; the run page. |
| 12 | `181801d` | **`npm run demo`:** the whole flow end to end in the terminal at $0; `docs/demo.md`. |
| 13 | `1f35956` | **SimPy archived** untouched in `archive/dt-station-gen-sim/` for the future Simulation crew. |
| 14 | `633a43f` | **Docs:** handbook section 3.5 on library stations, design notes 21.2 to 21.10, decisions D28 to D33; the generated-line test now covers every generated line. |
| 15 | `4a6e577` | **Project rule 6 fix:** catalog names the Spec extraction crew used moved to `agent/extraction/library.json`; demo lint fix. |
| 16 | `bfc10a1` | **Meet the crew redesign:** a section per crew with its own robot; fixed the yellow Simulation icons; the No key note made red. |
| 17 | `884811c` | **Four-step wizard** (Crew, Brief, Documents, Build) with a stepper and Next; teal accent replaces cyan. |
| 18 | `bf1e2a3` | **Guided walkthrough** on Meet the crew that fits the screen; stepper centred; View template scene button; status labels removed. |
| 19 | `7f0c959` | **GPT-5.4 nano preset** and the OpenAI key wired in. |

Size of the branch: 675 files changed, about 125,000 lines added. Most of that is data: 242 recorded model answers, 45 benchmark files, and the 173-file component library.

---

## 3. What TwinGen has now

### 3.1 Component library (`src/station/library/`, 173 files)

- 77 components (conveyors, robots, machines, fixtures, station furniture, tools), 32 ops, products (printer, jerry can, carton, foam, parametric shapes, GLB models), station and line runtimes.
- Built on TwinGen's kit. Duplicates were not copied: geometry, step sequencer, environment, IK and the ABB IRB 6760 model all come from TwinGen.
- `library/runtime/` wraps a compiled build in TwinGen's standard station interface (`LibraryStation`, `LibraryLine`, `IndexingCycle`).

### 3.2 Spec format and compiler

- `spec.json` describes a station; `line.spec.json` describes a line of them. They are the source of truth.
- `src/spec/buildIr.js` turns specs into the build IR; `src/compiler/toSpec.js` goes the other way.
- `src/compiler/emitTwinGen.js` and `writeTwinGen.js` write `src/station/generated/<line>/`, one folder per station plus the full line, each with a `manifest.js`. The writer refuses to overwrite files it did not write, and removes generated files that are no longer produced.
- `npm run compile` rebuilds every generated folder. `--import x.factory.json --as <folder>` converts a DT line first.
- The twin page lists generated lines after the hand-written scenes.
- A test checks that every generated folder equals what the compiler would write from its specs.

### 3.3 Checks

- DT's reviewer runs in `src/verify/library/`. `src/verify/LibraryChecks.js` reports in TwinGen's format, and `validateSpec(spec, { library })` runs the checks when asked.
- What they check: schema, catalog, reach, clashes, takt, and a played run.

### 3.4 LLM layer (`agent/llm/`)

- One call for every role. Each role routes to the provider, model and effort chosen on Meet the crew.
- **Providers:** Claude API (Opus, Sonnet, Haiku 5.5), OpenAI (GPT-5.4 mini and nano), Mock.
- **Mock:** replays DT's 242 recordings at $0. Recordings are found by the same key DT used, so the Builder's prompt text is kept byte for byte.
- **Budget guard:** a call is refused if its worst case (input estimate plus 4,000 output tokens, at the model's price) would pass any cap.
- **Ledger:** every call is written down before anything else happens.
- **Truncation:** a cut-off answer is retried once with twice the output limit.
- **Keys:** read only on the server from `.env` (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`), masked in any error message, never sent to the page.
- **Claude:** the adapter is written but needs `@anthropic-ai/sdk`, which is not installed (approval pending).

### 3.5 The crew (`agent/crew/`)

Plain data, validated with zod. One source for the page, the orchestrator and the LLM routing.

| Crew | Members | Runs on |
|---|---|---|
| Spec extraction crew | Clarifier, Spec writer | Model (Clarifier only words questions) |
| Simulation crew | Sim modeller, Sim validator, Sim fixer, Analyst, Optimizer | Not built yet |
| Scene crew | Builder, Automatic checks, Visual reviewer, Fixer, Part editor | Model, except Automatic checks (plain code, free); Visual reviewer not built |
| Running everything | Orchestrator | Plain code, free |

- Settings (which provider, model and effort per role, and the caps) are saved in `agent/config/crew.json`. That file is local and git-ignored; never `.env`, never `src/`.
- **Presets:** Best quality (Claude Opus 5.5 on every role), Balanced (Sonnet 5.5 builds, Haiku 5.5 talks), GPT-5.4 nano (OpenAI nano on every role at low effort), Custom.
- **Default for a fresh checkout:** every role on Mock, so nothing is spent until someone chooses otherwise.

### 3.6 The agent server (`agent/server/`)

- A Vite plugin serves `/api/*` during `npm run dev`. The run routes load lazily through Vite SSR because the library needs it.
- **Routes:** `/api/crew` (get, save), `/api/llm/status`, `/api/extract/*` (start, message, answer, edit, apply, discard, undo, redo, approve), `/api/run/*` (start, approve, reject, retry, edit, apply, discard, modes).
- Sessions and runs are saved in `.agent-cache/` (git-ignored).

### 3.7 The Station Builder page (`agent.html`, `src/agent-ui/`)

A four-step wizard reached from the twin's "Station Builder" button.

- **Top bar:** brand on the left, the four steps centred, the session spend and a **View template scene** button (opens the twin) on the right.
- **Footer:** Back, where you are, and Next. A step only opens once the one before it is done (hovering a locked step says why), and the page moves on by itself when a step finishes.

**Step 1, Crew (Meet the crew).** A guided walkthrough.
1. "How a station gets built": the flow (Clarify, Spec, You approve, Plan and build, Checks, Fix, looping back until checks pass) and the spending caps.
2. Then each crew in turn: Spec extraction, Simulation, Scene, Orchestrator.

- Each crew has its own robot: a talking round head (Spec extraction), a scanning capsule (Simulation), a square builder head with a camera lens (Scene), a signal tower (Orchestrator).
- The four robots stand at the top next to the title; the crew on screen steps forward onto a lit spot and the others dim. Clicking a robot jumps to it.
- Footer dots and the arrow keys move between stages.
- Each role card shows what it does, its Runs on, Model and (behind the Advanced switch) Effort choices, the price, a red "No key in .env" note when its provider has no key, and what it has spent. Plain-code roles show "Local, free".
- Every stage fits the screen without scrolling at 1440×900 and 1280×760; on phones it stacks into one column.

**Step 2, Brief.** Describe the line (with three example requests to try).
- The Clarifier asks at most 7 questions, each with a one-click default and a "Take the default for the rest" button. You can also chat.
- Coming back later shows your request and the answers it took.

**Step 3, Documents.** The Spec writer's spec as cards:
- Big numbers (rate, takt, stations, line length), a top-view layout sketch, "Things I guessed", a timeline with the takt line, and the rest collapsed.
- **Approve** or **Change something.** A change in chat comes back as a JSON Patch shown before and after; versions keep history with undo and redo.

**Step 4, Build.** Shows the approved line and its stations, the Scene crew and the models it runs on (with a warning if the Builder is on Mock), and how the review goes. Two actions: "Build with the crew", or "Back and edit", which unlocks the documents so you can change them and approve again.
- The Builder works station by station. It runs all three phases (layout, machines, process) for a station, then stops and shows you the finished station: its machines with their settings, and its process steps with their times and step texts. You can change any of those values, approve it, or send it back with a comment and choose which part to redo. The station's `spec.json` diff is still there, folded away. While the Builder works, the page shows which station it is on and what it is doing.
- Then the checks run, and the Fixer repairs what they find (up to 3 rounds) before handing anything left to you.
- On a finished line, the Part editor changes one part from a sentence, as a patch you accept or discard.

**Look and feel.** Dark graphite surfaces, Geist type, one teal accent (`#00c1b6`, Siemens petrol brightened for dark; the current step dot is `#009999`). The same teal now runs through the twin page's interface.

### 3.8 Spec extraction in detail (`agent/extraction/`)

- **Brief** (`brief.js`): the line brief (zod) with line, product, rate, shift, steps, quality, the station plan and notes. Catalog names it needs (conveyors, machine hints) live in `library.json`, so the code stays generic.
- **Reading** (`parse.js`): reads each message in code: product, rate (per hour, minute, shift or day), sizes, steps, length limit, run size, name. It also tells off-topic messages, useful tangents, "you decide", contradictions and prompt injection apart. Injected instructions are stripped before facts are read.
- **Clarifier** (`clarifier.js`): code ranks the gaps by impact (product, steps, rate, size, conveyor, inspection, shift, length limit) and picks the questions; everything else becomes a recorded guess with its JSON Pointer.
  - The model only words the questions, and falls back to templates without one.
  - Its only tools are `readLibrarySummary` and `updateDraft`; the second refuses any field outside its list.
- **Spec writer** (`specWriter.js`): plans one station per step, with the time per unit from the operation, and notes when a step is slower than the takt (the Builder then runs units side by side).
- **Tests:** seven fixed test conversations (vague, detailed, off topic, tangent, "you decide", contradictions, injection) and their guardrails.

### 3.9 Orchestrator and runs (`agent/orchestrator/`)

- A state machine with LangGraph's node names (clarify, spec, approve, build, checks, fix, done) and the same edges and interrupts, so a later port to LangGraph is mechanical.
- `run.js` turns the approved brief into the Builder's job, runs the gates, writes `line.spec.json`, the station specs, `brief.json` and the compiled code, then runs checks and the Fixer.
- New lines get a fresh folder; an existing folder is never reused.

### 3.10 Other pieces

- **`npm run demo`:** the whole flow in the terminal against a temporary folder, in about 2 seconds at $0. `--write` writes the line into `src/` (that line passed `npm run verify`).
- **Benchmarks** (`benchmarks/`): DT's briefs, coverage and findings kept as data and thesis evidence.
- **Archive** (`archive/dt-station-gen-sim/`): DT's SimPy emitter, server routes, KPI overlay and models, byte for byte, with a README. Not imported, linted or tested.
- **Docs:**
  - [STATION_BUILDER_AGENT.md](STATION_BUILDER_AGENT.md): section 21 (inventory, safety net, spec format, crew, Spec extraction, checks, LLM layer, runs, archive, next steps) and decisions D28 to D33.
  - Kit handbook section 3.5 (library stations and generated lines).
  - [demo.md](demo.md).

---

## 4. Changes after the merge (UI feedback rounds)

1. **Spec extraction crew name** applied everywhere (data, page, docs) and saved as a standing rule.
2. **Meet the crew redesign:** the long table became one section per crew with its own robot.
   - Fixed a broken style rule that coloured the Simulation icons yellow and knocked them out of line.
   - Removed the yellow key banner and kept only the small "No key in .env" note, now red.
3. **Four-step wizard** modelled on DT's stepper, with a Next button, steps that open in order, and steps that move on by themselves.
4. **Teal accent** replacing cyan across the builder and twin interfaces.
5. **Guided walkthrough:** overview first, then one crew at a time.
   - The robot of the crew on screen is highlighted; everything fits the screen; the stepper is centred.
   - "Back to the twin" became "View template scene".
   - Every "coming soon", "ready" count and similar status label was removed from the page.
6. **OpenAI key and the GPT-5.4 nano preset**, matching the settings DT ran with. The local session cap is set to $0.50 (total $4.50).
7. **Open the line you built:** after a build, "Open this line in the twin" (and the wizard's last button) goes to `/?scene=<line id>`, so the twin opens the line just generated rather than the scene you had open last. The address is cleared after opening, and the line stays the last scene, so a refresh keeps it. The Scene picker still lists the hand-written lines, the generated lines, the scene files and your drag and drop scenes ("My scenes").
   - Until a line is built, the Build step's bottom button is locked ("Build the line first"), so it can no longer open the last scene by mistake.
   - The build options now say what each builds: "Build with the crew" builds your line; the $0 rehearsal always builds the sample bottling line.
8. **OpenAI credit in the bar** instead of the session spend. OpenAI does not let an API key read the balance, so `.env` gives it (`OPENAI_CREDIT_BALANCE`, read from the billing page, and `OPENAI_CREDIT_AS_OF`). The bar shows that balance less what OpenAI calls made here have cost since. Without those lines it shows what is left of the total spending cap.
9. **Review each station, and a building view.** The Builder now stops once per station instead of once per phase, and shows the station as cards: machines with their settings and process steps with their times and texts, all editable. Your changes are placed and checked again (no model call) before the station is approved; if they break a check, nothing is approved and the card says why. Send back asks which part to redo (layout, machines or process). While a station is being built, the page shows the Builder, the station's name and number, the steps lighting in turn, a timer, and a station taking shape.
10. **Build page without the rehearsal.** The "Bottling rehearsal ($0)" option is gone from the page: it was a scripted practice run that always built the sample bottling line, not yours. It stays in the server only for the automated tests. The Build page was redone around the approved line, and "Back and edit" reopens an approved spec (`POST /api/extract/reopen`).
11. **The station in 3D before you approve it.** Each finished station is compiled on its own by the same compiler as the line, into a git-ignored `src/station/generated/_preview-<run>/` file (no manifest, so the twin's scene list never shows it; the folder goes when the line is written). The review card shows it in a window (`station-preview.html`, the twin's own library runtime) that plays the station on a loop, with Replay, speed, Reload and Full screen. Your hand edits get a fresh preview.

---

## 5. What works (verified)

| What | How it was checked |
|---|---|
| All tests | `npm test`: 2,158 tests in 76 files pass (119 of them for the agent) |
| Lint and build | `npm run lint` clean; `npm run build` succeeds |
| No hand-written scene changed | `npm run fingerprint` compared with the baseline from `main`: every scene identical at 0, 5, 15, 40 and 100 s |
| Converted DT lines | `printer-line-gen` and `lubricant-line-gen`: 12 scenes pass `npm run verify` |
| Generated code matches its specs | test over every generated folder |
| Spec extraction | the seven test conversations and the tool guardrails |
| Full Builder flow | rehearsal run with one gate per station (4) and their spec diffs, send-back from a chosen part, and hand edits checked before approval; the browser run and `npm run demo` end with "checks all pass"; the `--write` line passed `npm run verify` (5 scenes) |
| The wizard | walked in a headless browser: Crew, Next, Brief, answering every question with its default, moves to Documents by itself, Approve moves to Build by itself, no console errors |
| Walkthrough fits the screen | every stage measured with no overflow at 1440×900 and 1280×760; phone layout checked at 390 px |
| OpenAI key detected safely | `/api/crew` reports the key as found; neither `/api/crew` nor `/api/llm/status` contains the key text |
| Cost so far | $0. No live model call has been made. |

---

## 6. What does not work yet, or was left out

| Item | State | Why, and what it would take |
|---|---|---|
| **Live building with OpenAI** | Wired, never run | The OpenAI adapter is DT's and passes its tests with a fake client. Needs one real run (your test). A full line is about 13 to 25 calls; worst case roughly $0.10 to $0.20 on nano, stopped by the caps ($0.50 per session, $0.25 per station). |
| **Claude API** | Adapter written, cannot run | Needs `@anthropic-ai/sdk` installed (approval pending) and an `ANTHROPIC_API_KEY`. The Best quality and Balanced presets depend on it. |
| **"Build with the crew" on Mock** | Only for recorded requests | Mock can only replay what DT recorded; a new request stops with a clear error card. Choose a live provider for the Builder on Meet the crew. |
| **Simulation crew** | Not built | DT's SimPy work is archived. Bringing it back means emitting a SimPy model from `spec.json` and running it server-side (design notes section 12). |
| **Visual reviewer** | Not built | Needs screenshot review on top of `npm run verify`. The text critic is kept in `agent/reviewer/critique.js`. |
| **LangGraph** | Not used | The orchestrator is a plain state machine with LangGraph's names; porting is the next step (decision D22). |
| **Component gallery** | Not brought over | It depends on DT's own viewer, router and UI, which TwinGen does not use. |
| **Benchmark runner** | Not brought over | It drives DT's old brief, constitution, plan flow. The data is in `benchmarks/`; a runner on the new crew is still to write. |
| **3D overlay highlight colour** | Still the old cyan | `src/station/factory/FactoryOverlay.js` keeps `0x00bde3` on purpose: changing it alters the scene fingerprints. |
| **OpenAI effort levels `none` and `minimal`** | Not offered | Not sure GPT-5.4 accepts them; low, medium and high are offered. |
| **Fixer** | No dedicated test | It runs inside the run tests but has no test of its own. |
| **Status labels** | Hidden on the page only | The crew data still marks Simulation roles and the Visual reviewer as not built; the docs say so too. |

---

## 7. Security and secrets

- DT_station_gen was only read; nothing was written there. Its `.env`, `.agent-cache/`, `node_modules/` and git history were never copied.
- Recorded answers and archived SimPy files were scanned for secrets before they were brought in; none were found.
- TwinGen's `.env` holds only the OpenAI key. It is git-ignored, readable only by your user account, and never committed.
- The server reads keys and only tells the page whether one exists. Error messages mask keys. Nothing under `src/` imports the agent.
- **Rotate the OpenAI key.** It was pasted into the chat, and DT's `.env` holds a real OpenAI key too.

---

## 8. Try it yourself

```bash
npm install
npm run dev            # open http://localhost:5173/agent.html
```

1. **Crew:** walk through with Next. To build live, click the **GPT-5.4 nano** preset (or set roles to OpenAI one by one). Leaving roles on Mock costs nothing.
2. **Brief:** type a request, for example "Glass juice bottles, 1200 per hour: fill, cap, inspect and pack." Answer or take the defaults.
3. **Documents:** check the cards, change something if you like, then **Approve**.
4. **Build:** click **Build with the crew** to build your line on the models chosen in Meet the crew (live, costs a little), or **Back and edit** to change the documents first. Review each station, change any value you want, and approve it.
5. Click **Open this line in the twin**: the twin opens on the line you just built. Every other scene (hand-written lines, other generated lines, your drag and drop scenes) is still in the Scene picker at the top.

**Notes:**
- A build writes a new folder in `src/station/generated/`. Delete it if you do not want to keep it. To check it, run `npm run verify -- <scene id>`.
- Spend shows in the top bar and on Meet the crew. The caps stop a run before it goes over.

**Useful commands:**

| Command | What it does |
|---|---|
| `npm test` | All tests |
| `npm run lint` / `npm run build` | Lint / production build |
| `npm run verify` | Renders and checks scenes |
| `npm run compile` | Rebuilds every generated folder from its specs |
| `npm run fingerprint record <file>` / `compare <a> <b>` | Records or compares scene fingerprints |
| `npm run demo` (`-- --write`) | The whole flow in the terminal at $0 (and writes the line into `src/`) |

---

## 9. Where things are

| Path | What |
|---|---|
| `src/station/library/` | Component library on the kit |
| `src/spec/`, `src/compiler/` | Spec format, build IR adapter, compiler and writer |
| `src/station/generated/` | Generated lines (`printer-line-gen`, `lubricant-line-gen`, and anything you build) |
| `src/verify/library/`, `src/verify/LibraryChecks.js` | Merged checks |
| `src/agent-ui/` | Station Builder page (fetch only, never imports `agent/`) |
| `agent.html` | The page shell |
| `agent/llm/` | LLM layer, providers, prices (`models.js`) |
| `agent/crew/` | Crew data and settings |
| `agent/extraction/` | Spec extraction crew |
| `agent/builder/`, `agent/reviewer/`, `agent/editor/` | Builder (and rehearsal), reviewer, Part editor |
| `agent/orchestrator/` | State machine, runs and their routes |
| `agent/server/` | Vite plugin serving `/api/*` |
| `agent/fixtures/` | 242 recorded answers and job fixtures |
| `agent/config/crew.json` | Your crew choices (local, git-ignored) |
| `.env` | API keys (local, git-ignored) |
| `archive/dt-station-gen-sim/` | DT's SimPy work, untouched |
| `benchmarks/` | DT's benchmark data |
| `scripts/` | compile, verify, fingerprint, demo |
| `tests/library/`, `tests/agent/`, `tests/merge/` | Library, agent and merge tests |

---

## 10. Next steps

1. Run a live OpenAI build (about $0.20 at most) and record it, so Mock can replay it for free afterwards.
2. Approve `@anthropic-ai/sdk`, add an Anthropic key, and try the Claude presets.
3. Port the orchestrator to LangGraph.
4. Build the Visual reviewer on the verify screenshots.
5. Bring the Simulation crew back on `spec.json` from the archived SimPy work.
6. Write a benchmark runner for the new crew over `benchmarks/briefs/`.
7. Rotate the OpenAI key.
8. When ready, push the branch and open a pull request into `main` (nothing has been pushed).
