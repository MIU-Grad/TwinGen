# ST2 · Foil lid sealing — notes

## 1. What I built
- `St2Definition.js`: numbers (layout, ports, timings, seal head travel) and state names.
- `St2Equipment.js`: materials, pocket carrier, lid magazine, stop finger, seal press column + `SealHeadUnit` (moving `SealHead`, stretching rod and heater cable), SCARA (`LidScara`) with `LidGripper` + `LidCup`, belt (`createLineConveyor`, `MainBelt`), base, sign, panel, stack light.
- `St2Cycle.js`: ports-based cycle: locate → place lid (`queuePickPlace`) → rise + home → seal (lower/press/raise) → release → hand on (`completed`). `rejects` is always 0.
- `FoilSealStation.js`, `manifest.js` (no `line` field).

## 2. Handbook and product gaps
- Opened outside my folder: `kit/HANDBOOK.md`, the spec, `product/PRODUCT.md`, `line/line-spec.json`, `product/index.js` (only to see how the lid is built; PRODUCT.md was enough for use), `product/NOTES.md`, `kit/Line.js` (grep: where the line puts a product, line 207), `kit/Ports.js`.
- **The carrier is nobody's.** PRODUCT.md says the stations build the pocket carrier, but the product root's origin is the capsule underside, and `Line.js` puts the product root at `beltHeight` (0.9) with no carrier lift. I add a `PocketCarrier` child at y −0.03 if the product has none (I don't know whether ST1 adds one) and put the product root at 0.93 while in my station. In a line the belt will drop the root to 0.9, so the carrier sinks 3 cm into the belt on the line belts. The handbook should say who builds the carrier and at which height a product root rides on a belt.
- Handbook 14.1 says a product has the spec's stage; nothing says that the stand-alone input must also carry a carrier. I made it part of my station.
- The lid: the product already contains a hidden `FoilLid`. I carry a loose `createFoilLid('FoilLid')` and, on placing, dispose it and show the product's lid (as PRODUCT.md suggests), then `setStage(product, 'sealed')` after pressing. Two objects named `FoilLid` exist while carrying; `partPlacement` is fine with it.
- Faults (FAULT state, 40 s stops, missed lid) are in the spec but not built: the handbook says the simulation drives breakdowns from outside (`DOWN`). `faults` stays 0.
- The spec's `CarrierStop` details are inconsistent (finger "lies across the belt edge" at z 0.01–0.16 and y 0.9–0.93, which is inside the carrier's path); I raise it at that place and lower it 4.5 cm (hidden when down).
- Vacuum cup: its air line ends at a small `Vacuum ejector` box on the gripper side rather than running to the arm (the kit gives no hook point on the SCARA links).
- Colours not in the spec: carrier grey, press blue steel, heater dark with an orange ring; magazine tube stainless.
- Sizes < 2 mm (lid rim 1 mm) are as the product draws them.

## 3. Last checks
- `npm run verify`: passed (60 s, ~22k triangles, 133 meshes); spec `code` criteria 10/10 pass. eslint clean.
- Reviewer criteria: AC-look-lid (lid sits centred on the capsule mouth, seen in `focus:CoffeeCapsule` at 1.9 s) OK; AC-look-seal (head comes down 2.0–2.3 s, presses 2.3–3.2 s, rises 3.2–3.5 s) OK; AC-look-robot (cup holds the lid between magazine and capsule; magazine shows its stack through a glass slot) — see the review screenshots, judged by me as OK.

## 4. Spec issues
- Press column (x 0.30–0.42) and the SCARA's swing: clear. The SCARA home y = 1.1 is within the kit's limit but only 2 cm below its maximum tool height (1.12).
- Spec says the unit is counted at the end of the release step; I count it in a zero-length step right at the start of the next `plan()`, which is the same moment unless the next belt is full.
