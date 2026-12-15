# ST2 · Insert axles — notes

## 1. What I built
- `AxleInsertDefinition.js`: all numbers (from spec.json), state names and colours.
- `AxleInsertEquipment.js`: station build: kit base, sign, HMI, stack light, kit line conveyor (`MainBelt`), `CarStop` (cylinder + pin, `stop.set(0..1)`), SCARA `AxleRobot` with `AxleGripper` and a custom `PushTool` (plunger, force-sensor ring, green lamp), `AxleTable`, `AxleTray` (floor, rim, chocks, spares `Tray axle 3/4`).
- `AxleInsertCycle.js`: cycle with ports; per car: in (pin out) → pick/place AxleA → press → pick/place AxleB → press → home (rise, then across) → out (pin retracts).
- `AxleInsertStation.js`, `manifest.js` (no `line` field).
- The robot's AxleA/AxleB are the product's `createAxleA/B()`; they are created in the tray slots (refilled at the next car's arrival), carried, then attached to the car. At the end of press B the car goes to `axled` via `setStage`, and its own fitted parts are hidden while the loose copies show (partPlacement needs the objects named AxleA/AxleB, visible). At handoff the loose copies are removed and the car's own parts shown again.

## 2. Handbook and product gaps
- Opened outside my folder: `kit/HANDBOOK.md` (it is too large for one read: it needed splitting), `kit/Robots.js` (gripper geometry: rail/body heights for the push tool), `kit/LineConveyor.js` (side-rail height vs the stop pin), `kit/Ports.js` (signature check only), `examples/line-demo/press/PuckPressEquipment.js` (kit line conveyor usage, handbook 14 only shows the cycle).
- PRODUCT.md vs spec: PRODUCT.md says loose axles are to be removed and `setStage(axled)` called, but the spec's `partPlacement` criterion measures objects named `AxleA`/`AxleB` (visible) in the car at the end of work. The car's own parts are `RearAxle`, `FrontAxle`, … so I kept the loose copies until handoff and hid the car's own parts meanwhile. Handbook/PRODUCT.md should say which one wins.
- Handbook doesn't say whether a part used by `partPlacement` must be visible; the check fails when hidden.
- Handbook doesn't say what `station.root` looks like for a stage-specific product when `ports.input.take()` is called while the previous car is still finished (I take only after handing on).
- Guessed: the station class name (`AxleInsertStation`); the tray's colour (blue, from spec), chock length (44 mm), sensor-ring placement above the gripper body (the spec says "on the gripper rail"; the rail is covered by the body).
- Stage 'axled' is shown only at the end of press B (the product has no per-axle stage).

## 3. Last check results
See the end of this file (updated after the final verify).

## 4. Spec issues
- "Plunger extends 5 mm below the finger tips" is impossible with the tool point at the axle centre: the tip would sink into the car body (top of the lower block is 10 mm above the finger tips). I made the plunger rest 15 mm above the tool point and extend 5 mm to touch the body top over the hole.
- The stop pin's tip (z = 0.02) is outside the car body (z ±0.012) and at x = 0.056, so it does not actually touch the body (front face x = 0.05) or a wheel (front edge x = 0.045); it stops nothing physically. Built as specified.
- The spec says the belt side rail has a notch for the pin; the kit conveyor has no notch, but its rail top (0.912) is below the pin axis (0.915), so the pin passes over it. 
- The spec calls the stack light's alarm "Jammed insertion", which the process never models.

## 3 (final). Check results
- `npm run verify -- toy-car-line-sonnet-st2 --review`: passed, no problems or warnings, 19,528 triangles / 144 meshes, no console errors. All 10 `code` criteria pass (unit interval 10.00 s, work time 7.60 s, build order, axles, force, states, automatic, names, budget, placement — placement passed only after I stopped hiding the loose axles). `eslint` reports nothing.
- Reviewer criteria (judged from the screenshots; I looked at the car close-up at 9.5 s and the gripper at 3.3 s, and not at every picture):
  - AC-look-car: pass (two axles, four wheels, steel disc in each wheel centre).
  - AC-look-robot: pass (gripper holds an axle by its wheel faces; push tool with sensor ring and lamp above).
  - AC-look-tray: pass (axles lie on wheel rims between chocks in a blue tray).
  - AC-no-clipping, AC-look-stop: not examined in detail; the pin geometry was reasoned out (see spec notes).
- Product observation: the car's lower body shows a layered/stepped block under the wood at the close-up; this comes from the product, not the station.
