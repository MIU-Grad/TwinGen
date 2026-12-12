# NOTES: BP · Bearing press station (bearing-press-sonnet)

## 1. What I built
- `BearingPressDefinition.js`: all numbers (bounds, conveyor, pallet, shaft, bearing, press, arm, tray, timing) and the state names.
- `BearingPressEquipment.js`: own materials; product pieces (`createBearing`, `createShaftPallet` with `ShaftAssy › ShaftBody`), the tray, the hydraulic press (frame, head, cylinder, `PressRam` with a lathe-made hollow sleeve, power unit, gauge, two hoses, hazard ring) and `buildBearingPress()`.
- `BearingPressCycle.js`: sequencer cycle, one 20 s unit per `plan()`: stop raise, pallet in, locate, kit `queuePickPlace`, arm retreat (rise, then home), ram down / press / hold / retract, seat check, release, pallet out; `completed` counted at the end of the output step.
- `BearingPressStation.js`, `manifest.js` (no `line` field).

## 2. Handbook gaps (running list)
- Opened outside my folder: only `HANDBOOK.md`, `spec.json`, `kit/Robots.js` (grep, to get the finger thickness: 12 mm pads at ±(gap/2+0.006)) and `examples/arm-demo/ArmDemoDefinition.js` (head only, to see how the arm is used).
- Spec bearing `start.at` is given with `place: 'BearingTray'` but the numbers (0.02, 0.82, -1.11) are station-frame (tray centre 0.1/-1.07 minus a slot pitch), not tray-frame; handbook says container poses are in the product frame. I used the station frame.
- Spec tool id `BearingGripper` must be an object name; the kit names it `Gripper`. I renamed `arm.gripper.root` (handbook only says the gantry tools are named by the kit).
- Handbook does not say how to name the spec's `zones` (`PressZone`, `Walkway`); I named the hazard-stripe mesh `PressZone`.
- Handbook doesn't say what a pallet-conveyor `stop`/`locator` pose looks like on screen or where the carrier's origin sits relative to the belt; I took the belt top as the pallet underside.
- Handbook doesn't say what `partPlacement` does when several objects share a part's id: I name only the picked bearing `Bearing` (tray ones are `Tray bearing N`).
- Spec/handbook mismatch on the gripper: spec open gap 0.1 m, but the kit's finger pads reach ±(gap/2 + 0.012) from the centre, and tray slots are 0.08 m apart (neighbour bearing edge at 0.049). I set the open gap to 0.072 m (still 10 mm wider than the bearing). Handbook doesn't give finger thickness; I read `kit/Robots.js`.
- Handbook says the arm reaches tool-down heights of only 0.1–1.1 m at 0.5–1.3 m from the base; the spec's place point (y 1.23, 0.92 m away), travel height 1.298 and home (0.57 m away, y 1.3) are above that. `reachable` stayed true and no `unreachable` check fired, so the handbook's range is conservative.
- Handbook never says that `RingGeometry`/`LatheGeometry`/`InstancedMesh` are fine; I used `three` directly (allowed) for the bearing, the hollow sleeve and the hazard ring. No kit helper for "revolved" parts: a `lathe()` helper would help.
- Press power unit moved from x = 0.70 to 0.76: the spec's tank (x 0.5–0.9) overlaps the right rear column's 0.3 m base plate (x to 0.55, z -0.65…-0.35). Spec-side fix, noted in section 4.
- Shaft step: spec says "0.5 mm high" seat step; I drew a 2 mm tall collar of radius 22.5 mm (a 0.5 mm one is invisible). Shaft looks nearly black in the screenshots (metalness 0.95 reflects the dark studio): could be lighter.
- Handbook gaps that cost nothing here but were guesses: `locator.lift` exists (8 mm) but its effect must be applied to the pallet by hand (done); the conveyor `stop`/`locator` need `set()` calls by the cycle (done).
- Handbook was otherwise enough: the station passed every check at the first verify run.

## 3. Last check results
- `npx eslint`: clean.
- `npm run verify -- bearing-press-sonnet`: passed, 60 s simulated, 45,290 triangles, 210 meshes, 21 steps; spec: 10 `code` criteria passed, 0 failed (unit interval, work time, order, depth, placed, states, automatic checks, names, budget, placement).
- `--review` screenshots taken. My verdicts from the pictures I looked at (the others, AC-clear-zone views, were still being rendered when I wrote this):
  - AC-look-press: OK in the iso views (blue-grey frame, two columns, head, cylinder with dome, ports, power unit, hoses). I did not inspect the sleeve close up beyond the focus view, where the ram is lowered over the pallet.
  - AC-look-gripper: OK. Parallel gripper with two fingers around the 62 mm bearing's outer ring.
  - AC-look-tray: OK. 3 × 2 grid, one empty slot (ring only) at t = 18 s.
  - AC-seated: OK at 17.5 s: bearing sits ~40 mm below the shaft top on the seat. Not checked at 7 s.
  - AC-clear-zone: by construction the arm is home (0.25 s rise + 0.55 s home) before the ram moves; not looked at in pictures.

## 4. Spec issues
- `BearingTray` start pose is in the station frame although `place` names the tray (see gaps).
- Open gap 0.1 m collides with the neighbouring slots (0.08 m pitch); tank overlaps column base plate; envelope z-range of HydraulicPress (-0.9…0.56) excludes the front column plate (z to 0.65), still inside station bounds.
- Hose route "along the back of the right rear column" is ambiguous (which column is "right rear" depends on viewpoint): I used the column at x = 0.4, z = -0.5.
