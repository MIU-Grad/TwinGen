# ST1 · Driver & battery placing — build notes

## 1. What I built

- `DriverBatteryDefinition.js`: all numbers from the spec (bounds, belt, ports, stop, camera,
  tables, part trays and pockets, SCARA, part poses, timings) and the state names/colours.
- `DriverBatteryEquipment.js`: materials, the custom equipment and `buildDriverBattery()`:
  - `StationBelt` (kit `createLineConveyor`, −2.25…2.25 at 0.9 m, 0.22 wide),
  - `TrayStop` (cylinder body on a post, end caps, air lines, chrome `Stop rod` that grows along +Z
    to z = 0.02 over the belt; `set(0–1)`),
  - `TrayCamera` (foot plate, post, arm, bracket, tilted `Camera head` with lens and ring light, cable),
  - `DriverTray` / `BatteryTray` (grey tray, foam insert as one extruded mesh with 20 round /
    rectangular pockets, 20 copies each `Tray driver N` / `Tray battery N` made with the product's
    `createDriver` / `createBattery`),
  - `DriverTable`, `BatteryTable` (kit tables), `PlacingRobot` (kit SCARA; its finger gripper is
    removed and replaced by a `VacuumGripper`: bellows cup whose face is the tool point, chrome
    stem, helical spring, valve block, adapter, blue air tube to a flange fitting, green grip LED),
  - `StationBase`, `StationSign`, `ControlPanel`, `StackLight`.
- `DriverBatteryCycle.js`: the process around the ports. One unit = intake 4.0 s (stop out, ride
  0.6 m, locate), work 14.35 s (tag, housing check, driver pick-place with insert, check, rise+home,
  battery pick-place with insert, check, rise+home), output 3.65 s (stop in, ride 0.6 m). Parts are
  created at the tray pose in `onPick`, carried by the tool point minus grasp, and fitted with the
  product's `fitPart` in `onPlace`; `setStage(product, 'loaded')` after the battery check. Trays
  refill (all copies visible) when slot 0 is picked again. `status.rejects` exists (always 0).
- `DriverBatteryStation.js`, `manifest.js`: as the handbook says (no `line` field).

## 2. Handbook and product gaps

- Files opened outside my folder: `kit/PickPlace.js` (to confirm the insert vector semantics: the
  entry point is `to + insert`, so the spec's `[0, 0.02, 0]` means "lowered to 2 cm above, then
  drops" — the handbook says "lowered beside its seat", which reads like a sideways offset);
  `kit/Robots.js` (how to replace the kit's finger gripper with a vacuum gripper: the handbook has
  no word on custom tools. I remove `gripper.root` from `robot.tool` and assign a new object to
  `robot.gripper` with `setGap/setHolding/root`; `robot.setGrip` still calls the old, detached
  gripper through its closure — harmless but hacky. A kit `replaceGripper(robot, build)` would help);
  `kit/Ports.js`, `kit/LineConveyor.js` (end-roller overhang vs the `outside` check, rail height vs
  the stop rod at y = 0.92: rail top is belt + 0.012, rod bottom 0.914 — tight);
  `product/index.js` (createDriver/createBattery mesh count for the 40 tray copies; fitPart/setStage
  behaviour) and `product/NOTES.md`.
- **Product origin height:** spec says `originAtWork` y = 0.91; PRODUCT.md says the product origin
  is on the belt (0.9). I followed PRODUCT.md: product root at y = 0.9, and `clearY` = 0.9 +
  travelHeight.
- **Tray stop vs tray:** with the rod (6 mm radius) at x = 0.085 and the tray's front at 0.07, the
  tray stops 9 mm short of the rod. Built as specified (no visible gap from normal views).
- The handbook says to create a picked part "in onStart of the step that picks it", but
  `queuePickPlace` gives no onStart hook for its first step; I create it in `onPick` (same pose as
  the hidden tray copy, so it looks continuous).
- Grip gap: a vacuum cup has none; I pass `gap = openGap = 0`.
- Colour guesses: part trays grey (0x8b9096), foam near-black, stop cylinder dark grey.

## 3. Last check results

Last run (`npm run verify -- bluetooth-speaker-line-opus-st1 --review`): **passed** · 60 s simulated ·
32,194 triangles, 289 meshes · 29 different steps. Spec: **9 code criteria passed, 0 failed**
(unit interval 22 s, work time 14.35 s, build order, placed = 2, states seen, automatic checks,
object names, budget ≤ 60k / 600, part placement within 5 mm). `npx eslint` on the folder: clean.

Reviewer criteria, my verdicts from the screenshots:
- **AC-look-loaded:** partly judged. The housing with the tray is clear; the driver and battery are
  12–14 cm deep inside a 7.2 cm bore, so the spec's views (focus:BluetoothSpeaker, which looks from
  the side, and the whole-station top view) don't show them. `partPlacement` confirms they are at
  their spots (driver on the floor, battery on top). Pass on geometry, not seen in a picture.
- **AC-look-vacuum:** pass. Black bellows cup, chrome stem with a visible spring, grey valve block,
  blue air tube to a fitting on the flange, green LED lit while holding; at 7.5 s it holds the
  driver by its top face.
- **AC-look-trays:** pass for the grids (4 × 5 round pockets with drivers, 4 × 5 rectangular
  pockets with battery packs) and for the driver tray (first pocket empty at 12 s). At 12 s the
  battery tray is still full: the first battery is picked at ≈ 13.1 s (spec timing), so the spec's
  12 s moment is too early for that tray (spec remark, not a build fault).
- **AC-look-stop:** pass. Rod retracted at 2 s (tray riding in), extended in front of the tray at
  8 s, retracted at 20 s while the tray leaves.
- **AC-reach:** pass. Top view: the SCARA stays between the trays and the belt, well in front of
  the fence (z = −1.35); the travel heights (1.15/1.16 m) keep the carried part above the housing
  (top 1.08 m) and the camera (head at z = 0.2, below the arm links) is clear.

## 4. Spec remarks

- `originAtWork` 0.91 vs product's 0.9 (above).
- Step `home` is named "SCARA returning home" but its details also say "Rises straight up first";
  I split both returns 0.5 s rise + 1.0 s move, both steps labelled by the spec step's name.
- AC-look-trays asks for "one pocket empty after the first pick" at 12 s for both trays, but the
  first battery is picked at ≈ 13.1 s with the spec's own timing.
- AC-look-loaded's views can't show parts deep inside the housing; a steep close top view would.
- The camera checks run while the cup is still down in the housing (spec order: place → check →
  retreat). Kept as specified.

## Fix round 1

- **AC-reach (major), air tube / valve block through the housing wall:** `DriverBatteryEquipment.js`, `createVacuumGripper`. The valve block, LED and valve fitting moved from the stem (inside the housing at the deepest place) to x=0.075 beside the housing (outside its 0.042 m wall). A thin "Valve arm" crosses above the rim (tool y 0.158–0.166, rim at 0.145, flange bottom at 0.18). The adapter plate shrank to 0.04 m and the shaft was lengthened. The tube now runs from the block top to a flange fitting at x=0.055, outside the wall, and never crosses the wall or rim. Only the stem and spring go into the bore.
- **Driver dust cap (minor):** not changed in the station. The driver comes from the read-only product (`createDriver` in `product/index.js`). It already has a silver 'Dust cap' (r 0.011, top y 0.015), but the 'Driver cone' (top y 0.0153) covers it. Product fix needed: raise the Dust cap above the cone (y ≥ 0.0165) and make it about 0.025 m across.
- **Housing colour band / grille (minor):** the housing is in the read-only product (`createHousing`, materials `housing` and `grille`). Not changed here. Product needs a dark-blue wall from y=0 to 0.18 and a mesh-textured grille ring.
- **AC-look-loaded (unsure):** no code problem. The reviewer needs a top-down close-up between 16.85 s and 18.35 s.

## Fix round 2
- Driver without silver dust cap (major): `DriverBatteryEquipment.js` `fillTray` now adds a silver chrome cap (0.027 m across) on top of every 'Tray driver n'. The product's own Driver (`createDriver`) has a 0.022 m cap whose top (y 0.015) is level with the cone top, so it is barely visible; that is a product part and can't be changed here. Product needs: raise the 'Dust cap' in `createDriver` to about y 0.0155 so it stands proud of the cone.
- Valve block beside the stem (minor, AC-reach): moved onto the stem axis above the spring (0.04 × 0.03 × 0.04 grey), removed the side arm; only the 0.03 m cup and the stem go into the bore, the block (0.04 wide) stays narrower than the 0.075 m bore.
- Air tube (minor): a blue tube now runs from the valve block up along the quill to a fitting at the wrist.
- Grip LED (minor): stays on the valve block; when not holding it is now nearly black (was a dim green), so it is clearly off after release.
- Unsure criteria (loaded, trays, reach): no defects reported, nothing changed.
- Checks: `npm run verify` passes (9 spec criteria passed, 0 failed), eslint is clean.
