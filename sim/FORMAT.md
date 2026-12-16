# Simulation formats: params.json and twinlog v1

Two JSON documents connect the simulation to the rest of TwinGen:

- **`params.json`** (`twinsim-params` v1): the numbers a line's model reads. Written by plain
  code (`agent/sim/params.mjs`) from the line builder's files; never by hand, never by an agent.
- **twinlog** (`twinlog` v1): what happened, unit by unit, in time order. Written by a SimPy model
  through twinsim's `Recorder`, and recorded from the 3D line in the same format
  (`src/sim/TwinRecorder.js`), so the two can be compared and the 3D line can play a SimPy run
  (`src/sim/SimLineDriver.js`; README, "Playing a run in 3D"). Schema:
  `src/sim/twinlog.schema.json`, checked by `checkTwinlog()` in `src/sim/twinlog.js`.

---

## params.json (twinsim-params v1)

```json
{
  "format": "twinsim-params",
  "formatVersion": 1,
  "line": "toy-car-line-sonnet",
  "name": "Wooden toy car line",
  "runSize": 20,
  "horizon": 6300,
  "options": { "variability": true, "breakdowns": true, "scrap": true },
  "product": { "id": "ToyCar", "stages": ["body", "drilled", "axled", "checked"] },
  "belt": { "speed": 0.1, "pitch": 0.16, "width": 0.1, "height": 0.9 },
  "stations": [
    {
      "id": "toy-car-line-drill", "code": "ST1", "name": "Drill axle holes", "label": "ST1 Drill axle holes",
      "takes": "body", "gives": "drilled",
      "resources": { "drill": { "capacity": 1, "equipment": ["DrillUnit", "ClampHead", "StationBelt"] } },
      "phases": {
        "intake": { "resource": "drill", "distribution": "fixed", "min": 3.6, "typical": 3.6, "max": 3.6 },
        "work": { "resource": "drill", "distribution": "triangular", "min": 5.2, "typical": 5.2, "max": 5.46 },
        "output": { "resource": "drill", "distribution": "fixed", "min": 3.2, "typical": 3.2, "max": 3.2 }
      },
      "breakdowns": [{ "resource": "drill", "name": "Bit change", "mtbf": 3000, "mttr": 30 }],
      "scrapRate": 0,
      "stateToPhase": { "INFEED": "intake", "CLAMPING": "work", "DRILLING": "work", "OUTPUT": "output" }
    }
  ],
  "belts": [
    {
      "id": "belt-1", "from": "toy-car-line-drill", "to": "toy-car-line-axle",
      "length": 3.7, "capacity": 23, "travelSeconds": 37, "spacingSeconds": 1.6,
      "waiting": "Waiting for ST1 Drill axle holes"
    }
  ],
  "sources": { "lineJson": "...", "stationSpecs": ["..."] }
}
```

| Field | From | Meaning |
|---|---|---|
| `line`, `name`, `runSize`, `product`, `belt` | `line.json` | the line's id and name, units per run, the product's stages, the belt |
| `horizon` | 10 × `line.json` `expectedRunSeconds` | the run stops here even if units are stuck (`summary.finished` is then false) |
| `options` | default all `true` | `variability` false: every phase takes its `typical` time; `breakdowns` false: nothing breaks; `scrap` false: nothing is rejected. The run command's `--no-…` flags set them |
| `stations[]` | `line.json` order + each station's approved spec (`line/stations/<st>.json`) | `id` is the line's station id; `label` is what the 3D line shows (`ST1 Drill axle holes`) |
| `stations[].resources` | `spec.simulation.resources` | by resource id: how many units it works on at once, and the equipment it stands for |
| `stations[].phases` | `spec.simulation.phases` | by phase (`intake`, `work`, `output`): the resource and the duration's distribution (`fixed`: always `typical`; `triangular`: min, max, mode `typical`; `uniform`: min..max). `validateSpec` keeps `min` at least the 3D cycle's own steps |
| `stations[].breakdowns` | `spec.simulation.breakdowns` | `mtbf`: mean seconds of **working** between failures; `mttr`: mean seconds to repair; both exponential |
| `stations[].scrapRate` | `spec.simulation.scrapRate` | the share of units the station rejects |
| `stations[].stateToPhase` | `spec.process.steps` (`stateToPhase()` in `params.mjs`) | which phase each of the 3D station's states belongs to: how the 3D side turns a state into a phase (the recorder's `start`/`finish`, the player's stretch). A state used in two phases is left out, so it is never guessed |
| `belts[]` | `line.json` `belts` + `belt` | `capacity` units at once; `travelSeconds` = `length / belt.speed`; `spacingSeconds` = `belt.pitch / belt.speed`; `waiting` is the text the next station shows while starved |
| `sources` | | the files it was built from |

**Why `travelSeconds` is not `line.json`'s.** `line.json` times a belt with the kit's trapezoid
(0.3 s ramp), but the 3D line's belt (`ProductionLine.advanceBelt`) moves products at a constant
speed. The simulation follows what the 3D line actually does: 3.7 m at 0.1 m/s is 37 s, not 37.3 s.

**What-ifs.** A scenario is params.json with some values changed, named by JSON pointer:
`--set /belts/1/capacity=1`, `--set /stations/1/breakdowns/0/mtbf=60`. `Params.from_data(data,
overrides={...})` in Python and `applyOverrides(params, {...})` in `agent/sim/params.mjs` do the
same. A pointer must name something that exists.

---

## twinlog v1

```json
{
  "format": "twinlog", "formatVersion": 1,
  "line": "toy-car-line-sonnet", "name": "Wooden toy car line",
  "source": "simpy", "scenario": "base", "seed": 8,
  "options": { "variability": true, "breakdowns": true, "scrap": true },
  "paramsHash": "…", "modelHash": "…",
  "runSize": 20, "horizon": 6300,
  "stations": [{ "id": "toy-car-line-drill", "code": "ST1", "name": "Drill axle holes", "label": "ST1 Drill axle holes",
                 "stateToPhase": { "INFEED": "intake", "CLAMPING": "work", "DRILLING": "work", "OUTPUT": "output" } }],
  "belts": [{ "id": "belt-1", "from": "toy-car-line-drill", "to": "toy-car-line-axle", "capacity": 23 }],
  "events": [
    { "t": 0, "kind": "release", "station": "toy-car-line-drill", "unit": 1 },
    { "t": 0, "kind": "arrive", "station": "toy-car-line-drill", "unit": 1, "source": "source" },
    { "t": 0, "kind": "start", "station": "toy-car-line-drill", "unit": 1, "phase": "intake" },
    { "t": 3.6, "kind": "finish", "station": "toy-car-line-drill", "unit": 1, "phase": "intake" }
  ],
  "summary": { "finished": true, "makespan": 469.5116 }
}
```

### Header

| Field | Meaning |
|---|---|
| `source` | `simpy` (a model's run) or `twin` (recorded from the 3D line by `TwinRecorder`; its `modelHash` is null and it is written with `summary: null`, filled in by `python sim/summarize.py <log>`) |
| `scenario`, `seed`, `options` | what was run |
| `paramsHash` | SHA-256 of the params as run (keys sorted), so a log can be matched to its params |
| `modelHash` | SHA-256 of `model.py` |
| `stations`, `belts` | the line, in order. Each station also carries `label` (what the 3D line shows, `ST1 Drill axle holes`) and `stateToPhase` (from params), so the 3D player needs nothing but the log |

### Events

Every event has `t` (seconds since the run started, rounded to the microsecond) and `kind`. Units
are serials 1…runSize, in release order: the same numbers the 3D products carry.

| `kind` | Fields | When |
|---|---|---|
| `release` | `station`, `unit` | the unit enters the line at the first station |
| `wait` | `station`, `reason` | the station is free but has nothing to take (starved), until its next `arrive`. `reason` is the 3D text: `Waiting for ST1 Drill axle holes`, or `Run complete: every unit released` |
| `arrive` | `station`, `unit`, `source` | the station takes the unit; `source` is `source` (the supply) or the belt's id |
| `start` / `finish` | `station`, `unit`, `phase` | a phase (`intake`, `work`, `output`) begins / ends |
| `block` | `station`, `unit`, `belt` | the unit is done but the belt has no room (blocked, HOLDING in 3D), until `leave` |
| `leave` | `station`, `unit`, `belt` | the unit goes onto the belt to the next station |
| `reject` | `station`, `unit`, `reason` | the unit leaves the line here (scrap, a reject bin) |
| `exit` | `station`, `unit` | the unit leaves the line finished, after the last station |
| `down` / `up` | `station`, `name`, `resource` | a breakdown stops the station / is repaired |

**In a `twin` log**, recorded from the 3D line:

- `wait` carries the station's own waiting text.
- A `reject` is written when the station's reject path ends. The 3D station removes the car partway
  through its output phase, but it stays busy until the phase ends, as in SimPy.
- There are no `down`/`up` events (a self-timed 3D line never breaks down).

A unit's path: `release` → (`arrive` → `start`/`finish` × phases → [`block`] → `leave`) per station
→ `exit`, or `reject` at some station. A station's time splits into busy (between `start` and
`finish`), starved (`wait` → `arrive`), blocked (`block` → `leave`) and down (`down` → `up`).

### summary

Worked out by `twinsim/summary.py` from the events alone, so a 3D-recorded log gets the same
summary and every number can be traced to events.

| Field | Meaning |
|---|---|
| `finished` | every unit left the line (exited or rejected) before the horizon |
| `makespan` | seconds until the last unit left (the last event, if not finished) |
| `released`, `exited`, `rejected`, `inProcess` | units; `released = exited + rejected + inProcess` |
| `throughputPerHour` | exited units per hour over the whole run (includes filling the empty line, so it is low for a short run) |
| `taktSeconds`, `steadyPerHour` | the mean time between exits, and 3600 / that: the rate once the line is full |
| `leadTime` | `mean`, `min`, `max` seconds from `release` to `exit` |
| `wip` | units in the line: time-weighted `mean`, and `max` |
| `belts.<id>` | `maxUnits` at once; `fullSeconds`: time it had no room |
| `stations.<id>` | `units` handed on or rejected; `busy`, `starved`, `blocked`, `down` seconds; `breakdowns` (count); `utilisation` = busy / makespan. **Starved counts only until the station's last unit**: after it, the run is over for that station, not waiting |
| `bottleneck`, `bottleneckKind` | what limits the line longest: a station's active time (busy + down) or a belt's full time; `bottleneckKind` is `station` or `belt` |
