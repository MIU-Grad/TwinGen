# ST1 · Capsule filling — notes

## 1. What I built
- `FillDefinition.js`: numbers (belt, ports, locator, hopper, timings, states).
- `FillEquipment.js`: materials, pocket carrier (`createCarrier`), hopper column, fill head (arm, motor, clear auger housing + `AugerScrew`, `FillNozzle`, coffee stream/grains), `CarrierLocator`, belt (`createLineConveyor`, `FillBelt`), base, sign, panel, stack light; `buildFill()`.
- `FillCycle.js`: ports-based cycle: hand on / hold, take / wait, then the 7 spec steps (carrier in, locate, level check, dose, settle, release, carrier out); hopper level, dose, counters.
- `FillStation.js`, `manifest.js` (no `line` field).

## 2. Handbook and product gaps
- Opened outside my folder: `line/line-spec.json` (belt height, stations), `kit/Line.js` (to see how the line positions a product: `root.position = (x, beltHeight, z)` every frame), `examples/line-demo/press/PuckPressStation.js` (Station-class pattern with a factory; the handbook's own listing omitted it).
- **Carrier vs. product frame (real conflict):** the product is the capsule only, origin on the carrier's top face (0.93 m here), but the line puts `product.root` at the belt height (0.9 m) and the port `at` y is 0.9. I add a `PocketCarrier` group as a child of the product root (top face at root y=0) and stand the root at 0.93 inside the station. Once handed to the line the root drops to 0.9, so the carrier sinks 3 cm into the belt top downstream, and ST2 gets a product that already has a carrier (it must not add another). The handbook never says who builds the carrier in a line or what the root's height means; the product should include the carrier, or the line should add the carrier height.
- The handbook says `productHandle.dispose()` frees the product; my carrier is a child so it is freed with it.
- Hopper cone etc. need `cylinderGeometry` `radius` = top, `radiusBottom` = bottom: inferred from the signature.
- `createLineConveyor` has no stop-slot for the locator finger (spec mentions a slot at x 0.07): the finger just passes through the rail; I didn't check rail z.
- Coffee: spec says the object is created when dosing starts; the product already owns a hidden `Coffee`, so I show and scale that (partPlacement reads it).
- Colours not given: carrier mid-dark grey, hopper coffee dark brown.
- Fault stops are never produced (`faults` stays 0): spec says shown in simulation only.

## 3. Last checks
See the bottom of this file (updated after the last run).

## 4. Spec remarks
- Sign size 3.33 m high vs the kit default 3.1 m (kit sign used as is).
- The scale marks on the hopper are bars without text (marks at 20/50/100 %).

## Last check results (`verify --review`, final run)
- Passed: all automatic checks (17,058 triangles, 120 meshes), 9 of 9 `code` criteria (unit interval, fill time, order, dose, states, automatic, names, budget, placement). ESLint clean.
- Reviewer criteria (judged from screenshots): AC-look-drop OK (stream and grains fall into the capsule, fill rises); AC-hopper OK in form, but 0.4 % per capsule is only 0.8 mm of the 0.2 m level, so the drop is barely visible after one capsule (as the spec says); AC-no-spill OK (stream hidden after dosing); AC-look-capsule OK (silver cup, brown label with white strips, in the carrier's ring); AC-look-machine OK (arm, motor, clear housing with screw, nozzle, locating finger and cylinder beside the belt).
