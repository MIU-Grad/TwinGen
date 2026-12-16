# Simulation formats: params.json, twinlog v1, results.json and the shift timeline

Three JSON documents connect the simulation to the rest of TwinGen:

- **`params.json`** (`twinsim-params` v1): the numbers a line's model reads. Written by plain
  code (`agent/sim/params.mjs`) from the line builder's files; never by hand, never by an agent.
- **twinlog** (`twinlog` v1): what happened, unit by unit, in time order. Written by a SimPy model
  through twinsim's `Recorder`, and recorded from the 3D line in the same format
  (`src/sim/TwinRecorder.js`), so the two can be compared and the 3D line can play a SimPy run
  (`src/sim/SimLineDriver.js`; README, "Playing a run in 3D").
- **`results.json`** (`twinsim-results` v1): an experiment's KPIs over many shifts with their 95 %
  ranges, per scenario. Written by `twinsim/experiment.py`; what the KPIs mean is in
  `sim/KPIS.md`. Schema:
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
  "operations": {
    "shift": { "lengthHours": 8, "breaks": [{ "name": "Break", "afterHours": 4, "minutes": 30 }] },
    "shiftsPerWeek": 10, "start": "empty", "warmupHours": 1,
    "target": { "perShift": 1530, "assumed": true },
    "assumed": true
  },
  "economics": {
    "currency": "EUR", "marginPerUnit": 5, "scrapCostPerUnit": 2, "downtimeCostPerHour": 200,
    "investments": [{ "id": "second-st3", "name": "Second ST3 Check wheels machine", "price": 20000,
                      "set": { "/stations/2/resources/cell/capacity": 2 } }],
    "assumed": true
  },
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
| `options` | default all `true` | `variability` false: every phase takes its `typical` time; `breakdowns` false: nothing breaks; `scrap` false: nothing is rejected. The run command's `--no-…` flags set them. `shift` true (`--shift`): the run lasts one shift of `operations` instead of `runSize` units, with an unlimited supply |
| `operations` | defaults, marked `assumed` until the user sets them | the shift (KPIS.md, section 1): `shift.lengthHours`, `shift.breaks[]` (`name`, `afterHours` from the shift's start, `minutes`); `shiftsPerWeek` (for the per-week figures); `start` `empty` or `running` (a warm-up of `warmupHours` first); `target.perShift` (default: 85 % of planned time ÷ the bottleneck's ideal cycle). twinsim's `Calendar` (`twinsim/shift.py`) checks it: breaks inside the shift, not overlapping |
| `economics` | defaults, marked `assumed` | the money rates: `currency`, `marginPerUnit` (what a good unit contributes), `scrapCostPerUnit`, `downtimeCostPerHour`; `investments[]`: `id`, `name`, `price`, and `set` (JSON pointer → value, the change the investment makes). By default one: one more machine at the bottleneck (its resources' capacity + 1) |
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
| `shift` | only in shift mode: `start`, `end` (run seconds; a warm-up comes before `start`), `plannedSeconds`, `breaks[]` (`name`, `start`, `end`). The KPIs are measured over it (KPIS.md) |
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

In a shift log the summary covers the whole run up to the shift's end (`finished` is true when
the shift ran to its end; `makespan` is the end). The shift's own KPIs come from `twinsim/kpis.py`
(KPIS.md).

---

## results.json (twinsim-results v1)

What `npm run sim -- <line> --runs 30 [--compare …] [--what-if …]` writes to
`sim/out/<line>/results.json` (`python sim/experiment.py`). Every number in it is computed by code
from the runs' events; the Analyst (batch 6) may only quote numbers found here (its number check,
`agent/sim/analyst.mjs`).

Scenarios come from `--compare <id>` (an investment), `--what-if 'name={…}'` and, since batch 6,
`--scenarios file.json`: a list of `{ "id", "name", "set": { "/pointer": value }, "kind", "price" }`
(`id` letters, digits, `-` and `_`, not `base` or `no-breakdowns`; `kind` defaults to `custom`; a
`price` above 0 gives the scenario a `payback`). The Analyst's plan and the Simulation step's
what-ifs reach the runner this way.

```json
{
  "format": "twinsim-results", "formatVersion": 1,
  "line": "toy-car-line-sonnet", "name": "Wooden toy car line",
  "modelHash": "…", "paramsHash": "…",
  "runs": 30, "seeds": [1, 2, "…", 30],
  "shift": { "start": 0, "end": 28800, "plannedSeconds": 27000, "breaks": ["…"], "lengthHours": 8, "startState": "empty" },
  "shiftsPerWeek": 10,
  "target": { "perShift": 1530, "assumed": true },
  "operationsAssumed": true,
  "economics": { "currency": "EUR", "marginPerUnit": 5, "scrapCostPerUnit": 2, "downtimeCostPerHour": 200, "assumed": true },
  "bottleneck": "toy-car-line-check",
  "week": { "output": { "mean": 16660, "low": 16580, "high": 16740, "…": "…" } },
  "breakdownCost": { "unitsPerShift": { "mean": 18.8, "low": 12.3, "high": 25.3 }, "moneyPerShift": 181, "moneyPerWeek": 1812, "…": "…" },
  "scenarios": [
    { "id": "base", "name": "Base case", "kind": "base",
      "kpis": { "output": { "n": 30, "mean": 1666, "sd": 21, "low": 1658, "high": 1674, "min": 1620, "max": 1702 }, "oee": { "…": "…" } },
      "stations": { "toy-car-line-axle": { "oee": { "…": "…" }, "observed": { "stops": 1104, "mtbf": 490, "mttr": 30 } } },
      "downtime": [{ "station": "toy-car-line-axle", "cause": "Jammed insertion", "minutes": { "…": "…" }, "stops": { "…": "…" } }],
      "perRun": [{ "seed": 1, "output": 1664, "oee": 0.92, "contribution": 8120 }] },
    { "id": "second-st3", "kind": "investment", "price": 20000, "set": { "/stations/2/resources/cell/capacity": 2 },
      "kpis": { "…": "…" }, "vsBase": { "output": { "mean": 427.6, "low": 419.5, "high": 435.8 }, "…": "…" },
      "payback": { "shifts": 9.5, "weeks": 1 } },
    { "id": "no-breakdowns", "kind": "reference", "options": { "breakdowns": false }, "…": "…" }
  ]
}
```

| Field | Meaning |
|---|---|
| `shift` | the shift's calendar as in a shift log (`start`, `end`, `plannedSeconds`, `breaks`), plus `lengthHours` and `startState` (`empty` or `running`) |
| a *range* | `{ n, mean, sd, low, high, min, max }`: `low`..`high` is the 95 % confidence interval of the mean (`twinsim/stats.py`) |
| `scenarios[].kind` | `base`; `investment` (from `economics.investments`, `--compare`, or a `--scenarios` entry with that kind); `custom` (`--what-if`, `--scenarios`); `reference` (without breakdowns, for `breakdownCost`) |
| `scenarios[].kpis` | a range for each line KPI: `output`, `scrap`, `attainment`, `hit` (its mean is the share of shifts that reached the target), `throughputPerHour`, `oee`, `availability`, `performance`, `quality`, `contribution`, `downtimeCost`, `downtimeMinutes`, `stops`, `wipMean`, `leadTimeMean`, `leadTimeP95`, and the losses `lossBreakdowns`, `lossStarved`, `lossBlocked`, `lossSpeed`, `lossAfterBottleneck` |
| `scenarios[].stations.<id>` | ranges of `units`, `oee`, `availability`, `utilisation`, `starvedShare`, `blockedShare`, `downMinutes`, `stops`, `bottleneckShare`; `observed`: stops, MTBF (working seconds per failure) and MTTR (seconds per repair), pooled over the runs |
| `scenarios[].downtime` | per station and cause, minutes and stops per shift, longest first |
| `scenarios[].perRun` | seed, output, OEE and contribution of each run (for a chart, or to play a run again: the seed and the params give the same log) |
| `scenarios[].vsBase` | paired differences to the base case, run by run on the same seeds: `output`, `oee`, `throughputPerHour`, `contribution`, `downtimeMinutes`, `leadTimeMean` |
| `scenarios[].payback` | for an investment with a price: `shifts` and `weeks` until its gain in contribution pays the price (null: it gains nothing) |
| `breakdownCost` | against the reference without breakdowns: `unitsPerShift` and `unitsPerWeek` lost, `lostContributionPerShift`, `downtimeCostPerShift`, `moneyPerShift`, `moneyPerWeek` |
| `week` | the base case per week (`shiftsPerWeek` × per shift): `output`, `scrap`, `contribution`, `downtimeMinutes` |

## timeline.json (twinsim-timeline v1, batch 8)

One shift minute by minute, for watching it in the digital twin's 3D view
(`python sim/run.py <model.py> <params.json> --shift --timeline timeline.json`,
`sim/twinsim/timeline.py`; the agent server's `GET /builds/:id/sim/shift` sends it with the shift's
log). It is worked out from the shift log's events with the definitions of `kpis.py` (sim/KPIS.md),
so **its last minute is the shift's KPIs exactly** (pytest `sim/tests/test_timeline.py`), and the
page reads every number in its overlay from here; it computes none.

```json
{
  "format": "twinsim-timeline", "formatVersion": 1,
  "line": "toy-car-line-sonnet", "scenario": "base", "seed": 7,
  "step": 60, "start": 0, "end": 28800,
  "bottleneck": "toy-car-line-check", "idealCycle": 15.0, "target": 1530, "currency": "EUR",
  "stations": [{ "id": "toy-car-line-drill", "code": "ST1", "name": "Drill axle holes" }, "…"],
  "series": {
    "t": [60, 120, "…", 28800], "planned": [60, 120, "…"], "good": [2, 6, "…"], "scrap": [0, 0, "…"],
    "oee": [0.25, 0.5, "…"], "availability": ["…"], "performance": ["…"], "quality": ["…"],
    "downMinutes": ["…"], "bottleneckDownMinutes": ["…"], "contribution": ["…"], "downtimeCost": ["…"],
    "targetPace": [3.4, 6.8, "…", 1530]
  },
  "stationSeries": { "toy-car-line-drill": { "units": [4, 8, "…"], "scrap": [0, 0, "…"], "oee": [0.8, 0.8, "…"], "utilisation": [1, 0.99, "…"], "downMinutes": [0, 0, "…"], "starvedShare": [0, 0, "…"], "blockedShare": [0, 0.01, "…"] } },
  "lanes": { "toy-car-line-drill": { "busy": [1, 0.98, "…"], "starved": ["…"], "blocked": ["…"], "down": ["…"], "break": ["…"] } },
  "events": [
    { "kind": "down", "station": "toy-car-line-axle", "name": "Jammed insertion", "start": 812.4, "end": 841.9 },
    { "kind": "break", "name": "Break", "start": 14400, "end": 16200 },
    { "kind": "scrap", "station": "toy-car-line-check", "t": 903.2, "unit": 61 },
    { "kind": "target", "t": 26619.5, "name": "Target of 1530 reached" }
  ],
  "final": { "…": "kpis(log, params): the shift's KPIs, as twinsim/kpis.py gives them" }
}
```

| Field | Meaning |
|---|---|
| `series` | at the end of each step (`t`: start + step, start + 2·step, …, end): the KPIs **so far**, over the planned time so far. `good` and `scrap` count the units out and scrapped in the shift; `oee`, `availability`, `performance`, `quality` as in kpis.py at the bottleneck (null before anything is planned or made); `downMinutes` every station's, `bottleneckDownMinutes` the bottleneck's; `contribution` and `downtimeCost` in the line's currency; `targetPace` where the output should be by then to reach the target (the target × planned time so far ÷ planned time) |
| `stationSeries.<station>` | (added 2026-12-17, D50, for the full-screen HUD) per step, the station's own KPIs **so far**, with kpis.py's per-station definitions: `units` handed on or scrapped by it, its `scrap`, `oee` (its good units × its ideal cycle ÷ planned time so far), `utilisation` (busy ÷ planned × machines), `downMinutes`, `starvedShare` and `blockedShare` (of the planned time so far); null before anything is planned. The last step equals `final.stations.<station>` |
| `lanes.<station>` | per step, the share of it the station was working (`busy`), `starved`, `blocked`, `down`, or in a `break`; inside the working windows, as kpis.py measures them, so a break is only a break. Rounded to 3 decimals |
| `events` | the breaks, every breakdown (station, cause, start, end), every scrapped unit, and the moment the target was reached; in time order |
| `final` | the whole shift's `kpis()`: the overlay's last minute equals it |
