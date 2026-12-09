# DT_station_gen simulation (archived)

These are the SimPy parts of the DT_station_gen prototype, copied byte for byte, for the Simulation
crew (Sim modeller, Sim validator, Sim fixer, Analyst, Optimizer). All of those roles show as "coming
soon" on Meet the crew. Nothing in TwinGen imports these files, and they are not linted or tested here.

| File | What it was in the prototype |
|---|---|
| `compiler/simpy.js` | Emitted a SimPy model (`model.py`) from a line's factory.json |
| `server/simpyApi.js`, `server/simpyRun.js` | `/api/simpy`: ran the model with Python and returned KPIs |
| `app/pages/twin/KpiOverlay.js` | Showed the KPIs over the 3D line |
| `simpy/FORMAT.md`, `simpy/*/model.py` | The model format and the emitted models of the example lines |

To bring this back, the emitter must read `spec.json` (through `src/spec/buildIr.js`) instead of
factory.json. See design notes 21.4.
