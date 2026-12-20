# Bluetooth speaker assembly line: the SimPy model's notes

Written by the simulation crew (docs/STATION_BUILDER_AGENT.md section 27). model.py is the
model the Sim validator saw last; validation.json is what it found.

## Round 0: the Sim modeller (accepted)

- The specs describe three stations one after another joined by two belts, so I used the plain flow-line wiring from the reference model.
- ST3's rejects (`scrapRate` 0.03) are handled by the `Station` block's own scrap logic, so no custom rework or sorting process is written.
- ST3's output belt is the `Sink`, as the spec says the last station sends good trays straight out.
