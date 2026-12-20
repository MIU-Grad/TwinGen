# PZ1 Topping (pizza-topping-opus): build notes

## 1. What was built

- `PizzaToppingDefinition.js`: all numbers (bounds, belt, product, every machine's positions/sizes, timings, pass limit), state names and state colours.
- `PizzaProduct.js`: the product. `Pizza` group (origin at the bottom centre of the base, on the belt) with `PizzaBase` (dough lathe + golden rim lathe), `Sauce` (a red disc that grows with the nozzle radius + a glossy spiral tube, `TubeGeometry` revealed by draw range as it is laid), `Cheese` (26 strips across X, one non-indexed geometry revealed by draw range from the +X edge, plus 250 instanced shreds revealed with the strips).
- `PizzaToppingEquipment.js`: materials (dough, crust, sauce, cheese, white brick-bond belt texture…), `MainBelt` (written fresh: top/return runs, rollers, side plates, legs, feet, braces, drive motor), `SauceTank` (lathe body, domed lid, hatch, legs, sight glass, pump + outlet), `SauceHead` (posts, rails, bridge with sliders/X servo, carriage with Z servo, `SauceNozzle` drop tube + cone + sauce stream, hose junction + riser + a flexible hose rebuilt each frame to follow the carriage), `CheeseDispenser` (frame, hopper with tapered section and cheese pile, `SpreadDrum` with 8 ribs on a shaft + motor, instanced falling curtain, catch tray on brackets), `CoverageCamera` (posts, arms, hood, body, lens, glowing ring light, result lamp strip, data cable to a junction box), `RejectPusher` (stand, cylinder, rod that stretches, `PusherPaddle`, air lines to a valve block), `RejectBin` (bin, feet, REJECT band, handle, chute with struts), the sauce feed hose, kit sign/panel/stack light/monitor. `update()` redraws the monitor with the last camera result.
- `PizzaToppingCycle.js`: one pizza per `plan()`: base-in (trapezoid 1.76 m), spiral 3.5 s, head return 0.5 s, cheese pass (trapezoid 1.12 m), camera 0.5 s, then out (trapezoid 0.8 m, removed and counted) or reject (belt 0.5 s eased, paddle 0.5 s out / 0.3 s back, pizza tips off the edge and drops into the bin, renamed `Reject pizza N`, counted). Pizza 2, 52, 102… fail (84 %); others 94–99 %. Bin shows at most 3 rejects.
- `PizzaToppingStation.js`, `manifest.js`: as the handbook's example.

## 2. Handbook gaps

- Files opened outside my folder: only `src/station/kit/HANDBOOK.md` and the spec. No kit source opened. The handbook was enough to build a station that passed every check and code criterion on the first verify run.
- Guessed / not in the handbook:
  - `canvasTexture` — whether it sets `wrapS/wrapT = RepeatWrapping` and the colour space; I set both myself for the scrolling belt texture.
  - `disposeTree(object)` with no options object: the signature shows `{ materials = [] }` as the second argument but not whether it may be omitted (it worked).
  - `createStatusMonitor`: whether it applies `name` to its root (I passed `name: 'StatusMonitor'`; objectNames passed so it does). Whether `update(data)` may be called every frame (handbook says it redraws only on change; I call it from `parts.update`).
  - `parts.update(delta, cycle)`: whether `cycle` can be undefined before the cycle exists; I guard it.
  - `createLampMaterial(color)` takes a hex number or a string? I passed a number.
  - `hose()` / `lathe()` / `cylinder()` return values (assumed the mesh; true for those I used).
  - `InstancedMesh.count` reveal and `geometry.setDrawRange` on a `TubeGeometry` are plain three.js, not covered by the handbook; fine.
  - How `partPlacement` treats a part with `handledHere: false` (verify warns "PizzaBase is not handled here" but passes).
  - There is no kit belt conveyor (only the pallet conveyor), so the plain belt had to be written fresh (spec says so). A generic `createBeltConveyor` would be a good kit addition.
  - No kit helper for a moving/following hose: I rebuild a `TubeGeometry` when the carriage moves.
- Nothing in the handbook proved wrong.

## 3. Last check results

Last run: `npm run verify -- pizza-topping-opus --review` (GPU, Intel Iris), then a plain run with close views after the cheese fix. `npx eslint` reports nothing.

- Automatic checks: all pass (unnamed, budget, invalid, belowFloor, outside, unreachable/jump n/a, noProgress, console). 40,286 triangles, 230 meshes at the busiest moment.
- Code criteria: 10 / 10 pass: AC-unit-interval (10.0 s), AC-work-time (6.2 s), AC-order, AC-sauce (80), AC-cheese (100), AC-states, AC-automatic, AC-names, AC-budget (≤ 60k / 500), AC-placement. One warning: "PizzaBase is not handled here" (the spec lists it in AC-placement though it has `handledHere: false`; harmless).
- Reviewer criteria (my verdict from the pictures):
  - AC-look-sauce: **pass**. At 3.5 / 5 / 5.9 s the glossy spiral grows outward from the centre with the nozzle and its red stream; the finished disc leaves a clear pale rim of about 2 cm.
  - AC-look-cheese: **pass, with a caveat**. Falling shreds are seen over the pizza, and the layer appears strip by strip from the leading (+X) edge (7.3 s: shreds landing, 7.6 s: almost covered, 8 s: covered with shreds on top). From the `focus:CheeseDispenser` view the curtain is mostly hidden behind the hopper's tapered section and the camera hood; it reads better in `focus:Pizza`. The cheese colour is quite pale (pale yellow-white as the spec asks).
  - AC-look-camera: **pass**. The lamp strip turns green (PASS) / red (FAIL) after the check; the monitor shows big PASS/FAIL, coverage %, unit, done and rejects (t = 20 s shows "FAIL, Coverage 84 %, PZ-0002").
  - AC-look-reject: **pass**. 19.4 s: the paddle starts its stroke behind the pizza at x = 1.55; 19.55 s: the pizza tips over the front edge; 19.9 s (top view): it lies in the bin. In the spec's `focus:RejectBin` view at 19.8 s the pizza is on the bin floor, hidden behind the bin's front wall (0.45 m deep bin): use a top view to see it. While tipping, the pizza's edge dips briefly through the belt's front side plate (cosmetic).
  - AC-look-machines: **pass**. Stainless posts, rails, bridge with servo motors, drop tube and cone nozzle; tank with domed lid, hatch, sight glass and pump; the feed hose runs from the pump outlet to the junction on the head's left rear post, and the nozzle hose from the post-top fitting to the carriage, following it as it moves. No hose ends in mid-air.

## 4. Spec issues

- Belt drive motor at [2.05, 0.6, -0.2], radius 0.07, 0.2 m along Z overlaps the belt leg at x = 2.0, z = -0.285. Moved it 5 cm to x = 2.10.
- The reject step must move the pizza 0.43 m in 0.5 s, which a 0.8 m/s trapezoid with 0.3 s ramps can't do (needs ≥ 0.84 s). Used a smooth eased move (peak ≈ 1.6 m/s).
- The spec gives the pusher rod from the cylinder front (z = -0.40) to the paddle, which at full stroke is 0.61 m for a 0.35 m cylinder: drawn as specified (a telescoping rod would be more real).
- The camera's data cable runs "along the right post", but both posts are at the same x (they differ in z): took the rear (−Z) post.
- The head hose ends "at the top of the drop tube", which is inside the carriage block (tube top y 1.41 = carriage bottom). It ends at a fitting on the carriage's −X face instead.
- The sauce ribbon's centre line ends at 0.125 m so the ribbon stays inside the 0.13 m sauce disc; the nozzle itself reaches 0.13 m as specified.
- Shreds drawn 6 × 2 × 2 mm (spec: 4 mm) so they show.

## Fix round 1

- **AC-look-cheese, curtain not visible (major):** `PizzaToppingEquipment.js` (`createCheeseDispenser`): the falling shreds are now 450 larger pieces (12 × 6 × 10 mm, was 120 of 6 mm), all inside the 0.03 m thick slab, plus a faint translucent pale `Cheese sheet` box (0.03 × 0.395 × 0.4 m, 30 % opaque) behind them, shown only while a pizza passes. This departs from the spec's "120 shreds / 4 mm", as the reviewer asked. The pizza's own shreds are unchanged.
- **AC-look-reject, reject never seen in the bin (major):** the cycle already pushed the pizza (paddle 19.23–19.73 s, pizza tips off the edge and lands) but it lay on the bin floor hidden behind the front wall. `createRejectBin` now has a raised `Bin tray` at y = 0.40 (inside the 0.55 rim) and rejects land and stack on it, so they are visible from above/focus view (checked at 19.9 s). Timing is unchanged (spec: 0.5 s belt, 0.5 s out, 0.3 s back); the 19.4 s and 19.8 s shots are the start of the stroke and the paddle already returning.
- **AC-look-machines, servo colour (minor):** new `servoGrey` (dark grey) material on the X and Z servo motors.
- **Sauce colour (minor):** `sauce` 0xa8231a, `sauceGloss` 0xb8281e (deeper tomato red).
- **SpreadDrum colour (minor):** new `drumGrey` (mid-grey) on the drum body and ribs.
- **Cheese at 7.3 s (minor):** `PizzaToppingCycle.js`: the strip reveal now leads by 1.2 cm (`curtainX - x - 0.012`), so the first strip shows as soon as the leading edge crosses the curtain.

Last checks: `npx eslint` clean; `npm run verify -- pizza-topping-opus` passed, 10/10 code criteria, 44,270 triangles, 232 meshes, same single warning (PizzaBase not handled here).

## Fix round 2

- **AC-look-cheese, layer appears all at once (major):** no code change to the reveal. The layer is already revealed strip by strip from the leading (+X) edge, only for the part of the pizza that has passed x = 0.65 (`PizzaToppingCycle.js`, `setCheeseFrom`). A 0.26 m pizza at the belt's 0.8 m/s passes the 0.03 m curtain in about 0.33 s (≈ 7.3–7.65 s), so a screenshot at 7.6 s sees it almost complete. The reviewer's "complete only at 7.8 s" assumes a slower belt than the spec's 1.12 m in 1.7 s. The counter climbs with the layer. Slowing the belt there would break the step duration (AC-work-time).
- **Shreds too chunky and scattered (minor):** `PizzaToppingEquipment.js` (`createCheeseDispenser`): curtain shreds are now thin strands (4 × 1.5 × 14 mm, were 12 × 6 × 10 mm). Shreds that would fall outside the pizza's outline (computed from the pizza's offset to the curtain) are scaled to zero, so none land on the bare belt.
- **AC-look-reject, paddle at 19.4 s (minor, unsure):** no change. The cycle already starts the paddle at 19.23 s, 0.5 s stroke, return afterwards (spec timing). At 19.4 s it has only just left rest. The pizza is shown in the bin at 19.8 s.
- **SpreadDrum looks white (minor):** `drumGrey` darkened to 0x4a4e53, metalness 0.25, roughness 0.6, so it no longer reflects as white.
- **Sauce looks coral (minor):** colour is already 0xa8231a (round 1), with slight gloss (roughness 0.4). No further change.

Last checks: `npx eslint` clean; `npm run verify -- pizza-topping-opus` passed, 10/10 code criteria, 44,270 triangles, 232 meshes, one harmless warning (PizzaBase not handled here).
