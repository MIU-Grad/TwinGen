# SimPlan: the simulation side of TwinGen (SimPy digital twin)

*Written 2026-12-16 by Yehia with Claude Code. It continues the first simulation crew plan (D46,
`docs/STATION_BUILDER_AGENT.md` section 27): batches 1–3 are done and kept; the rest of the
first plan is kept, with **shifts and industrial KPIs** added.*

*Status 2026-12-16: batches 4 and 5 committed (`906163f`), batches 6 and 7 committed (`2bb1e95`).
**Batch 8 built** (one screen for SimPy and the 3D line: section 6b), waiting for the user's live
test and commit. Where the build differs from this plan, sections 5, 6 and 6b say so ("As built").
"Show me" and SimPy playing by default in 3D, left out of batch 7, came with batch 8.
2026-12-17: **after batch 8** (D50), Simulation left the header: the digital twin is the emblem in
the notch, opened by a comet from the Build pill and labelled with the line's name; the theatre
gained an opt-in full screen with KPI HUDs; the footer's Stop became an Autopilot On/Off switch
(section 6b, "After batch 8").*

---

## 1. What the twin is for

TwinGen's twin is a **design-phase digital twin**: a virtual line, generated from a brief, that
people ask questions of **before** the line is built or changed. It answers:

1. **How many units a shift will this line make, and how sure are we?**
2. **Where is the bottleneck, and what happens if we fix it?**
3. **What do breakdowns cost us over a shift or a week?**
4. **Should we buy a second ST3, or a longer buffer?**

**SimPy is the engine.** It decides everything that happens in a run (phase times, breakdowns,
full belts, scrap); every KPI is computed from SimPy's events by code; every what-if is SimPy runs.
The 3D scene shows a run and explains a result. It never computes a KPI.

What changes against the first plan: a run is **a shift** (time with breaks), not a batch of 20
cars; each question is answered from **many runs** with a **95 % range**; and the KPIs are the
ones a production engineer uses (OEE, losses, downtime, output against target, money).

**Not in this plan:** a live connection to a running plant (no factory is available; if the
supervisors provide one later, it is a separate plan) and the RL optimizer (Antoni's optimizer,
#49, can use the experiment runner of batch 4).

---

## 2. Where we are

| Batch | What | State |
|---|---|---|
| 1 | twinlog v1 (`sim/FORMAT.md`, `src/sim/twinlog.schema.json`); the `sim/twinsim/` library (Params, Recorder, Source, Belt, Station, Sink, breakdowns, scrap, `summarize`, run command); `agent/sim/params.mjs`; the hand-written toy-car model; `npm run sim`; CI `sim` job | Done, committed (`06d9c55`) |
| 2 | SimPy → 3D: `SimLineDriver` plays a log through the ports and `StepSequencer.stretch`, kit DOWN state, `product.data.reject`, `?simlog=`, `--play`. 3D → SimPy: `TwinRecorder`, headless line runs (`--record-3d`), `compareRuns`; SimPy nominal = 3D (394.5 s) | Done; live test and commit pending |
| 3 | The Sim validator (lint, 4 runs, 10 checks, conformance with 3D; 6 planted bad models caught); Python runner local or in the no-network sandbox | Done; live test and commit pending (sandbox tried with batch 5: works) |
| 4 | Shifts (calendar, breaks, unlimited supply, empty or running start), `kpis.py` (OEE, losses, downtime, bottleneck share, money), `stats.py`, `experiment.py` and `results.json`, `operations` and `economics` in params, the validator's 5th run and shift check, `sim/KPIS.md` | Done 2026-12-16; live test and commit pending |
| 5 | The Sim modeller and Sim fixer (`agent/sim/modeller.mjs`, `prompt.mjs`, `sim/twinsim/HANDBOOK.md`), crew roles and the Simulation crew bay, the simulation after the line in the Build step (live and Mock), "Model again", two Mock sets | Done, committed (`906163f`, with batch 4) |
| 6 | The Analyst (`agent/sim/analyst.mjs`): chat → a plan → the checklist by code → "Run it" → the experiment runner (`runExperiment`, `experiment.py --scenarios`) → a report → the number check (≤ 2 rewrites); crew role (provisional, Sonnet); a Mock set; the server's Simulation module (`agent/server/simulation.mjs`) | Done 2026-12-16; live test and commit pending |
| 7 | Step 5 **Simulation** (`src/agent-ui/sim-view.js`, `sim-model.js`): KPI cards, the loss waterfall, the 30-shift strip, the stations, the breakdown causes, investments and what-ifs against the base case, the Analyst's chat, plan and report, the settings (shift, target, money), "Play in 3D" for the scenarios the 3D line can show | Done 2026-12-16; live test and commit pending |
| 6–7 | | Committed (`2bb1e95`) |
| 8 | **One screen for SimPy and the 3D line** (section 6b): a whole shift played in the 3D line inside the Simulation step (`ShiftStage`, `ShiftPlayer`), SimPy's KPIs minute by minute (`timeline.py`), a timeline with speeds, markers and station lanes, "Show me", compare mode (A and B on one 3D view, the same seed), saved scenarios, CSV and a one-page summary, SimPy by default in the twin | Built 2026-12-16; live test and commit pending |
| 8+ | **The twin in the notch** (D50, 2026-12-17): Simulation leaves the header (four steps; the digital twin is the emblem in the notch, the Build pill flies into it, the line's name under it), **full screen** for the theatre with a Simulation card, the stations' KPI cards and a KPI card above each station (`timeline.py` `stationSeries`), and the footer's **Autopilot On/Off** switch | **Built 2026-12-17**, see "After batch 8" below |

---

## 3. The final result

For any line TwinGen generates: a 3D line **and** a validated SimPy model of it, written by the
crew. In the Station Builder, a **Simulation** step after Build shows:

```
Base case · shift 8 h (7.5 h working) · 30 runs
Output        1 712 cars/shift (1 690 – 1 734, 95 %)   target 1 750 · reached in 12 % of runs
OEE           87 %  = availability 94 % × performance 95 % × quality 98 %
Losses        capacity 1 800 → breakdowns −62 → starved/blocked −21 → scrap −5 → 1 712 good
Downtime      ST1 Bit change 41 min/shift (5 stops) · ST2 Jam 12 min (2 stops)
Bottleneck    ST3 78 % of the shift · ST1 22 % (during its breakdowns)
Money         contribution €6 848/shift · breakdowns cost ≈ €640/shift ≈ €3 200/week
```
(numbers show the layout; real ones come from the runs)

- **KPI cards and a few charts** (output against target, the loss waterfall, the downtime Pareto).
- **What-ifs** against the base case, with the difference and its range: "Second ST3: +78
  cars/shift (+70 – +86), pays back €20 000 in about 64 shifts".
- **The Analyst** chat: ask a question in words; it sets up the scenarios, code runs them, it
  explains the results; every number it writes is checked against the results.
- **Play in 3D** on any run, and **Show me** on a result (the 3D line jumps to that moment, e.g.
  the worst breakdown and the queue behind it).

---

## 4. Architecture

```
 approved specs + line.json ──► params.mjs ──► params.json ◄── shift settings, money rates (Simulation step)
                                                   │
                Sim modeller ──► model.py ──► Sim validator ⇄ Sim fixer (≤ 2 rounds)
                                                   │ accepted
                                                   ▼
 ┌────────────────────────── SimPy (sim/twinsim) ───────────────────────────┐
 │ one shift ──► twinlog ──► summary.py (run basics) + kpis.py (industrial)  │
 │ experiment: scenarios × 30 seeds ──► stats.py ──► results.json            │
 └───────────────────────────────────────────────────────────────────────────┘
        ▲ scenarios.json                        │ results.json, logs
        │                                       ▼
   Analyst (agent) ◄────────────── Simulation step: KPI cards, charts, what-ifs, report
                                                │ Play / Show me
                                                ▼
                               3D line driven by the log (SimLineDriver)
```

---

## 5. What is added: shifts and industrial KPIs (batch 4)

### 5.1 Shifts

`params.json` gets an `operations` section. `params.mjs` writes defaults marked `assumed: true`;
the user changes them on the Simulation step, the Analyst in a scenario:

```json
"operations": {
  "shift": { "lengthHours": 8, "breaks": [{ "name": "Lunch", "afterHours": 4, "minutes": 30 }] },
  "shiftsPerWeek": 10,
  "target": { "perShift": 1750, "assumed": true },
  "start": "empty",
  "supply": "unlimited"
}
```

- **The run lasts one shift.** `Source` gains `supply: "unlimited"` (a unit is always ready at the
  first station); `runSize` stays for the 3D demo and the conformance check.
- **Breaks:** each station finishes the unit it is on, then stops until the break ends; breakdown
  clocks count working time only. New twinlog events `shift-start`, `break-start`, `break-end`,
  `shift-end` (format version 2; v1 logs still read).
- **Start:** `empty` (the line starts empty) or `running` (a warm-up shift first, so the measured
  shift starts with the line full, as in the middle of a week).
- **Default target:** working time ÷ bottleneck cycle × 0.95, marked assumed until set.
- The toy-car model runs on shifts unchanged (the blocks read `operations`); the validator gets
  shift checks (no station works in a break; the run ends at the shift's end).

### 5.2 Industrial KPIs (`sim/twinsim/kpis.py`, defined in `sim/KPIS.md`)

Computed by code from one shift's events:

| KPI | Definition |
|---|---|
| Output, attainment | good units out in the shift; ÷ target |
| Throughput | good units ÷ working hours |
| **OEE** (line at its bottleneck, and per station) | availability × performance × quality. Planned time = shift − breaks; availability = (planned − downtime) ÷ planned; performance = (units × ideal cycle) ÷ (planned − downtime); quality = good ÷ units |
| **Losses** | ideal capacity (planned ÷ bottleneck cycle) → breakdown losses → starved/blocked losses → scrap → good output, each in units, adding up exactly |
| Downtime | minutes and stops per station and cause; MTBF and MTTR as they happened in the runs |
| Bottleneck share | % of the shift each station (or belt) was the bottleneck (active-period method) |
| Utilisation, starved %, blocked % | per station |
| WIP, lead time | mean and max WIP; lead time mean and 95th percentile |
| Quality | first-pass yield; scrap per station |
| **Money** (`economics`) | contribution = good × margin − scrap × scrap cost; cost of downtime = units lost to breakdowns × margin + downtime hours × cost per hour; an investment's payback = price ÷ its gain in contribution per shift |

```json
"economics": {
  "currency": "EUR", "marginPerUnit": 4, "scrapCostPerUnit": 2, "downtimeCostPerHour": 300,
  "investments": [{ "id": "second-st3", "name": "Second ST3", "price": 20000,
                    "set": { "/stations/2/resources/check/capacity": 2 } }],
  "assumed": true
}
```

Every money figure says when a rate is still an assumption.

### 5.3 Many runs and ranges (`experiment.py`, `stats.py`)

- One Python process runs **scenarios × replications** (default 30 shifts; "per week" =
  `shiftsPerWeek` × the per-shift numbers, or consecutive shifts when the line carries over).
- **The same seeds for every scenario** (common random numbers, already in `params.rng(name)`), so
  a difference between scenarios comes from the change, not from luck.
- `stats.py`: mean, 95 % confidence interval, min and max, the share of runs reaching the target,
  and for a scenario the **paired difference** to the base case with its interval.
- Writes `results.json` (`twinsim-results` v1): per scenario the KPIs and ranges, per run its seed
  and log, so any run can be played in 3D.
- Terminal: `npm run sim -- <line> --shift --runs 30`, `--compare second-st3`, `--week`.

This is the runner and statistics the first plan had in the Analyst batch, moved earlier because
every KPI needs it.

### 5.4 As built (batch 4), where it differs from the above

- **twinlog stays version 1.** Instead of new `shift-start` / `break-*` events, a shift log has an
  optional `shift` header (`start`, `end`, `plannedSeconds`, `breaks`) and `options.shift`; old
  logs stay valid, and the 3D player needs nothing new. The breaks are in the header, so any
  reader knows them.
- **No `supply` key:** the supply is unlimited whenever `options.shift` is on (`Source.run_size`
  is `None`); `runSize` stays for the 3D demo and the conformance check.
- **The default target is 85 %** of working time ÷ bottleneck cycle (the usual world-class OEE),
  not 95 %: with 5 % scrap at ST3 the toy line never reached 95 % (0 of 30 shifts). Toy line:
  27 000 s ÷ 15 s × 0.85 = 1 530 a shift, `assumed: true`.
- **Breaks:** a station finishes its unit, then holds before taking the next one and before
  starting it (`calendar.hold(env)`); belts keep moving. Breakdown clocks count working seconds,
  so they pause on their own in a break.
- **Cost of downtime** is downtime hours × the rate. The units breakdowns cost come from a paired
  run of the same seeds with breakdowns off (`breakdownCost` in `results.json`), not from a
  formula.
- **`start` is `startState` in `results.json`** (the calendar header's `start` is a time).
- **No `--week` option:** `results.json` always has `week` (per-shift figures × `shiftsPerWeek`).
- Terminal: `npm run sim -- <line> --shift`, `--runs 30`, `--compare second-st3|all`,
  `--what-if 'name={"/pointer": value}'`. Full definitions and the toy line's numbers:
  `sim/KPIS.md`.

---

## 6. The rest of the first plan, kept

- **Sim modeller** (agent): writes `model.py` on twinsim from the line spec, the stations' specs
  and `params.json` (now with `operations`). Handbook `sim/twinsim/HANDBOOK.md`; the toy-car model
  is its example and the Mock answer. Saved in `agent/builds/<id>/sim/`, on approval beside the
  line in `src/station/generated/<line>/sim/`.
- **Sim validator** (plain code): done; plus the shift checks.
- **Sim fixer** (agent): repairs from the validator's problems and a log excerpt, at most 2
  rounds; what is left is shown as "Simulation needs attention".
- **Pipeline:** after the whole-line review → params → modeller → validator ⇄ fixer → accepted.
  Crew roles in `agent/server/crew.mjs`; the `simulation` group in `src/agent-ui/model.js`
  `GROUPS`; Mock answers in `agent/mock/sim/`.
- **As built (batch 5):** the modeller and the fixer answer with text (one ```python block, then
  `Notes:`), no tools; the program saves the model and runs the validator (5 runs: seed 7 twice,
  seed 8, nominal, one shift). The simulation is `record.sim` of the line build, not a step: it runs
  after the line step passes (and its review), live and on Mock, before the build finishes, and
  its outcome doesn't change whether the line passed. Each round's model is kept
  (`round-<n>.model.py`); an answer without a model counts as a problem for the fixer. "Model
  again" (`build/sim-again`) runs it once more. The 3D line records its run for the comparison
  each time (`npm run sim -- <line> --record-3d --twin-out …`, about 0.6 s). The Mock sets are
  team-made (the reference model; and a model that ignores the breaks, fixed in one round), said so
  on the page. The Sim modeller and fixer are **provisional** on Sonnet until the simulation
  benchmark runs them live. The crew page shows the Simulation crew bay; the Build step shows the
  simulation's row, live card and result card (section 27 of the design notes).
- **Analyst** (agent), as first planned: a chat with a checklist checked by code (question type: capacity,
  bottleneck, breakdown cost, investment; KPIs; scenarios; runs; shift or week; assumptions
  accepted) → `scenarios.json` → the experiment runner → `results.json` → a report. **A number
  check rejects any number not in the results** (at most 2 rewrites). Each answer links to runs
  and moments to show in 3D.
- **The Simulation step** (`src/agent-ui/sim-view.js`): the crew's progress, shift settings and
  money rates, KPI cards and charts, what-ifs, the Analyst chat and report.
- **Server routes** (`agent/server/server.mjs`): `builds/:id/sim/model`, `sim/params` (read and
  save settings), `sim/experiment`, `sim/run/:id/log`, `sim/analyst/message`.
- **3D:** "Play in 3D" and "Show me" open the line scene with the log (`?simlog=`, already built);
  a line with a validated model plays a SimPy run by default instead of timing itself.
- **As built (batch 6, the Analyst; D48):**
  - The Analyst answers with JSON: `{"reply": "ask", "message"}` (a question back) or
    `{"reply": "plan", "message", "plan"}`. A plan has `question`, `type` (investment, capacity,
    bottleneck, breakdowns, whatif), `kpis` (16 KPIs of `results.json`), `scenarios` (an
    investment of `economics.investments` by its id, or `{ id, name, set }` with JSON pointers into
    `params.json`), `runs` (10–100, default 30), `horizon` (shift or week) and `assumptions`.
  - **The checklist** (`checkPlan`, 7 checks, shown on the plan card): the question; a known type;
    known KPIs; scenarios that only change `params.json` (each pointer names something; capacities
    whole numbers ≥ 1; scrap rates in 0–1; times > 0; `min ≤ typical ≤ max` still holds; ids new and
    plain; an investment or what-if question has at least one scenario); runs in range; a shift or
    a week; assumptions stated when the shift or the money rates are placeholders. A plan that
    fails goes back to the Analyst with the problems, at most 2 times; what is still wrong shows on
    the card and **Run it** stays off.
  - **Nothing runs until the user presses Run it.** Then code runs the base case, the run without
    breakdowns and the plan's scenarios, `runs` shifts each on the same seeds
    (`experiment.py --scenarios file.json`; an investment's price comes along, so its payback is
    worked out).
  - **The report** is written from `compactResults` (the chosen KPIs with ranges, the paired
    difference to the base and its change in %, the payback, the week, the cost of breakdowns,
    the stations), as JSON `{ answer, sections, caveats }`. **The number check** reads every number
    in it (`1,666`, `92.6`, `€20,000`; not `ST3`) and accepts only what is in those results (a share
    also as a percentage), the line's own numbers (rates, cycles, MTBF/MTTR, capacities), 95, 0–10
    and numbers the user wrote, each at the precision written. A report with other numbers is sent
    back with them (at most 2 rewrites); what is left is flagged on the page, never hidden.
  - **Mock:** `agent/mock/sim/analyst-second-st3.json`, team-made: the plan and report for
    "Should we buy a second ST3 machine?", whose numbers are the toy line's real results. The
    checklist, the experiment and the number check run for real on it, so after the user changes a
    setting the report's numbers show as not found (as they should).
  - Experiments run where the model's validator ran: the crew's model in the no-network sandbox
    (2 cores, 1 GB, 2 worker processes, at most 5 minutes; about 9 s for the toy line), a Mock's
    team-made model on this computer (about 4 s).
- **As built (batch 7, the Simulation step):**
  - Step 5 opens once the Sim validator accepts the line's model (`view(build).simulation.ready`);
    the page does not jump there by itself (the Build step shows the model's result first). The
    step runs the **overview** once by itself: the base case, every investment and the run without
    breakdowns, 30 shifts each.
  - **KPI cards:** good output a shift with its range against the target (and the share of shifts
    reaching it), OEE as availability × performance × quality, contribution a shift and a week, what
    breakdowns cost (lost margin and downtime cost, against the run without breakdowns), the
    bottleneck and how often it limits the line.
  - **Charts** (plain HTML, one hue, each with "As a table"): where the bottleneck's shift went
    (capacity → each loss → good output), the 30 shifts as dots with the target dashed, the stations
    (working, starved, blocked, down, bottleneck share), the breakdown causes with their ranges.
  - **Investments and what-ifs:** each against the base case, paired on the same seeds: the gain
    with its 95 % range, the change in %, the contribution, the payback; "no clear change" when the
    range includes 0. The what-if form changes one station's machines, phase time (its min and max
    move with it), scrap rate, or one breakdown's MTBF or MTTR; the last 6 stay on the page.
  - **Settings:** the shift (length, breaks, shifts a week, empty or running start, target; empty
    target = the default 85 % of what the bottleneck can make in the planned time) and the money
    (currency, margin, scrap cost, downtime cost, each investment's price), checked by code. What
    the user sets is no longer marked assumed. Saving runs nothing; the page says the shifts ran on
    older settings and offers to run them again. A new model starts the step afresh (the settings
    stay).
  - **Play in 3D** opens the twin on a run of the line's run size (20 cars), not a shift:
    `/?scene=<line>&simlog=/agent-api/builds/<id>/sim/log?scenario=<id>&seed=1`. **Only scenarios the
    3D line can show play:** the base case and changes to scrap, MTBF or MTTR. A change of machine
    count, phase time or belt is computed but not played (the 3D line has its own machines and
    motions); the page says "3D can't show this". Logs are kept in `sim/logs/` of the build.
  - **Not built:** "Show me" (jumping the 3D line to a moment of a run) and SimPy playing by
    default in 3D when a line has a validated model. Both need the twin's line scene to know the
    build; they are left for a later batch.

---

## 6b. Batch 8: one screen for SimPy and the 3D line (planned 2026-12-16)

**Why.** After batch 7 the 3D line was a side door: the Simulation step was numbers and charts,
and "Play in 3D" opened another page with a 20-car run, never one of the shifts behind the
numbers. In industrial tools (e.g. Siemens Plant Simulation) the 3D view and the statistics share
one window: people watch the line behave, then trust the numbers. Batch 8 makes the Simulation
step that window. **Decided with the user:** a shift starts at normal speed with a timeline and
fast-forward; compare mode shows two settings on **one** 3D view; all of 8a–8d is built in one go.

**Words.** A **seed** is the number that starts the model's random draws: one shift's luck (when
each machine breaks, how long each repair takes, which car is scrapped). The same seed gives the
same luck every time. Compare mode plays A and B **on the same seed**, so any difference is the
change's, not luck's.

### The screen

```
┌─ Scenario  [A: Base case ▾]  [B: Second ST3 ▾]   [ A | B ]    Shift: typical (7) ▾ ──────────┐
│                                                                                              │
│                 3D line playing shift 7 of A (or B), stations coloured by state              │
│   ST1 ● working    ST2 ● blocked    ST3 ● down: Bin full         (B differs here: outline)   │
│                                                                                              │
│  ┌ overlay ─────────────────────────────────────────────┐                                    │
│  │ 02:14:30 of 08:00 · Good 412 │ 455 (+43) · target pace 391 · OEE 91 % │ 94 % · down 6 min │ │
│  └──────────────────────────────────────────────────────┘                                    │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
 ⏮ ▶ 1× 10× 60× 600×  ⏭ next event      |──●─────── break ───x──x──────x───────────| 08:00
 A  ST1 ████████░░████████████░░███        lanes: working · starved · blocked · down · break
    ST2 ███▒▒▒▒████████▒▒███████████
    ST3 █████████████████XXX████████
 B  ST1 ████████░░████████████░░███        (mirrored below the clock line; where A and B split,
    ST2 ███████████████████████████         a marker)
    ST3 ███████████████████████████
 [This shift: A │ B │ difference, filling as it plays]   [Over 30 shifts: the verdict with ranges]
 [KPI cards, charts, what-ifs, Analyst, settings: as in batch 7, each result with "Show me"]
```

### 8a. A whole shift in the 3D line, inside the step

1. **The shift log.** The server runs the model in shift mode (`runModel` with `{ shift: true }`)
   for the chosen scenario and seed and keeps the log (`sim/logs/`), as the 20-car logs are now.
2. **A KPI timeline from SimPy's own code:** `twinsim/kpis.py` gives the shift's KPIs so far at
   every minute (good, scrap, OEE and its three factors, minutes down, each station's state
   shares), saved beside the log (`…kpis.json`). The overlay only reads it, so the live number at
   08:00 is the card's number. (Keeps "the page never computes a KPI".)
3. **The 3D line plays a shift:** unlimited cars (the source keeps releasing, as in shift mode),
   cars removed at the end of the line, the breaks shown (the line idles, a "Break" label). Check
   how the line copes with about 1,700 cars (creating and removing them, memory).
4. **Speeds 1×, 10×, 60×, 600×**, pause, and "next event". Above about 20× the stations show
   their state (colour, stack light) and the cars move, without every arm motion (the step
   sequencer jumps to each step's end). Start at 1×.
5. **Jumping** *(as built: replay, not snapshots; see "As built" below)*: snapshots of the line every 5 simulated minutes (each station's step and unit,
   each belt's cars), so a jump replays at most 5 minutes; a scrub replays from the nearest one.
6. **The 3D in the step:** the line scene embedded in the Simulation step (one renderer, the
   twin's own code), above the cards; the separate "Play in 3D" page link stays for full screen.

### 8b. The timeline, the lanes and "Show me"

1. **Station lanes** under the timeline: each station's state over the shift (working, starved,
   blocked, down, break), drawn from the log; the clock line runs through them; click to jump.
2. **Event markers:** breaks, each breakdown (station and cause), scrap, "target pace lost",
   "target reached"; hover names them; "next event" steps through them.
3. **Which shift:** typical (closest to the 30-shift mean), worst, best, or a number (1–30).
4. **Click a station** (in the 3D or its lane): its numbers for this shift and over 30 shifts,
   its breakdown causes, and "Try a what-if on this station".
5. **"Show me"** on the cards, charts and the Analyst's report: jumps to the moment that explains
   it (the longest breakdown, the bottleneck's queue, the first scrapped car), choosing the shift
   where it happens.
6. **Belts coloured by fill** (amber, then red as they fill) and a live output-against-target line.

### 8c. Compare mode on one 3D view

1. Choose **A** and **B**: the base case, an investment, a what-if, the Analyst's plan scenario, or
   a saved scenario (8d). Both play **the same seed** on one clock.
2. **A | B switch** (and the Tab key): the 3D shows the other scenario at the same second (it jumps
   there from the nearest snapshot).
3. **Stations that differ glow:** a soft outline where the state in the other scenario is
   different right now.
4. **Numbers for both** in the overlay and the "this shift" cards (A │ B │ difference), the
   scenario on screen bright, the other dimmed; **lanes for both** (A above, B below), with a marker
   where they first split.
5. **The 30-shift verdict beside them** (the paired difference with its 95 % range), so the
   conclusion never rests on one shift.
6. **A change the 3D can't build** (a second machine): a "×2" badge on the station and the faster
   flow behind it; times, breakdowns and scrap play exactly.

### 8d. Around it

1. **Saved scenarios:** name a set of changes ("2 ST3s, faster repair"); reuse it in compare mode,
   in what-ifs and in the Analyst's plans.
2. **The twin plays SimPy by default** for a line with an accepted model (the twin's line scene
   looks the model up), self-timed otherwise.
3. **Export:** this shift's KPIs and the comparison as CSV, and a one-page summary.
4. Later, not in batch 8: copying a station in the 3D line for a capacity change (kit work).

### As built (batch 8, 2026-12-16)

- **The timeline:** `sim/twinsim/timeline.py` (`shift_timeline`, format `twinsim-timeline` v1 in
  `sim/FORMAT.md`), one streaming pass over the log's events with kpis.py's definitions, not
  `kpis()` once a minute (480 × 47 000 events would be too slow); 50 ms for a toy shift. Its lanes
  count only the working windows, as kpis.py does, so a break is only a break. `run.py --timeline`;
  `runModel({ timeline: true })`. pytest: the last minute equals `kpis()` (good, scrap, OEE and its
  factors, down minutes, contribution, downtime cost).
- **The server:** `Simulation.shift({ scenario, seed })` → `{ scenario { id, name, playable, set },
  seed, log, timeline }` for **any** scenario (one the 3D can't build still has numbers and lanes),
  cached in the build's `sim/logs/`; `GET /builds/:id/sim/shift` (gzipped: a toy shift is about
  4 MB of log). `view(build).simulation.scenarios` lists everything the theatre can play.
- **Jumping is replay, not snapshots.** A station keeps its state inside its own generated code
  (its sequencer, closures, the product it holds), so there is no generic snapshot to take or
  restore without changing every station. Measured instead: replaying a whole toy shift headless
  (1,668 cars, every one out as SimPy has it, 0 driver problems) takes about 1.2 s with updates of
  2 simulated seconds. So a jump back restarts the line and replays without drawing; a jump forward
  runs on. The page does it in slices between frames with a progress ring ("Rewinding to 03:10").
- **Speeds:** above 20× the player lets a late station finish a step at once (`maxCatchUp` 1000)
  and runs the line in 2-second pieces, so the 3D keeps up with the log; the station pads and pills
  show every state. At 600× a frame is 10 simulated seconds in 5 pieces, under 2 ms of CPU.
- **Compare mode:** A and B on the same seed, one clock. Tab (with the 3D view focused) or the A | B
  switch shows the other at the same second; if both play in 3D, the line switches logs and
  replays to that second. A scenario with a change the 3D can't build: the 3D moves as the other
  scenario (or the base case), the colours, pills, lanes and numbers are its own, a "×2" badge on
  the station and a note say so. The marker where A and B first split comes from the two logs'
  station states (`firstSplit`).
- **Show me:** the cards (output → the car that reaches the target, typical shift; OEE → the
  bottleneck's longest breakdown, worst shift; breakdowns → the longest breakdown, worst shift;
  bottleneck → when the stations before it are most blocked), each station row and breakdown cause,
  each investment and what-if ("Compare in 3D"), the report's scenarios, and the 30-shift strip's
  dots (click one to watch that shift).
- **Saved scenarios:** `sim/save` and `sim/forget`; kept when the model changes; in the A and B
  lists, "Run 30 shifts" (`sim/what-if { saved }`), and the Analyst's input (`<saved_scenarios>`).
- **The twin plays SimPy by default:** the twin's line scene knows its id (`line.slug`, set in
  `BuiltInScenes.runtimeFor`) and asks `GET /agent-api/lines/<line>/sim/log`, then the model's
  `sample.log.json`; `?simlog=off` keeps it self-timed.
- **Not built:** belts in the 3D coloured on the belt itself (a coloured strip under each belt
  instead), a station panel's 30-shift breakdown causes per station (the shift's own are shown).

### Verification (batch 8)

- pytest: the KPI timeline's last minute equals the shift's KPIs exactly; snapshots replay to the
  same state as playing from the start.
- vitest: the player with snapshots (a jump equals a full replay), the lanes from a log, the event
  markers, compare mode's "differs" outlines, the overlay reading the KPI timeline.
- In the browser: a toy-line shift at 1× then 600×; scrub; compare base and a scrap what-if;
  "Show me" on the breakdown card; 1 700 cars without slowing down; rendering speed at 600×.

### After batch 8: the twin in the notch and full screen (D50, 2026-12-17)

The user's design change, after confirming that the simulation crew (modeller, validator, fixer)
finishes in the Build step:

- **No Simulation step in the header.** Four steps; the digital twin (`#/simulation`) is the
  emblem in the notch: it becomes its door once the model is accepted, the Build pill flies into
  it as a comet (when the twin opens, and when you go from Build to it), the disc takes it in
  with a ring burst, and the line's name unfurls under it. The footer's Build button reads "Open
  the digital twin"; in the twin it says "Digital twin" instead of a step count.
- **The twin's page stays as it was** (every KPI and chart visible), headed by the line's name.
- **Full screen is opt-in** (the stage's button, or F; Esc leaves): the 3D line framed between a
  Simulation card (scenario, shift and where it stands, length, breaks, target, model, the
  line's states now, the 30-shift output with its range) and the stations' KPI cards (state, OEE
  so far, how busy, cars, scrap, minutes down, stops, starved and blocked, the bottleneck tag),
  the clock and the four KPI tiles in the top corners, a KPI card over each station, the
  transport and lanes docked below.
- **Each station's KPIs so far** come from SimPy: `timeline.py` adds `stationSeries` (the
  station's `kpis.py` numbers at the end of each minute; the last minute equals the shift's).
- **The footer's Stop/Resume** became an **Autopilot On/Off** switch (the approvals mode); a
  running build is stopped from the Build step.

Verified: pytest (`stationSeries` last minute = `kpis()`), vitest (`stationsAt`, `stateCounts`),
lint, and a headless-Chromium run (the comet, the plate, the switch, full screen, Esc).

---

## 7. Order of work

| Batch | What | Live test by the user |
|---|---|---|
| 1–3 | Done (section 2) | 2–3: test and commit |
| | **4 and 5: committed** (`906163f`) | Done |
| | **6 and 7: built 2026-12-16** (section 2, section 6 "As built") | Test and commit |
| **4. Shifts and industrial KPIs** | `operations` and `economics` in params; shifts, breaks, unlimited supply, empty or running start; twinlog v2; `kpis.py`, `experiment.py`, `stats.py`, `results.json`; validator shift checks; the CLI options; `sim/KPIS.md` | In the terminal: a shift's KPIs with ranges; add the second-ST3 scenario or change an MTBF and see output, OEE, losses and money change; check one number by hand |
| **5. Sim modeller and fixer** | Agents, handbook, crew roles, pipeline step, Mock; the planted models repaired | In the Station Builder, on Mock then live |
| **6. Analyst** | Chat, checklist, scenarios → runner → results → report, number check | Ask "should we buy a second ST3?"; every number is in `results.json` |
| **7. Simulation step and 3D** | `sim-view.js`, routes, KPI cards and charts, settings, what-ifs, Play / Show me, SimPy by default in 3D | In the browser, end to end on the toy-car line |
| **8. One screen (8a–8d)** | Shift playback in the step, timeline and lanes, live KPIs, Show me, compare on one 3D view, saved scenarios, SimPy by default in the twin (section 6b) | In the browser: watch a shift, speed it up, compare two settings |

Each batch: implement, tests, docs updated in detail, a live-test checklist; the user tests and
commits (no git actions by Claude).

---

## 8. Decision to record

**Recorded as D47** in `docs/STATION_BUILDER_AGENT.md` (2026-12-16), building on D46: (1) the twin is a
design-phase twin; a live plant connection is not planned; (2) a run is a **shift** with breaks,
and every answer comes from **30 runs with 95 % ranges**, scenarios on common random numbers;
(3) **industrial KPIs** (OEE, losses, downtime, bottleneck share, output against target) and
**money** with editable rates marked as assumptions; (4) **KPI cards and charts are in scope**
(changes D39 (4)); (5) the experiment runner moves from the Analyst batch to batch 4.

**Recorded as D48** (batches 6 and 7): (1) the Analyst only plans and explains: code checks its plan
(7 checks, ≤ 2 repairs), **the user approves it** before anything runs, code runs it, and a number
check rejects any number of its report that is not in the results (≤ 2 rewrites, what is left is
shown flagged); (2) the Simulation step is step 5 of the Station Builder, for a line whose model was
accepted; (3) "Play in 3D" plays a run of the line's run size, and only for scenarios the 3D line
can show (scrap, MTBF, MTTR; not a machine count, a phase time or a belt).

---

## 9. Verification

- **Batch 4:** pytest for breaks (no work in a break, breakdown clocks paused) and the unlimited
  supply; every KPI against a hand calculation on the nominal toy line (one 8-hour shift with a
  30-minute break: 7.5 h × 240/h = 1 800 ideal, OEE 100 % with no losses, the losses adding up
  exactly); stats on known samples; a scenario with no change gives a difference of exactly 0;
  vitest for params defaults and twinlog v2 (v1 logs still valid); the validator's shift checks.
- **Batches 5–6:** planted models repaired within 2 rounds on Mock and live; the number check
  rejects an invented number.
- **Batch 6 as done:** `agent/sim/analyst.test.mjs` (the checklist finds each kind of problem;
  a plan is repaired; the number check passes the saved report on a real experiment in one round
  and catches "430" and "2,100" after two rewrites); pytest for the `--scenarios` file.
- **Batch 8 as done:** pytest `sim/tests/test_timeline.py` (the last minute equals `kpis()`; a
  minute a point; lanes are shares; events are the log's; the CLI). vitest
  `src/sim/shift.test.js` on the real toy line headless (station states from the log, where two
  shifts split, a whole shift with SimPy's output, a jump back then forward equal to a jump from
  the start, 1× and 600× frames stopping at the end), `src/agent-ui/theatre-model.test.js` (shift
  picking, the overlay's numbers, markers and pace events, "Show me" moments, the compare table,
  badges, CSV and the summary), the default log lookup in `src/sim/sim.test.js`, and the server's
  shift and saved-scenario test. A browser check in headless Chromium: the shift plays, 60×,
  compare with the second ST3, the station panel, "Show me" on the breakdowns card.
- **Batch 7:** route tests; the page's numbers equal `results.json`; the browser checklist.
  **As done:** server tests for the settings, the what-if form, the play rule and the whole step
  on Mock (overview, what-if, plan, run, report, a log, new settings making the Mock report's
  numbers unknown); `src/agent-ui/sim-model.test.js` for every card, chart row and badge.
- Always: `npm test`, `npm run test:sim`, `npm run lint`; docs updated each batch
  (`sim/README.md`, `sim/FORMAT.md`, `sim/KPIS.md`, section 27).

---

## 10. Open questions

1. **Realistic money rates and the target:** placeholders marked assumed until the supervisors or
   the brief give real ones.
2. **Shift settings in the brief?** For now on the Simulation step; the clarifier could ask them
   later as a line topic.
3. **A real factory:** if the supervisors provide one (or historical data), a live or replay plan
   is written separately on top of this one.
