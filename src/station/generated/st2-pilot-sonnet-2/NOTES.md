# NOTES · st2-pilot-sonnet-2 (ST2 · Frame Assembly)

## 1. What I built
- `FrameAssemblyDefinition.js`: all numbers from the spec (bounds, conveyor, timings, the 8 parts with poses / grasp / grip / travel height / screws, the 5 rider parts, states, state colours).
- `PrinterProduct.js`: the product, written here (kit has none): materials, 6 hand-modelled part builders + uprights + 5 rider parts, `createPrinter` (BaseFrame + KitTray with a canvas-drawn foam insert + all parts, screw heads hidden until driven, hidden Y belt), `createCarrier` (plate, wear strips, bushings, locators, RFID, serial plate with its own texture).
- `FrameAssemblyEquipment.js`: `buildFrameAssembly()`: base, MainConveyor, InputLift/OutputLift (kit lift units renamed), AssemblyGantry (kit, screwdriver), ScrewPresenter (kit table + 3 feeder bowls + hoses), sign, panel, stack light.
- `FrameAssemblyCycle.js`: `plan()` queues a whole unit: intake (rise, stop, 1.6 m trapezoid, locate), RFID, 8 × `queuePickPlace` (+ 2 × `queueDriveScrew` for six of them), 4 adjustments, squareness, home, output (release, 1.6 m, lower + remove the carrier and free its geometry/materials/textures). Poses are computed analytically (product origin at work = [-0.31, 0.888, 0]), not from scene matrices.
- `FrameAssemblyStation.js`, `manifest.js`: as in the handbook.

## 2. Handbook gaps
Files opened outside my folder: only the handbook and the spec, plus these kit sources, each for one reason:
- `kit/Geometry.js` (`addMesh`, `roundedBoxGeometry`): needed to know that `addMesh`/`cylinder` with `parent = null` crash (the handbook says `group(parent)` may be null but not the mesh helpers; I needed a parentless screw-head mesh), and the triangle cost of `roundedBox` (see below).
- `kit/PickPlace.js` (`queueDriveScrew`), `kit/StepSequencer.js`, `kit/Robots.js` (grep of `yaw`), `kit/Equipment.js` (grep `lift`): to confirm how `queueDriveScrew` picks the wrist yaw (`point.x >= centerX ? π : 0`), that `locator.lift` exists, and the yaw sign. The handbook says `centerX` but not *which* x it should be; I used the product origin's station x (-0.31).
- `kit/Materials.js` (grep `textLabel`): only to confirm it is exported there (it is).

Guesses / things the handbook does not say:
- **`roundedBox` costs ~588 triangles per box** (3 segments). With ~100 boxes in a printer that was 82k triangles, nearly the spec's 90k budget, and screenshots took 25–30 s. There is no `segments` option on `roundedBox`; I had to import `roundedBoxGeometry(size, r, 1)` (108 tris) + `addMesh`. Handbook section 4/10 should state the per-box cost and the 3rd argument.
- Parentless meshes: `cylinder(null, …)` throws. Say so.
- Which tool yaw to use when gripping a part whose pose has `yaw`: I used the part's own yaw (fingers close along tool Z, so tool yaw = part yaw gives a grip across the part's local Z). Section 3.5 does not say this; nothing checks it.
- Product frame: I made the Printer a child of the WorkCarrier (at carrier-x −0.31, on the plate top) and the KitTray a child of Printer at [0.6, 0, 0]. The handbook says "build the product as a group named by the product id" but not where the tray goes. `partPlacement` passes with this.
- `queuePickPlace` `onPick` is documented ("starts closing"), `onPlace` "starts opening": I snap the part to its exact `end.at` in `onPlace` and re-parent with `attach` (handbook: "newParent.attach(part)"). Fine.
- How `trapezoidDuration`'s `distance` relates to the spec: the spec's carrier-in `distance` is 1.6 m = 3.9 s; trivially OK, but I first used 3.2 m by mistake (my own bug), which the `outside` and `unitInterval` checks caught nicely.
- The spec's "alone" unit interval (53.7 s) is only met when the counter `completed` goes up at the end of the lowering step; the handbook says nothing about when a counter should tick. I guessed.
- The handbook says tray/part poses are "in the product frame", which is unambiguous, but the spec's grasp points sit *inside* some parts (e.g. XGantry rail is 2020 = ±0.01 tall, grasp y 0.015): I made that rail 2040 so the fingertips are in the metal.
- Verify takes ≥25 s per screenshot in this environment and often hits the 30 s screenshot timeout even when nothing else runs; I had to re-run several times. Handbook 3.4 only says "1–3 minutes".
- Nothing in the handbook says what the idle station should show before Start (empty conveyor: I chose empty; the first carrier rises on Start).
- Handbook gave no per-part modelling guidance for 13 parts; the spec's `looks` + bounding boxes were enough but modelling them took most of the time.

Handbook errors: none found, except that section 7 says the `queueDriveScrew` travel "moves sideways at the current tool height" while the code also *rises* to `seatY + 0.06` in the first third of the travel (fine, better).

## 3. Last check results
- `npm run verify -- st2-pilot-sonnet-2`: passed. 10 of 10 `code` criteria passed (work time 43 s, unit interval ≈ 53.7 s, build order, 12 screws, 8 parts, states, automatic checks, names, budget, placement). 0 console errors. See the end of this file for the final numbers.
- `npx eslint`: clean.
- Final plain run: passed, 54,310 triangles / 358 meshes (budget 90,000 / 800), 0 problems, 0 console errors, 10/10 `code` criteria.
- **`--review` never completed** (screenshot timeout, see gaps) and every close view of the printer (`focus:Printer`, `focus:TopBar`, `focus:Upright_L`) timed out four or more times, even at low machine load; `focus:Gripper` worked. So the reviewer criteria are judged only from the pictures I could take (iso/front at 5, 9.7 focus:Gripper, 12, 20, 24.6, 48.6 s):
  - AC-look-gantry: pass (gripper + screwdriver with white feed tube side by side, seen in the focus:Gripper picture).
  - AC-look-presenter: probably pass (three bowls on the bench at the back right, hoses rising; seen only in iso, not in `focus:ScrewPresenter`).
  - AC-uprights: not verified by picture (close view timed out). By construction: picked at swing 90 / yaw 90 lying in the tray, blended to 0/0 while carried, ends standing; the front view at 24.6 s shows the gantry carrying something hanging vertically.
  - AC-no-clipping: not verified visually. Not checked at 20/37/41/44.5 s. Known risk: the open gripper (0.26 gap) right after a place slides towards the screw point.
  - AC-finished: the iso at 48.6 s shows both uprights, the top bar and the X axis in place; screw heads and lead screw are too small to judge.

## 4. Spec issues
- ScrewPresenter: the table is 0.8 m high and each bowl is centred 0.85 m with 0.1 height (bottom at 0.80): there is no room for the grey feeder drive "under" the bowl. I made the table 0.75 m high and the drive 0.05 m so the bowl centre stays at 0.85.
- The TopBar's spool post rises from its **+z** ("rear") side, but +z is the front/operator side everywhere else. I followed the numbers.
- Y belt: the Y motor's pulley is at product y ≈ 0.099, above the bed plate's bottom (0.08), so a belt at the pulley's height would pass through the bed. I drew the belt as a thin strip just above the base rails instead.
- The bed's V-wheel bottom at y 0.018 (start) hangs above the tray floor (0.012): fine, just noting.
