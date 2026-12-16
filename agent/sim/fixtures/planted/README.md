# Planted defects for the Sim validator

Each file is the toy-car reference model (`sim/models/toy-car-line-sonnet/model.py`) with one thing
wrong, the kind of mistake a model-writing agent makes. `agent/sim/validator.test.mjs` runs the
validator on each and expects the named check to catch it.

| File | Defect | Caught by |
|---|---|---|
| `typed-in-time.py` | a station's work written as `env.timeout(5.2)` | lint `numbers` (stops before running) |
| `uses-random.py` | `import random` for the scrap decision | lint `imports` (stops before running) |
| `skips-a-station.py` | ST2 left out: ST3 takes straight from ST1's belt | `route`, `stations`, `belts` |
| `ignores-belt-capacity.py` | its own belt that never fills up | `capacity` (run with the second belt cut to 1 car) |
| `too-fast.py` | every phase at half its time | `times`, `bound`, `conformance` |
| `never-finishes.py` | the last station puts cars on a belt nobody takes from | `finish` |
