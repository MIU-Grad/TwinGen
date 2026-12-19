# Coffee capsule line: the SimPy model's notes

Written by the simulation crew (docs/STATION_BUILDER_AGENT.md section 27). model.py is the
model the Sim validator saw last; validation.json is what it found.

## Round 0: the Sim modeller (accepted)

- The specs describe three stations in a row joined by belts, so I used the plain flow-line wiring from the reference model.
- The box change (10 s every tenth capsule) is modelled by the Station block's breakdown from params (mtbf 40, mttr 10), not by custom batching code.
- Camera rejects at ST3 are handled by the Station block's `scrapRate` of 0.01.
