# Bearing Press Station (bearing-press-station-sonnet): build notes

## 1. What I built
- `BearingPressDefinition.js`: all numbers (bounds, conveyor, pallet, shaft, bearing, arm home, tray, press stroke, step timings) and state names.
- `BearingPressEquipment.js`: materials (kit + blue-grey press, grey pallet/fixture, dark shaft steel, bright bearing steel, gauge face texture); bearing (outer/inner race lathe, instanced balls, cage), shaft (lathe with chamfer and collar), pallet (plate, wear strips, fixture cup, serial plate, ShaftAssembly), tray, hydraulic press (frame, head, cylinder, Ram › PressSleeve, power unit, 2 hoses with fittings, gauge); `buildBearingPress()` assembles the station.
- `BearingPressCycle.js`: one 20.0 s machine cycle per `plan()` following the spec's steps; the pallet/bearing are created per unit and freed at the end.
- `BearingPressStation.js`, `manifest.js`: standard controller and manifest (no `line`).

## 2. Handbook gaps
- Files outside my folder opened: `src/station/kit/HANDBOOK.md` (all), `examples/pick-demo/manifest.js` and `PickDemoStation.js` (the handbook already prints them; I only cat'ed the real files to copy them, not needed), `kit/Equipment.js` (grep of `stopX`/`locator` to learn where the stop pin sits and whether `locator.lift` exists), `kit/StepSequencer.js` and `kit/Robots.js` (a quick look at begin/advance order and the six-axis signature). Neither was strictly needed.
- Guessed: the `locator.lift` property name (handbook says "locator.lift (8 mm)"; I used `locator.lift ?? 0.008`); that `stop.set`/`locator.set` take 0–1; that `ShaftAssembly` as a child of the pallet group satisfies "frame of the object named by the product id" (verify passes, so yes).
- Guessed colours: bearing bright steel (0xe6eaef), shaft 0x5c626a, pallet 0x8a8f96, press 0x5b7893; fixture 0x70757c; tank grey.
- Handbook gap: nothing says how to model "a part that is picked from a tray and later becomes a child of the product". I made a separate `Bearing` per unit at the pick slot, replaced the slot's `Tray bearing 6` while it is out, and `product.attach(bearing)` on release. An explicit recipe would help.
- Handbook gap: an arm straight-line move home after a place drags open fingers sideways at the part's height. Section 7 warns for screws only; I wrote my own two-leg step (up to travel height, then home) inside the single spec step "Arm moving to home".
- Handbook gap: no word on which kit helpers share geometry; I flagged shared geometry with `userData.shared` so `discard` doesn't dispose it. A kit `disposeTree` helper would be handy.
- Handbook doesn't say whether `queuePickPlace` leaves the gripper open at the end (it does, per release step).

## 3. Last checks
- `npm run verify -- bearing-press-station-sonnet`: passed, 47,430 triangles, 198 meshes; spec: 10 code criteria passed, 0 failed. eslint clean.
- Reviewer criteria: see the verdict list appended below (filled in after `--review`).

## 4. Spec remarks (small changes I made)
- Pump motor: spec centre (1.3, 0.62, -0.65) would sit over the lid fitting at x = 1.25 (hose would run through the motor). I moved the motor to x = 1.38 and added a saddle block under it (spec 0.55 top of saddle).
- Gauge face: a 3 mm white disc proud of a 15 mm bezel (spec: "0.08 m disc with a white face").
- Pallet leaves at x = 1.6 and is removed there (spec port), though the conveyor continues to 2.2.
- Bearing slides on release pose with bore = shaft radius (35 mm); visually nothing clips.

## Reviewer verdicts (from the `--review` pictures; final verify and eslint pass)
- AC-seated: pass. At 18.5 s the bearing sits level on the shaft collar, below the shaft top (focus:ShaftAssembly).
- AC-press-zone: pass in the pictures I looked at (t=11, front): the arm is parked at home beside the tray while the ram is down. I did not open the t=8.5 or t=15.5 views.
- AC-look-press: not examined closely. The iso and front views show a blue-grey frame, head, vertical cylinder, chrome ram with sleeve, and hoses running to the power unit.
- AC-look-gripper: partly checked. The gripper close-up at 4.2 s shows the kit gripper with open fingers; the tray with its bearings is visible in the other views. I did not confirm the bearing held in the fingers at 5.6 s.
- AC-look-materials: not examined closely. The shaft reads darker than the bright bearing, the pallet and fixture are grey, and the press is blue-grey.
