# ST1 · Drill axle holes: notes

## 1. What I built
- `DrillAxleHolesDefinition.js`: all numbers (ports, belt, drill, clamp, timings) and state names/colours.
- `DrillAxleHolesEquipment.js`: `buildDrillStation()`: kit base, line belt (x -1.75..1.75, z=0, 0.9 m, width 0.1), sign, panel, stack light, DrillUnit (cabinet, plate, rails, Carriage > SpindleHead > housing/motor/chuck/DrillBit), ClampStand, ClampHead > ClampPad.
- `DrillAxleHolesCycle.js`: ports-based cycle (take, in, stop, clamp, drill 1, back, slide, drill 2, back, release, out, hand on). Timings sum to 12.0 s; clamp+drill 5.2 s. Holes appear with the product's `setHoles`, stage `drilled` set at release.
- `DrillAxleHolesStation.js`, `manifest.js` (id/name as asked, no `line`).

## 2. Handbook and product gaps
- Files opened outside my folder: `kit/HANDBOOK.md`, product `PRODUCT.md`, the line-demo example (`examples/line-demo/press/*Station/Cycle/Equipment/manifest.js`, `examples/pick-demo/manifest.js`) to copy patterns, `kit/LineConveyor.js` (to learn the rail size: the kit's rails are 0.07 high/0.03 wide, only 12 mm above the belt top, not "0.03 high" as the spec says), `kit/StationController.js`. Handbook section 14 shows the Cycle only; the Equipment/Station/manifest for a *line* station had to be read from the example files. Also read `line/` is not needed.
- Guessed: the station class name (`DrillAxleHolesStation`; handbook gives no naming rule), group origins (I put DrillUnit, ClampStand, ClampHead groups at the station origin with children in station coordinates, although the spec lists a `position`), sign `height` 3.1 (default; panel top ≈ 3.33 as spec size says), stack-light/panel orientation, colours of unspecified small parts (carriage grey, bolts brushed).
- The handbook doesn't say how `setHoles`/`setStage` should be combined; I call `setHoles` after each drill and `setStage('drilled')` at release.
- Verify warning: `partPlacement` says "CarBody is not handled here" (a spec part with `handledHere: false`); harmless but the handbook doesn't mention that warning.
- Product look: the car renders pale cream (not #d9b27c) and the hole discs look small/half-hidden by grain stripes on the side face in `focus:ToyCar`; that is the product's code, not mine. The cabin on top of the body also makes it taller than the spec's 0.045 m box. I did not change it.
- `createStationSign(height)` semantics (top vs centre of panel) is unclear in the handbook.

## 3. Last checks
- `npm run verify -- toy-car-line-sonnet-st1 --review`: passed; 9 code criteria pass (unit interval, work time, order, holes, states, automatic, names, budget 14,752 tris / 114 meshes, placement), 3 reviewer.
- eslint: clean.
- Reviewer: AC-holes-look: both holes at the same height, 0.06 apart, dark and round (small, as spec'd 4.2 mm; product's discs): OK with the caveat above. AC-clamp-look: pad is on the roof at 5 s/7.2 s, open at 9.5 s: OK. AC-drill-look: blue cabinet, slide, spindle head with motor, thin bit: OK (bit is thin; seen in focus views only as tiny).

## 4. Spec remarks
- Spec says belt side rails are 0.03 m high and end at z=0.07; the kit's rails run z 0.05..0.08. The chuck (z 0.04..0.08, y up to 0.93) therefore slightly overlaps the rail zone in z but sits above the rail top (0.912).
- ClampPad "tool" and `home` fields suggest positions for groups that I kept at the origin.
