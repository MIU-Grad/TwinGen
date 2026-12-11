# ST2 · Frame Assembly (pilot, Sonnet) — build notes

## 1. What I built
- `St2Definition.js` — numbers only: bounds, conveyor, carrier/tray, gantry, presenter, timings, the eight handled parts (start/end/grasp/grip/travel/screws), the five ride-along kit parts.
- `St2Printer.js` — the product, part by part (base frame, motors, bed, uprights, X axis, lead screw, top bar, kit parts, screw heads) + printer materials.
- `St2Equipment.js` — materials, foam texture, kit tray, work carrier + printer (`createWorkUnit`, one per unit), screw presenter, `buildSt2()`.
- `St2Cycle.js` — one unit per `plan()`: intake, eight pick&place + 6 screwings + 4 adjustments, output; 12 screws, 8 parts.
- `St2Station.js`, `manifest.js` — standard controller / manifest (no `line`).

## 2. Handbook gaps
Files opened outside my folder: spec.json and HANDBOOK.md (required), plus `kit/PickPlace.js`, `kit/Equipment.js` (lines 60-100) and `kit/Robots.js` (screwdriver + gantry sections). I never opened any station.
Why I opened kit source, and what the handbook lacks:
- **Step labels**: handbook says labels are like 'Gripping part 3' but not the exact set. The spec's build-order criterion needs "Placing <name>"; I read PickPlace.js to confirm the format (`Placing ${name}`, no case change). Handbook should list the exact labels of both recipes.
- **Screwdriver geometry**: handbook gives `offset`, `tipY(extend)` but not their values (bit 0.13 m to +X of the tool point, tip −0.03 m when extended) nor which way the gripper ends up for a given `centerX`. I needed them to check gripper/screw clearance. Also `queueDriveScrew` travels sideways at the current tool height (no rise), so the open gripper slides along the part just placed.
- **Tool point vs fingers**: handbook says "centre between the fingertips" but not that the fingers extend *upward* from it (so the tool point is the lowest point of the gripper); needed for clearY reasoning.
- **Locator / stop**: handbook says `locator.set` "lifts the carrier"; in fact it only moves the plate in the conveyor. The carrier (not drawn by the kit at all) must be lifted by the station by `locator.lift`. The conveyor draws no carrier: the station must build, move and lift it. Say so.
- **Spec `at`/`yaw`/`swing`/`grasp` semantics** are not in the handbook (it only knows `from/to` poses). I guessed: `at` = part origin in printer space; `yaw` = tool yaw (= part yaw when the grip axis is the part's local Z); `swing` = rotation about the finger axis; the assembled pose has yaw 0 / swing 0. A handbook section "from spec part fields to recipe options" (incl. travelHeight → clearY = work origin y + travelHeight) is missing. Also how a carry function composes yaw/swing (I used q = Ry(yaw)·Rz(swing)).
- **Product frame**: spec says carrier-local build zone x −0.31 and tray +0.29; "KitTray at [0.6,0,0]" is in printer space. Easy to misread; I derived it from the numbers.
- **Check names**: `objectNames` check (spec AC-names) is not described in the handbook (section 3.4 lists only the automatic checks); I named groups by spec `id`.
- Handbook claims createCartesianGantry `maxGap` default etc. fine. `createTable(...).topY` and `createStationSign` posts: no sizes given (I did not know the sign's footprint, so could not tell whether the presenter clashes).
- Handbook says `outside`: nothing past 5 cm of the footprint — my gantry's X-servo/posts fit, no issue.
- `canvasTexture` UV orientation on a box top face is undocumented (I assumed image top = −Z).
- Nothing in the handbook was wrong that I noticed.

## 3. Last check results
First `npm run verify -- st2-pilot-sonnet`: PASSED. All automatic checks pass; spec `code` criteria 10/10 pass (work time, unit interval, build order, screws, parts, states, automatic, names, budget 64,326 tris / 340 meshes, placement). `npx eslint` is clean.
`--review` run did NOT complete: it died with `page.screenshot: Timeout 30000ms exceeded` (software rendering) after the first 4 images (gantry, presenter). Not retried (time). Reviewer verdicts, from the pictures I saw and from the construction (not seen: AC-uprights, AC-no-clipping, AC-finished):
- AC-look-gantry: plausible. Gripper with screwdriver beside it and a feed tube is the kit's; the focus view is zoomed out so detail is small.
- AC-look-presenter: three bowls (M3/M4/M5) on a bench, but the gantry's rear-right post stands inside the table, and the hoses are thin lines that don't reach the gantry convincingly. Partial.
- AC-uprights / AC-no-clipping / AC-finished: unjudged (no screenshots). Not verified.

## 4. Spec issues
- Part `start`/`end` positions are not documented as bbox centres or feature origins (e.g. Motor_Z at y 0.037 only sits in the tray if its origin is 25 mm above its seat). I treated them as part-origin points and modelled each part's geometry around them.
- Presenter table (z −1.3…−0.8) overlaps the gantry's rear posts (z ≈ −0.83) and probably the sign posts.

---

# Review loop (step 10)

This folder is a copy of `st2-pilot-sonnet` (built from spec revision 2) given revision 3 of the spec, for the first run of the review → fix loop (`agent/review/run-loop.sh`). The notes above are the original builder's.

## Fix round 1
- **ScrewPresenter position (major)**: `St2Definition.js` still had the old pilot numbers. Now position [1.72, 0, −1.05], table 1.1 × 0.36 × 0.75 as in the spec. Bowls at x 1.34/1.72/2.10. In `St2Equipment.js` the hoses now start at each escapement chute and run to the gantry's rear rail (world x≈1.0–1.08, y 2.2, z −0.5), clear of the post.
- **ScrewPresenter feeder drive (minor)**: the round drive inside the bowl is now a grey box 0.16 × 0.05 × 0.14 between table top and bowl. Bowl (0.13/0.09, 0.1 high, stainless) and chute were already as the spec says; they are visible now that the table is no longer hidden.
- **BaseFrame colour (major)**: side rails, cross members and centre rail use new `frameBlack` (`St2Printer.js`). Feet/gussets unchanged.
- **Uprights / XGantry / TopBar colour (major)**: extrusions now `frameBlack`; foot plates and end plates keep their dark grey, V-wheels black.
- **Bed (major)**: build sheet gold (0xd4a62a), heated bed aluminium, levelling springs yellow, knobs black.
- **Motors (minor)**: dark grey bodies, light grey end caps, aluminium bracket plates (already).
- **Feed tube colour/route (minor)**: not changed. The tube is the kit's own screwdriver part (`Robots.js`); I can't edit the kit and it is outside my folder.
- **AC-uprights, AC-finished (unsure)**: nothing to fix; the reviewer only asked for closer views. Not changed.

Last checks: `npm run verify -- st2-loop-sonnet` passed (spec code criteria 10/10, 64,122 triangles, 344 meshes); `npx eslint` clean. Looked at focus:ScrewPresenter t=5: table clear of the gantry post, three bowls on drives, hoses reach the gantry.

## Fix round 2
- **Feed tube not reaching the screwdriver (major)**: `St2Equipment.js` new `createFeedTube`: a 24-segment flexible tube (Bézier arc) from the hose ends (world 1.04, 1.5, −0.5) to the top of the kit's `Screw feed tube` on the Screwdriver. It is re-shaped each frame (`St2Cycle.update` calls `parts.feedTube.update()`), so it follows the wrist. Checked in iso at t=9.7: the path bowls → hoses → tube → screwdriver is unbroken. The kit's short white tube stays (kit part, can't edit); the new tube joins its top.
- **Hose length (minor)**: hoses now end at y 1.5 instead of 2.2 (about 1.2 m long, as the spec says); the feed tube carries on to the tool.
- **X motor on wrong end (minor)**: `St2Printer.js` X motor moved to x −0.19 (−x end) and uses `motorGrey`.
- **X end plates black (minor)**: end plates now `aluminium`; V-wheels stay black.
- **Bit hovering above the Z-motor screw at t9.7 (minor)**: not changed. The kit's `queueDriveScrew` lowers the bit to the screw point from the spec; at t9.7 the step is the travel/feeding phase and the bit is not yet in "lower". In the verify screenshot the bit is retracted over the bracket, as the kit does before the lower phase. The head appears when the screw is driven (`onDriven`).
- **AC-finished (unsure)**: nothing to fix; the reviewer only could not see small screw heads.

Last checks: `npm run verify -- st2-loop-sonnet`: passed, spec code criteria 10/10, 64,890 triangles, 368 meshes. `npx eslint` clean (re-run after the last tube-radius tweak below).
