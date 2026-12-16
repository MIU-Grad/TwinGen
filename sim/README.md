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
│   └── run.py               the run command (python -m twinsim.run)
├── models/<line>/           one folder per line
│   ├── model.py             the line's SimPy model: build(env, params, rec)
│   ├── params.json          the numbers it reads (written by agent/sim/params.mjs, not by hand)
│   └── sample.log.json      a saved run (seed 8), the fixture the 3D log player is tested on
├── tests/                   pytest: params, blocks, recorder, the reference model
├── run.py                   python sim/run.py ... (the run command from anywhere)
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
`--sample` saves the run as the model's `sample.log.json`.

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

The rules (the Sim validator, batch 3, will check them):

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
| — (the 3D line has no breakdowns yet; batch 2 adds a DOWN state) | `down` / `up` from `spec.simulation.breakdowns` |

### Writing your own block

For behaviour the blocks don't cover (batching, an assembly that joins two flows, a robot shared by
two stations, rework loops), a model writes its own SimPy processes, `Resource`s, `Store`s or
`Container`s. Anything a `Station` takes from needs `can_take()`, `take(station_id)` (a
generator returning a `Unit`), `waiting` (the text shown while starved) and `id`; anything it puts
on needs `can_put(unit)`, `put(station_id, unit)` (a generator) and `id`. Events still go through
`rec`.

## Tests

`npm run test:sim` (or `cd sim && .venv/bin/python -m pytest`): 27 tests.

- `tests/test_params.py`: loading, the shape checks, overrides by JSON pointer, options, random
  streams fixed by seed and name, sampling inside min..max.
- `tests/test_blocks.py`: one station's pace, belt travel and the slowest station setting the pace,
  a full belt blocking the station before it, belt spacing, breakdowns and repairs, scrap, a
  station of capacity 2, the recorder refusing events that aren't twinlog, the horizon.
- `tests/test_toy_car_model.py`: the reference model against the hand calculation, same seed →
  same log, every car accounted for, route order and phase times within min..max, belts within
  capacity, the log's shape.

The JS side (`npm test`) checks `agent/sim/params.mjs` and that `sample.log.json` is twinlog v1
(`agent/sim/params.test.mjs`). CI runs both: the `sim` job sets up a venv and runs pytest.
