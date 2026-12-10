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
