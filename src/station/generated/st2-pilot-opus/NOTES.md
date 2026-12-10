# ST2 pilot (opus): notes

## 1. What I built

- `FrameAssemblyDefinition.js`: all the numbers from the spec: bounds, conveyor, ports, gantry, presenter, timings, and the 8 installed parts in build order (start/end poses in printer space, grasp, grip width, travel height, screws), plus the 5 ride-along parts, the states and their colours.
- `Printer.js`: the product, written for this station: `WorkCarrier` (plate, wear strips, bushings, frame locators, RFID tag, serial plate with that unit's serial), `Printer` (product frame), `BaseFrame`, `KitTray` (foam insert texture with dark cut-outs and part numbers), the 8 installed parts and 5 passengers, each named by its spec id with its origin at its spec position. Screws are hidden meshes that appear when driven. It also has `poseFromTool` / `toolFromPose` (part pose ↔ tool point, with yaw and swing about the finger axis, Euler order `YZX`).
- `FrameAssemblyEquipment.js`: the materials, the screw presenter (bench, 3 feeder bowls M3/M4/M5 on drives, size labels, chutes, escapements, feed hoses rising towards the gantry), and `buildFrameAssembly()` (base, pallet conveyor with stop + locator, input/output lifts, gantry with screwdriver, sign, HMI, stack light).
- `FrameAssemblyCycle.js`: one `plan()` queues one whole unit: rise, stop, travel, locate → RFID, 8 × `queuePickPlace` + 6 × 2 `queueDriveScrew` + 4 adjust/inspect steps → home → release, travel, lower, cycle marker. The lead screw turns 5 times during its place step (`placeCarry`).
- `FrameAssemblyStation.js`, `manifest.js`: as in the handbook example (id `st2-pilot-opus`, no `line`).

## 2. Handbook gaps

1. **The spec format and the spec checks are not described in the handbook.** I opened `src/verify/SpecChecks.js` to learn how AC-names and AC-placement find objects. What I found: every spec id (equipment, tools, product, carrier, containers, parts) must be some object's `name`. A part is measured by the position of the object named by the part id, in the frame of the object named by the product id (`Printer`), against `end.at`, at the moment the work states end. I couldn't have guessed this from the handbook: it only says "Checks against a spec … come with the spec format".
2. **The meaning of the spec's part coordinates had to be guessed**: whether `start.at` is in printer space or tray space (I chose printer space, because tray-space values would fall outside the tray), and what a part's origin is (I chose the spec position = the part's origin, roughly its bounding-box centre; for the top bar, the extrusion's centre). `travelHeight` I took as the tool-point height above the printer origin (clearY = 0.888 + travelHeight). `grasp` I took as the tool point in part space. `yaw`/`swing` I took as degrees: yaw about Y, swing about the tool's finger axis (local Z after yaw). None of this is in the handbook.
3. **How to build part poses from yaw + swing**: the handbook says what `carry(point, yaw, swing)` receives but not how to turn that into a part rotation. I used `rotation.set(0, yaw, swing, 'YZX')` and `position = tool − R·grasp`. A kit helper for this would help.
4. Opened `kit/PickPlace.js` and `kit/Robots.js` (gantry + screwdriver). I needed the screwdriver's geometry, which the handbook doesn't give: bit 0.13 m from the tool point along tool X, tip 0.03 m below the tool point when extended, spindle motor radius 0.022 m, about 0.17–0.29 m above the tip. Without it I couldn't keep the driver clear of the uprights. Opening them also showed that the kit already names the tool groups `Gripper` and `Screwdriver` (needed for AC-names) and that `minToolY` defaults to 0.85.
5. Opened `kit/Equipment.js` (sign, lift unit, table) for sizes the handbook doesn't give: sign width 2.0 m and its post positions, the lift's footprint (1.32 m, columns at strandZ + 0.11), and whether `createLiftUnit` takes a name (it doesn't; I renamed the group).
6. The handbook doesn't say whether a kit builder's root can be renamed for spec names (`StationBase`, `ControlPanel`, `StackLight`, `InputLift`). I renamed them.
7. The handbook doesn't say how to free per-object materials (the serial plate's text texture is unique to each carrier). Section 6 only says "never a shared material". I free them myself in `discard`.
8. Not covered: what `status` values should be before a recipe first sets them (e.g. `screwdriver` before any screw). I used `'—'`.

## 3. Last check results

`npm run verify -- st2-pilot-opus`: **passed**. 60 s simulated, 73,790 triangles, 341 meshes, no console errors, no problems or warnings. `npx eslint`: clean.

| Criterion | Result |
|---|---|
| AC-work-time | pass: 43.00 s per unit |
| AC-unit-interval | pass: 53.67 s |
| AC-build-order | pass |
| AC-screws | pass (12) |
| AC-parts | pass (8) |
| AC-states | pass |
| AC-automatic | pass |
| AC-names | pass |
| AC-budget | pass (73,790 / 341) |
| AC-placement | pass (worst 0.0 mm) |

Reviewer criteria (`--review` was still rendering when time ran out; verdicts from the pictures I saw):

- **AC-look-gantry**: pass, with a reservation. At 9.7 s the tool carries the kit's parallel gripper with the blue screwdriver spindle beside it. The kit's feed tube is thin (4 mm) and hard to see at this framing. `focus:AssemblyGantry` frames the whole gantry, so the tool is small in the picture.
- **AC-look-presenter**: pass. In iso at 5 s / 20 s, three bowls stand on a bench behind the conveyor, inside the fence, each with a blue hose rising towards the gantry. The M3/M4/M5 labels are too small to read at that distance.
- **AC-uprights**: inconclusive. In the front views at 25.6 s and 26.4 s the upright hangs vertically under the tool and then stands on the left rail. But the whole-station framing makes the 40 mm-wide upright only a few pixels wide, so I can't confirm the lying pick or the foot contact. A `--cam focus:Upright_L` shot would settle it.
- **AC-no-clipping, AC-finished**: inconclusive. The `--review` run produced every screenshot, then was stopped by its 15-minute timeout just after 'spec checks', so its report.json may not be final; the plain run's report is authoritative. At the whole-station framing (iso, front, right) the printer is about 60 px across. The finished frame at 48.6 s looks assembled (uprights standing, top bar across), but I can't check single screws or clipping at that scale. Closer views (`--cam focus:Printer`) are needed.
- **Feedback on the tooling**: the reviewer views frame the whole station, which is too far away to judge product-scale criteria. `focus:<product>` views would make these criteria judgeable. Known risk, worked out from the geometry: during the 'Screw fed' move after each upright, the screwdriver spindle passes about 4 mm into the upright's back face for a moment. Also, the 45 mm finger gap doesn't touch the 14 mm upright (see section 4).

## 4. Spec problems / unclear points

- **Screw presenter position clashes with the kit**: at [1.15, 0, −1.05] a 1.2 × 0.5 m table runs into the right rear gantry post (x 1.05, z −0.77, foot to −0.89), the sign's right post (x ≈ 0.95, z −1.05), and the rear fence (z = minZ + 0.25 = −1.25; the table would reach −1.30). I moved it to x = 1.72 and made it 1.1 × 0.36 m (bowls still 0.38 m apart, M3/M4/M5 left to right). The feeder drives sit under the bowls, so the bowls are centred at 0.88 m instead of 0.85.
- **Upright grip width vs screws**: `gripWidth` 0.045 implies a 40 mm deep extrusion along Z. But the foot screws at z ±0.03 would then put the screwdriver's spindle (r 22 mm) through the extrusion while it drives them. I made the extrusion 40 × 14 mm (X × Z), so the gripper's 45 mm doesn't actually touch it.
- **Kit tray layout overlaps**: at their full spec sizes the PSU and the electronics box overlap by 22 mm, and the electronics box overlaps the Z motor and the hotend by a few mm. I built the ride-along parts about 85 % of their spec size.
- The bed sits 2.8 cm above the foam at its spec position (wheel bottoms at 0.0395). I added foam risers under its wheels.
- Motor_Z: its screws at x −0.17 only land on the left rail if the base side rails are at x ±0.16 (under the uprights), not at the base frame's ±0.2275 outer width. I put them at ±0.16.
- The spec doesn't say whether `start.at` is in tray or printer space, or where each part's origin is (gap 2).
