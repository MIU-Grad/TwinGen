# sim/: the simulation side of TwinGen

The SimPy half of the digital twin (simulation crew, issue #47; design in
`docs/STATION_BUILDER_AGENT.md`, section 27 and decision D46). The 3D scene shows what a line
**looks like** when it runs; the SimPy model says how it **performs**: throughput, the bottleneck,
waiting, blocking, breakdowns, scrap, and what changes in a what-if.

```
sim/
├── twinsim/                 the team's fixed library every model is written on
│   ├── params.py            Params: reads params.json, random streams, phase durations
│   ├── recorder.py          Recorder: the only way a model writes events (twinlog v1)
│   ├── blocks.py            Source, Belt, Station, Sink: SimPy blocks that behave like the 3D kit
│   ├── summary.py           summarize(log): every KPI, from the events alone
│   ├── lint.py              static checks of a model before it runs (the validator's first part)
│   └── run.py               the run command (python -m twinsim.run)
├── models/<line>/           one folder per line
│   ├── model.py             the line's SimPy model: build(env, params, rec)
│   ├── params.json          the numbers it reads (written by agent/sim/params.mjs, not by hand)
│   ├── sample.log.json      a saved run (seed 8), the fixture the 3D log player is tested on
│   ├── nominal.log.json     the model without randomness (no variability, breakdowns or scrap)
│   └── twin-nominal.log.json  the 3D line's own run, recorded (source 'twin'): what SimPy must match
├── tests/                   pytest: params, blocks, recorder, the reference model, the lint
├── run.py                   python sim/run.py ... (the run command from anywhere)
├── lint.py                  python sim/lint.py <model.py>: the lint as JSON
├── summarize.py             python sim/summarize.py <log.json>: fills in a log's summary
├── requirements.txt         simpy 4.1.2, pytest
├── FORMAT.md                params.json and the twinlog event log, field by field
└── out/                     what runs write (git-ignored)
```

The only model today is the hand-written reference model of the wooden toy car line
(`models/toy-car-line-sonnet/`). The Sim modeller agent (batch 4) writes the same kind of file for
every other line.

## Setting up

Once, from the repository root:

```bash
python3 -m venv sim/.venv
sim/.venv/bin/pip install -r sim/requirements.txt
```

(Windows: `sim\.venv\Scripts\pip`.) Python 3.10 or newer. `npm run sim` uses `sim/.venv` when it
exists, otherwise `python3` on the PATH.

## Running a line

```bash
npm run sim -- toy-car-line-sonnet                 # seed 7, everything on
npm run sim -- toy-car-line-sonnet --seed 3        # another random run
npm run sim -- toy-car-line-sonnet --no-variability --no-breakdowns --no-scrap   # the nominal line
npm run sim -- toy-car-line-sonnet --set /belts/1/capacity=1                     # a what-if
npm run sim -- toy-car-line-sonnet --json          # the summary as JSON
npm run test:sim                                   # the pytest suite
```

`npm run sim` builds the line's `params.json` fresh from its `line.json` and approved station
specs, writes it to `sim/out/<line>/params.json`, runs `sim/models/<line>/model.py`, prints the
KPI table and keeps the log in `sim/out/<line>/<scenario>-seed<seed>.log.json`. It warns when the
`params.json` kept beside the model no longer matches the specs; `--write-params` updates that copy,
`--keep <name>` saves the run beside the model as `<name>.log.json` (`--sample` is `--keep sample`).

All the options of `npm run sim -- <line>`:

| Option | Does |
|---|---|
| `--seed 7`, `--scenario base` | the run's seed and scenario name |
| `--set /json/pointer=value` | a what-if (repeatable; FORMAT.md, "What-ifs") |
| `--no-variability`, `--no-breakdowns`, `--no-scrap` | the nominal line, piece by piece |
| `--json` | the summary as JSON instead of the table |
| `--write-params` | update the `params.json` kept beside the model |
| `--keep <name>`, `--sample` | keep the run beside the model |
| `--play` | after the run, play its log on the 3D line in Node and report how closely it kept to it ("Playing a run in 3D") |
| `--record-3d` | instead of a SimPy run: run the 3D line in Node and keep its own log as `twin-nominal.log.json` ("Recording the 3D line") |
| `--validate` | instead of a run: the Sim validator ("The Sim validator") |
| `--sandbox` | run Python in the no-network sandbox image instead of `sim/.venv` ("The sandbox") |
| `--pytest` | the pytest suite (what `npm run test:sim` runs) |

Without npm: `sim/.venv/bin/python sim/run.py <model.py> <params.json> [same options]`.

The table, for the nominal toy-car line:

```
Wooden toy car line · scenario base · seed 7 · 523 events
finished True · makespan 394.5 s · 20 out, 0 rejected, 0 in process
throughput 182.5095/h over the run · steady 240.0/h (takt 15.0 s)
lead time mean 138.0 s (min 109.5, max 166.5) · WIP mean 6.9962, max 12

station                      units   util   busy s  starved  blocked  down s fails
ST1 Drill axle holes            20   0.61    240.0      0.0      0.0     0.0     0
ST2 Insert axles                20   0.51    200.0     87.0      0.0     0.0     0
ST3 Check wheels                20   0.76    300.0     94.5      0.0     0.0     0
bottleneck: station ST3 Check wheels
belts: belt-1 at most 4 units, full 0 s, belt-2 at most 7 units, full 0 s
```

Checked by hand (and by `tests/test_toy_car_model.py`): the first car needs ST1 12 s + belt 37 s +
ST2 10 s + belt 35.5 s + ST3 15 s = 109.5 s; ST3 is the slowest station, so the other 19 follow
every 15 s: 109.5 + 19 × 15 = 394.5 s, and 3600 / 15 = 240 cars an hour.

## Writing a model

A model is one Python file:

```python
from twinsim import Belt, Sink, Source, Station

def build(env, params, rec):
    drill, axle, check = params.stations
    supply, finished = Source(env, rec, params), Sink(env, rec)
    to_axle = Belt(env, rec, params.belt_between(drill['id'], axle['id']))
    to_check = Belt(env, rec, params.belt_between(axle['id'], check['id']))
    Station(env, rec, params, drill, inlet=supply, outlet=to_axle)
    Station(env, rec, params, axle, inlet=to_axle, outlet=to_check)
    Station(env, rec, params, check, inlet=to_check, outlet=finished)
```

The rules (the Sim validator checks them: "The Sim validator" below):

1. It defines `build(env, params, rec)`. `env` is a `simpy.Environment`, `params` a
   `twinsim.Params`, `rec` a `twinsim.Recorder`.
2. It imports only `simpy`, `twinsim` and `math`.
3. **Every number comes from `params`**: no time, capacity, rate or size typed into the code. A
   what-if then changes `params.json`, never the model.
4. **Every event goes through `rec`**, so the log is always twinlog v1.
5. **Randomness only from `params.rng(name)`** (never the `random` module): the same seed gives
   the same log, and each stream (`'<station>/times'`, `'<station>/scrap'`, …) is independent of
   the others, so two scenarios with the same seed differ only where their params differ (common
   random numbers).
6. Units are numbered 1, 2, 3… in the order the line releases them, as in the 3D line.

### The library

| | |
|---|---|
| `Params` | `stations`, `station(id)`, `belts`, `belt(id)`, `belt_between(a, b)`, `run_size`, `horizon`, `options` (`variability`, `breakdowns`, `scrap`), `rng(name)`, `sample(phase, rng)`, `expovariate(mean, rng)`, `hash`, `seed` |
| `Source(env, rec, params)` | hands units 1..runSize to the first station, logging `release` |
| `Belt(env, rec, belt)` | a SimPy-driven conveyor: first in first out, `capacity` units, each rides `travelSeconds`, one goes on every `spacingSeconds` and queues one pitch behind the one in front |
| `Station(env, rec, params, station, inlet, outlet)` | a `simpy.Resource` (the machine, with its resource's capacity) and a process: request the machine, take a unit from the inlet (`wait` while there is none), run each phase (`start`/`finish`, the duration drawn from its distribution), check breakdowns before each phase (`down`/`up`), scrap the unit with chance `scrapRate` (`reject`), else put it on the outlet (`block` while it is full, then `leave`), then free the machine |
| `Sink(env, rec)` | the end of the line: `exit` |
| `Recorder` | `release`, `wait`, `arrive`, `start`, `finish`, `block`, `leave`, `reject`, `exit`, `down`, `up`; `done` (an event: every unit has left) |
| `summarize(log)` | the KPIs (FORMAT.md, "summary") |

### How the blocks match the 3D line

The blocks copy what the kit does in the 3D scene (`src/station/kit/Line.js`, `Ports.js`), so the
same numbers give the same timing in both:

| 3D (kit) | twinsim |
|---|---|
| the line's first input port hands out `runSize` products | `Source` |
| a station takes a product only when it has none (`input.take()`), else shows WAITING | `Station` requests its machine, then `inlet.take()`; `wait` when there is nothing |
| the cycle's steps, grouped by the spec's phases | `start`/`finish` per phase; the duration from `spec.simulation.phases` |
| `output.ready()` false while the belt's start isn't clear → HOLDING | `outlet.can_put()` false → `block` until `leave` |
| the belt moves products at `belt.speed`, `pitch` apart, holds `capacity` | `Belt`: `travelSeconds = length / speed`, `spacingSeconds = pitch / speed`, `capacity` |
| the last output port removes the product | `Sink` → `exit` |
| a reject bin (the station counts `status.rejects`) | `scrapRate` → `reject` |
| the kit-standard DOWN state, shown only while the 3D line plays a SimPy log (a self-timed 3D line never breaks down) | `down` / `up` from `spec.simulation.breakdowns` |

### Writing your own block

For behaviour the blocks don't cover (batching, an assembly that joins two flows, a robot shared by
two stations, rework loops), a model writes its own SimPy processes, `Resource`s, `Store`s or
`Container`s. Anything a `Station` takes from needs `can_take()`, `take(station_id)` (a
generator returning a `Unit`), `waiting` (the text shown while starved) and `id`; anything it puts
on needs `can_put(unit)`, `put(station_id, unit)` (a generator) and `id`. Events still go through
`rec`.

## Playing a run in 3D

SimPy runs a whole scenario at once; the 3D line then **plays its log**. Nothing in a generated
station changes: `src/sim/SimLineDriver.js` attaches to a running `ProductionLine` and works
through the two things every station already uses, its ports and its kit `StepSequencer`.

| In the log | What the driver does | What the 3D line shows |
|---|---|---|
| `arrive` of unit n at a station | its `input.take()` gives nothing before that time (on the first station, the release time) | WAITING, with the station's own waiting text |
| `start`/`finish` of a phase | each step of that phase is stretched when it begins (`StepSequencer.stretch`) so the phase ends at the log's `finish`: `factor = (finish − now − downtime still to come) / nominal time left`, between 1/3 and 20; anchored to the end, so a late start catches up. Wait and hold steps are cut to the next time the log gives | the station's own motion, slower or faster |
| `leave` onto a belt | its `output.ready()` stays false before that time | HOLDING |
| `down` / `up` | the station's sequencer stops (frozen in place) | the kit-standard **DOWN** state, step `Breakdown: <name>`, the stack light on alarm |
| `reject` | before the station takes the unit, `product.data.reject` is set to true (false otherwise); the station's own reject path follows it (kit HANDBOOK, 14.1) | the car goes to the reject bin |

The driver keeps a list of anything the 3D line did that the log doesn't have (`problems`) and
how far behind the log it ran (`lateness`). The line's status gets a **Timeline** row:
`Self-timed`, or `SimPy log · seed 8 · scenario base · on time` (or `… behind`).

**In the browser:** add `simlog=` to the address.

```
http://localhost:5173/?scene=toy-car-line-sonnet&simlog=sample
http://localhost:5173/?scene=toy-car-line-sonnet&simlog=/sim/out/toy-car-line-sonnet/base-seed3.log.json
```

`sample` is the model's own `sample.log.json`; anything else is a URL the dev server serves (the
repository root is served, so `sim/out/` works). `src/sim/address.js` reads it when the app starts
(`main.js` imports it first, since `?scene=` is then cleared from the address), and the line's
`show()` fetches the log, checks it is twinlog v1 for this line and attaches the driver. A log
that doesn't fit goes to the Timeline row and the console, and the line runs self-timed.

**In the terminal:** `npm run sim -- <line> --seed 3 --play` runs the model, then plays the log on
the 3D line in Node (no browser, `src/sim/headless.js`) and prints:

```
played on the 3D line: finished true at 469.52 s (SimPy 469.5116 s)
hand-overs off by at most 0.009 s; 0 not in the SimPy log; most behind 0.009 s
```

"Hand-overs" compares every `arrive`, `leave`, `reject` and `exit` the 3D line made (recorded
while it played) with the log's. The 3D line steps in frames of 1/60 s, so up to about 0.017 s is
expected.

## Recording the 3D line

`src/sim/TwinRecorder.js` writes what the 3D line does as a twinlog (`source: "twin"`), with the
same hooks: the ports (`arrive`, `block`, `leave`, `exit`, `wait` with the station's text) and
`StepSequencer.onStepStart` (each state's phase from the station's `stateToPhase`, giving `start`
and `finish`). Times are exact within a frame (the line's clock plus the sequencer's own `now`). A
reject is logged when the station's reject path ends (the car is removed partway through the
output phase, but the station is busy until the phase ends). No breakdowns: a self-timed 3D line
never breaks down.

```bash
npm run sim -- toy-car-line-sonnet --record-3d     # → sim/models/toy-car-line-sonnet/twin-nominal.log.json
```

This runs the line in Node with every unit good (no rejects) and fills in the summary with
`summarize.py`, so it compares number for number with SimPy's nominal run. For the toy-car line
both say **394.5 s**, and every phase's mean is the same. Record it again whenever a station of the
line is rebuilt.

`src/sim/conformance.js` makes the comparison (`compareRuns(simLog, twinLog)`): the makespan, the
units out, and for each station when it took its first unit and the mean of each phase, each within
**2 % or 0.6 s**, whichever is larger.

## The Sim validator

`agent/sim/validator.mjs`, plain code: is a line's `model.py` right? The Sim fixer (batch 4) gets
its problems; nothing here asks a model.

```bash
npm run sim -- toy-car-line-sonnet --validate
```

```
Sim validator · toy-car-line-sonnet · local · PASSED
  run seed A        finished true, makespan 398.5073 s, 17 out, 3 rejected
  run seed A again  finished true, makespan 398.5073 s, 17 out, 3 rejected
  run seed B        finished true, makespan 469.5116 s, 19 out, 1 rejected
  run nominal       finished true, makespan 394.5 s, 20 out, 0 rejected
  SimPy (nominal) vs 3D:
    ok  makespan (s)                                     394.5     394.5
    …   (every station: first unit taken, each phase's mean)
```

1. **The lint** (`twinsim/lint.py`; also `python sim/lint.py <model.py>`), before anything runs.
   Errors stop the validator here:
   - `syntax`: not valid Python;
   - `imports`: a module other than `simpy`, `twinsim` and `math`;
   - `builtins`: `open`, `eval`, `exec`, `compile`, `__import__`, `getattr` and the like;
   - `dunder`: an attribute like `__class__` (the way out of any sandbox);
   - `build`: no top-level `build(env, params, rec)`;
   - `numbers`: a number typed into `env.timeout(...)` or a resource's capacity.

   Any other number typed in is a warning (0, 1, -1 and list indexes are fine).
2. **Four runs** on `params.json`: seed A (7) twice, seed B (8), and seed A nominal.
3. **Each log is checked:**
   - (1) twinlog v1, in time order;
   - (2) every unit accounted for, never in two places;
   - (3) no belt or station over its capacity;
   - (4) every unit through the stations in line order, each station's phases in order;
   - (5) every phase within the spec's min..max, and exactly `typical` in the nominal run;
   - (8) breakdowns and rejects only where params has them, and every `down` gets its `up`;
   - (9) the run finishes, and every station and belt is used.
4. **Across the runs:**
   - (6) the same seed gives the same events, and another seed other events when anything is random;
   - (7) the steady throughput is never above the slowest station's (240 an hour for the toy car).
5. **(10) Conformance:** the nominal run against `twin-nominal.log.json` (above). Without a 3D log
   this is a warning, not a problem.

Each problem is `{ check, where, message }`, the shape the spec checks use. `agent/sim/fixtures/planted/`
holds the reference model with one planted mistake each (README there). The validator catches all
six:

- a time typed in;
- `import random`;
- a station skipped;
- a belt that never fills;
- every phase at half its time;
- cars that never leave.

## The sandbox

A model an agent wrote runs in the pilot's no-network sandbox, never on the machine itself (D28,
D46). `agent/pilot/Dockerfile` adds Python with SimPy 4.1.2 in `/opt/twinsim`; `agent/sim/python.mjs`
runs it with:

- no network;
- 1 core, 512 MB of memory and 64 processes;
- the `node` user;
- `sim/` read-only at `/sim`, and the run's own folder at `/work`;
- 60 s at most.

```bash
docker build -t twingen-pilot agent/pilot        # once, and after the Dockerfile changes
npm run sim -- toy-car-line-sonnet --validate --sandbox
```

The team's own models and the tests use `sim/.venv` (`mode: 'local'`).

## Tests

`npm run test:sim` (or `cd sim && .venv/bin/python -m pytest`): 34 tests.

- `tests/test_params.py`: loading, the shape checks, overrides by JSON pointer, options, random
  streams fixed by seed and name, sampling inside min..max.
- `tests/test_blocks.py`: one station's pace, belt travel and the slowest station setting the pace,
  a full belt blocking the station before it, belt spacing, breakdowns and repairs, scrap, a
  station of capacity 2, the recorder refusing events that aren't twinlog, the horizon.
- `tests/test_toy_car_model.py`: the reference model against the hand calculation, same seed →
  same log, every car accounted for, route order and phase times within min..max, belts within
  capacity, the log's shape.
- `tests/test_lint.py`: the reference model is clean, and each lint rule catches its mistake;
  list indexes are not counted as numbers.

The JS side (`npm test`):

- `agent/sim/params.test.mjs`: `params.mjs`, and that `sample.log.json` is twinlog v1.
- `src/sim/sim.test.js`, the 3D side, in Node:
  - the sequencer's `now` and `stretch`;
  - `LogTimeline`;
  - the recorded 3D run equals SimPy's nominal run and the kept `twin-nominal.log.json`;
  - `sample.log.json` played within 1/30 s, with ST1's DOWN, the alarm and the same reject;
  - the Timeline row;
  - the `?simlog=` address.
- `agent/sim/validator.test.mjs`:
  - the log checks on hand-made logs, without Python;
  - the reference model passing, and each planted mistake caught. This part needs `sim/.venv`, so
    it is skipped without it.

CI runs all of it. The `sim` job sets up a venv, runs pytest, then runs
`npx vitest run agent/sim src/sim` with that venv, so the planted-model tests run there too.
