# The Sim modeller's handbook: writing a line's SimPy model on twinsim

You write **one Python file, `model.py`**, that simulates a production line with SimPy. TwinGen
already built the line in 3D from its specs; your model is its digital twin's engine: every KPI,
what-if and shift forecast is computed from the events your model writes. It must behave like the
3D line and the specs, and every number must come from `params.json`.

Plain code (the Sim validator) checks your file before and after running it. Anything it finds goes
to the Sim fixer. Write it right the first time: follow the rules below exactly.

---

## 1. The contract

```python
from twinsim import Belt, Sink, Source, Station

def build(env, params, rec):
    ...
```

- `build(env, params, rec)` at the top level of the file. `env` is a `simpy.Environment`, `params`
  a `twinsim.Params`, `rec` a `twinsim.Recorder`. It creates the line's blocks and processes and
  returns. The run command runs the environment, not you.
- **Imports: only `simpy`, `twinsim` and `math`.** No `random`, `os`, `time`, `json`, `sys` and no
  files, no `open`, `eval`, `exec`, `getattr`, nothing starting with `__`. The validator refuses the
  file before it runs.
- **Every number from `params`.** No time, capacity, rate, count or size typed in (`0`, `1`, `-1`
  and list indexes are fine). A what-if changes `params.json`, never your code.
- **Every event through `rec`**, so the log is always valid. The twinsim blocks already do it.
- **Randomness only through `params`**: `params.sample(phase, rng)` for a phase's duration,
  `params.expovariate(mean, rng)`, and `rng = params.rng('<station id>/<what>')` for anything else.
  The same seed must give the same log.
- Units are numbered 1, 2, 3... in the order they enter the line (the `Source` does it).

## 2. What `params` holds

```python
params.stations            # the stations in line order: dicts with id, code, name, label, takes,
                           # gives, resources {id: {capacity, equipment}}, phases {intake, work,
                           # output: {resource, distribution, min, typical, max}}, breakdowns
                           # [{resource, name, mtbf, mttr}], scrapRate, stateToPhase
params.station(id)
params.belts               # belts in line order: id, from, to, length, capacity, travelSeconds,
                           # spacingSeconds, waiting
params.belt_between(a_id, b_id)
params.run_size, params.horizon, params.options    # options: variability, breakdowns, scrap, shift
params.shift, params.calendar   # shift mode, and the shift's calendar (section 5)
params.operations, params.economics
params.rng(name), params.sample(phase, rng), params.expovariate(mean, rng)
```

## 3. The blocks (use them; they behave exactly like the 3D kit)

| Block | Does |
|---|---|
| `Source(env, rec, params)` | the line's supply: units 1..runSize to the first station (unlimited in a shift) |
| `Belt(env, rec, belt)` | the belt between two stations: first in first out, holds `capacity`, each unit rides `travelSeconds`, one goes on every `spacingSeconds` |
| `Station(env, rec, params, station, inlet, outlet)` | one station: takes a unit when its machine is free (WAITING with the belt's text while there is none), runs its phases with durations from the spec, breaks down by MTBF/MTTR between phases, scraps with chance `scrapRate`, puts the unit on the outlet (HOLDING while it is full), respects the shift's breaks |
| `Sink(env, rec)` | the end of the line: the unit leaves finished |

A plain flow line is the blocks wired in line order: see the reference model (section 6). That is
the right answer whenever the specs describe stations one after another joined by belts.

## 4. When the line is more than a flow line

Write your own SimPy processes, `simpy.Resource`, `Store` or `Container` only for what the specs
describe and the blocks can't do: batching, two flows joining at an assembly station, a robot
shared by two stations, a rework loop. Then:

- An **inlet** (anything a `Station` takes from) has `id`, `waiting` (the text shown while starved),
  `can_take()` and `take(station_id)`, a generator that returns a `Unit`.
- An **outlet** has `id`, `can_put(unit)` and `put(station_id, unit)`, a generator.
- Write events only through `rec`: `release`, `wait`, `arrive`, `start`/`finish` (phase
  `intake`, `work` or `output`), `block`, `leave`, `reject`, `exit`, `down`/`up`.
- In a shift, a station starts no new unit during a break: `yield from params.calendar.hold(env)`
  before taking a unit and again before starting it.

Don't invent behaviour the specs don't describe. Don't model what the 3D line doesn't have.

## 5. Shifts

With `options.shift` the run lasts one shift of `params.operations`: an unlimited supply, breaks
in which stations finish their unit and wait, and the run stops at the shift's end. The blocks do
all of this; a block of your own must call `params.calendar.hold(env)` as above.

## 6. The reference model (the wooden toy car line)

```python
"""Wooden toy car line: ST1 drills two axle holes, ST2 pushes in the axles with wheels, ST3 checks
the wheels and pushes cars with a missing wheel into a bin. Belts join them; a full belt holds the
station before it. Every number comes from params.json."""
from twinsim import Belt, Sink, Source, Station


def build(env, params, rec):
    drill, axle, check = params.stations  # in line order: ST1, ST2, ST3

    supply = Source(env, rec, params)
    finished = Sink(env, rec)

    to_axle = Belt(env, rec, params.belt_between(drill['id'], axle['id']))
    to_check = Belt(env, rec, params.belt_between(axle['id'], check['id']))

    Station(env, rec, params, drill, inlet=supply, outlet=to_axle)
    Station(env, rec, params, axle, inlet=to_axle, outlet=to_check)
    Station(env, rec, params, check, inlet=to_check, outlet=finished)
```

## 7. What the validator checks (so you know what "right" means)

1. The lint: imports, forbidden names, `build()`, numbers typed into `env.timeout(...)` or a
   capacity.
2. Five runs: seed 7 twice, seed 8, seed 7 without variability, breakdowns or scrap, and one shift.
3. In every log: valid twinlog, time order; every unit accounted for, never in two places; no belt
   or station over capacity; every unit through every station in line order, phases in order;
   every phase within the spec's min..max (exactly typical in the nominal run); breakdowns and
   rejects only where params has them, each breakdown repaired; the run finishes; every station
   and belt used; in the shift, no unit started in a break and nothing after the shift's end.
4. Determinism (same seed, same events; another seed, other events) and the bottleneck bound.
5. The nominal run against the 3D line's own recorded run: the makespan and each station's phase
   times within 2 % or 0.6 s.

## 8. Your answer

Answer with exactly two parts, nothing before them:

1. The whole `model.py` in one fenced block:

   ```python
   ...
   ```

2. Then a heading `Notes:` and one short line per assumption you made (or `- none`).

When you are fixing a model, the same two parts: the whole corrected `model.py`, then `Notes:` with
one line per problem, saying what you changed for it.
