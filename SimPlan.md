# SimPlan: the simulation side of TwinGen (SimPy digital twin)

*Written 2026-12-16 by Yehia with Claude Code. It continues the first simulation crew plan (D46,
`docs/STATION_BUILDER_AGENT.md` section 27): batches 1–3 are done and kept; the rest of the
first plan is kept, with **shifts and industrial KPIs** added.*

*Status 2026-12-16, late night: **batches 4 and 5 built** (shifts and industrial KPIs; the Sim
modeller and Sim fixer in the Station Builder), waiting for the user's live test and commit.
Where the build differs from this plan, section 5 and section 6 say so ("As built").*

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
| 5 | The Sim modeller and Sim fixer (`agent/sim/modeller.mjs`, `prompt.mjs`, `sim/twinsim/HANDBOOK.md`), crew roles and the Simulation crew bay, the simulation after the line in the Build step (live and Mock), "Model again", two Mock sets | Done 2026-12-16; live test and commit pending |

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
- **Analyst** (agent): a chat with a checklist checked by code (question type: capacity,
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

---

## 7. Order of work

| Batch | What | Live test by the user |
|---|---|---|
| 1–3 | Done (section 2) | 2–3: test and commit |
| | **4 and 5: built 2026-12-16** (section 2) | Test and commit |
| **4. Shifts and industrial KPIs** | `operations` and `economics` in params; shifts, breaks, unlimited supply, empty or running start; twinlog v2; `kpis.py`, `experiment.py`, `stats.py`, `results.json`; validator shift checks; the CLI options; `sim/KPIS.md` | In the terminal: a shift's KPIs with ranges; add the second-ST3 scenario or change an MTBF and see output, OEE, losses and money change; check one number by hand |
| **5. Sim modeller and fixer** | Agents, handbook, crew roles, pipeline step, Mock; the planted models repaired | In the Station Builder, on Mock then live |
| **6. Analyst** | Chat, checklist, scenarios → runner → results → report, number check | Ask "should we buy a second ST3?"; every number is in `results.json` |
| **7. Simulation step and 3D** | `sim-view.js`, routes, KPI cards and charts, settings, what-ifs, Play / Show me, SimPy by default in 3D | In the browser, end to end on the toy-car line |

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

---

## 9. Verification

- **Batch 4:** pytest for breaks (no work in a break, breakdown clocks paused) and the unlimited
  supply; every KPI against a hand calculation on the nominal toy line (one 8-hour shift with a
  30-minute break: 7.5 h × 240/h = 1 800 ideal, OEE 100 % with no losses, the losses adding up
  exactly); stats on known samples; a scenario with no change gives a difference of exactly 0;
  vitest for params defaults and twinlog v2 (v1 logs still valid); the validator's shift checks.
- **Batches 5–6:** planted models repaired within 2 rounds on Mock and live; the number check
  rejects an invented number.
- **Batch 7:** route tests; the page's numbers equal `results.json`; the browser checklist.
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
