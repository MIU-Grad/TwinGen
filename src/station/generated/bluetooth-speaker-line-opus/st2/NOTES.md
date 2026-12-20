# ST2 · Cap screwing — builder notes

## 1. What I built
- `CapScrewingDefinition.js`: the numbers. Ports, belt (0.9 m high, 0.22 m wide, 0.2 m/s, 0.3 s ramp), locator, gantry
  ranges and home, grip, cap pick pose, cap table and tray, feeder, sign, panel and stack light, timings, states and their colours.
- `CapScrewingEquipment.js`: the materials and `buildCapScrewing()`. It uses the kit's base, `createLineConveyor`
  (`TrayConveyor`, −2.25…2.25 along z = 0), gantry (`CapGantry`, with `CapGripper` and `CapDriver`, the kit's screwdriver
  renamed), `CapTable`, sign, panel and stack light. Built here:
  - `TrayLocator`: a yellow stop pin with its air cylinder under the belt, and two rubber clamp pads on chrome rods from blue air cylinders outside the rails.
  - `CapTray`: a plate with 3 rings and `Tray cap 1…3`. The middle cap hides when picked and shows again once the gripper has risen.
  - `ScrewFeeder`: a table, the drive with a lamp, a lathe bowl with a spiral track and instanced screws, an escapement chute,
    a feed hose to a `Hose junction` at [1.035, 1.9, −0.87] on the right rear post, and a bundle up the post into the rear rail beam's end.
  - `FlushSensor`: a small laser sensor on a post behind the belt. Its lamp is on during both check steps.
- `CapScrewingCycle.js`: built on the ports. `plan()` hands the finished speaker on (or HOLDING), takes the next one (or WAITING),
  and queues the whole unit. The steps follow the spec: stop pin, tray in (trapezoid 0.6 m = 3.3 s), clamp, tray check, a zero-length "End cap ready"
  marker, `queuePickPlace` (3.2 s), rise (0.5 s), then 4 × (feed 2.3 s with the bowl vibrating + `queueDriveScrew` 1.2 s; `showScrews(product, n)`
  after each), flush check (2 s, then `setStage(product, 'capped')`), home (0.4 s up + 0.8 s across, both called "Gantry returning home"),
  release, and tray out. `rejects` is always 0 (the spec has no reject path). `jams` stays 0 (no jam is played on its own).
- `CapScrewingStation.js`, `manifest.js` (id/name as required, no `line`).

## 2. Handbook and product gaps
- **Files I opened outside my folder, and why:**
  - `product/index.js`: I needed `createEndCap`'s behaviour with a custom name (below), and `fitPart` / `setStage`.
  - `product/NOTES.md`: the origin and wall-thickness choices.
  - `kit/Robots.js`: the gantry post size (0.12) and the rail beam's height and length, to end the feeder hose on the post's +X face and the bundle at the beam's end.
  - `kit/PickPlace.js`: how `queueDriveScrew` picks yaw and seat height.
  - `kit/Ports.js`, `kit/LineConveyor.js`: the rail height and width (0.07 / 0.03), for the clamp rods and brackets.
  - `kit/Equipment.js`: the stack light and table builders.
- **Product bug:** `createEndCap({ name: 'Tray cap 1' })` leaves all 4 screws **visible**. `showScrews` only finds a cap
  whose own name is `'EndCap'` (or a child named `EndCap`), so a cap with another name is skipped. Workaround: I make it as `EndCap`, then rename it.
  `PRODUCT.md` doesn't mention this.
- **Product origin height:** the spec says `originAtWork` y = 0.905 (on a pocket floor). `PRODUCT.md` says to put the root on the belt (0.9) and
  that the `end.at` values hold in that frame. I followed `PRODUCT.md`: the cap sits at station y 1.0875 and `partPlacement` measures 0.0 mm.
- **Housing wall:** the spec says 6 mm; the product has 4 mm (inner radius 0.036). This doesn't matter to ST2: the screws at r = 0.037 still go into the wall.
- **Tray look:** the spec says "grey plastic"; on screen the product's tray reads almost white. That is the product's material, not mine.
- **Handbook:** the handbook doesn't say where the screwdriver bit sits during a gripper pick. With yaw 0 the bit (+0.13 m along X) hangs over the
  next cap in the tray (pitch 0.11 m), about 8 mm above its button: no contact, but close. A note in section 5/7 ("the bit hangs over the
  neighbour when you pick from a row along X") would help.
- **Handbook:** `queueDriveScrew` leaves `status.screwdriver` at `TORQUE OK`. After the home step I reset it to `'—'` myself (a guess at the intent).
- **Guesses:** the stop pin's down position (top 8 mm below the belt top); the clamp rods at y 0.018 above the belt so they clear the 12 mm rail
  lip; the feeder hose route; the sensor's place (x −0.16, z −0.24, in the BehindBelt zone, below every tool path). For the flush check
  I put the stage change (`setStage('capped')`) at its end; the screws are already shown one by one by then.

## 3. Last check results (`npm run verify -- bluetooth-speaker-line-opus-st2 --review`)
- Automatic checks pass: 33,002 triangles, 204 meshes, no console errors.
- Code criteria: all 9 pass. AC-unit-interval 30.00 s · AC-work-time 21.90 s · AC-build-order · AC-screws · AC-states · AC-automatic ·
  AC-names · AC-budget · AC-placement 0.0 mm.
- Reviewer criteria (my verdicts from the screenshots):
  - AC-screws-visible: **pass.** 1, 2, 3 then 4 screw heads appear at 12.6 / 16.1 / 19.6 / 23.1 s.
  - AC-flush: **pass.** The cap sits on the rim, flush with the wall; the orange button shows.
  - AC-look-gantry: **pass.** A parallel gripper with the kit's screwdriver beside it and its feed tube.
  - AC-look-feeder: **pass.** The bowl stands on its table behind the output end; the hose rises to the right rear post.
  - AC-locator: **pass.** The tray rests against the stop pin, held between the closed jaws.
  - AC-no-clipping: **pass.** There is no intersection at the given times. Closest call: the screwdriver bit hangs about 8 mm above the neighbouring tray cap during the pick.
- `npx eslint` on the folder: clean.

## 4. Spec remarks
- The validator warns that each `driveScrews` step has `count: 1` while EndCap has 4 screws. That is intended (one screw per step); it is only a warning.
- The `screwdriver` status value isn't defined before the first screw, so it shows `'—'`.
- `originAtWork` 0.905 and the 6 mm wall disagree with the line's product (see section 2).
- The JAM state is listed but only a simulation can play it; the stand-alone station never shows it.
