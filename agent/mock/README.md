# The mock set (D18)

Saved runs that the Station Builder page (agent.html) replays when a role is on **Mock** in Crew: no Claude call, no cost,
no Docker. The real checks still run on what is replayed (the clarifier's turn checks, the spec
writer's five layers), so a mock run exercises everything but the model.

Two scenarios, each one real run replayed by every role that has a part in it:

| Scenario | Clarifier | Spec writer | Builder | Visual reviewer and Fixer |
| --- | --- | --- | --- | --- |
| `bearing-press` (one station) | Sonnet, with two injection attempts | the spec built end to end | Sonnet, 38 min, all 10 code criteria; replayed in 40 s with its real report, screenshots and notes | no review of the bearing press was recorded: they replay `st2-loop` (Opus reviewing, Sonnet fixing ST2, accepted after 2 fix rounds) |
| `toy-car-line` (a line of 3 stations, live run of 2026-12-15) | Haiku, 5 turns | Sonnet: the line spec and 3 station specs, replayed through the real `LineSpecWriter` and its checks | Sonnet: the product, ST1, ST2, ST3, each its own transcript, report, notes and screenshots, then the line check (20 cars, 18 done, 2 rejected by ST3) and its 4 screenshots; the twin opens `src/station/generated/toy-car-line-sonnet/` | no part: a line isn't reviewed yet |

`manifest.json` lists them with their source runs. Choose the scenario on Meet the crew and keep
the Clarifier's suggested messages: the documents and the build are then the saved run's own. (The
carton-labelling conversation and the patched-together `line-demo` build were dropped on
2026-12-16.)

The **simulation crew** (Sim modeller and Sim fixer, batch 5; the Analyst, batch 6) has its own sets in `sim/`
(`sim/manifest.json`), with the `toy-car-line` scenario. They are **team-made, not recorded Claude
runs**: each answer is a model file of the repo plus saved notes, so the replay stays in step with
the files; the Sim validator, its five runs and the comparison with the 3D line run for real
(`sim/.venv`).

| Set | Sim modeller answers | Sim fixer answers |
| --- | --- | --- |
| `toy-car-reference` | the reference model `sim/models/toy-car-line-sonnet/model.py`: accepted first time | (not asked) |
| `toy-car-one-fix` | `agent/sim/fixtures/planted/ignores-breaks.py`, whose ST3 starts cars in the break: the shift check finds it | the reference model: accepted after 1 fix round |

The **Analyst** (batch 6) has one set, also team-made, in the same manifest (`analyst`):

| Set | The plan (a chat message) | The report (a message with `<results>`) |
| --- | --- | --- |
| `toy-car-second-st3` | "Should we buy a second ST3 machine?": the `second-st3` investment, KPIs output, OEE, contribution and hit, 30 runs, per week, with its assumptions | the answer, three sections and two caveats, every number from the toy line's real 30-shift results on the default settings |

Its checklist, the experiment and the number check run for real (`sim/.venv`). Its report fits
the default settings only: after the shift or the money is changed on the Simulation step, the
number check (rightly) finds its numbers missing and the page flags them.

The page and the record say which set was replayed. `make-mock-set.mjs` doesn't touch `sim/`.

## Remaking it

```bash
node --import ./agent/spec-writer/register-json.mjs agent/mock/make-mock-set.mjs
```

It reads the run records on this machine (`agent/clarifier/runs/`, `agent/spec-writer/runs/`,
`agent/pilot/runs/`, `agent/review/runs/`; the sources are at the top of the script), corrects the
early clarifier runs' running cost totals, and shrinks the screenshots to 960 px JPEGs with
ffmpeg so the whole set stays about 1.2 MB.

`node --import ./agent/spec-writer/register-json.mjs agent/mock/make-mock-set.mjs --line` remakes only
the line set, from the page build `agent/builds/cb773a1b` (its clarifier, spec writer and line
build, which must have passed) and the run records its steps name in `agent/pilot/runs/`, leaving
the rest as it is; it also drops the saved runs listed in `DROPPED`. Without ffmpeg (a Mac), `sips`
shrinks the screenshots. The whole-set mode needs the older run records, which may no longer be on
this machine.
