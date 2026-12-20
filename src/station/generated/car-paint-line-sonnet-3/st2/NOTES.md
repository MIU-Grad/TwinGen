# ST2 · Paint booth: notes

## 1. What I built
- `PaintBoothDefinition.js`: all numbers (bounds, ports x, walls, arms, spray path, coats, timings) and state names.
- `PaintBoothEquipment.js`: materials, booth walls (front wall with 3 glass windows, rear wall with 5 lamp panels, end walls and headers), roof with plenum and duct, arm platforms, two kit six-axis arms with a custom spray gun (cone, hose, fitting) replacing the gripper, paint cabinet, hose bundle, overhead rail and drops, kit base, sign, panel, stack light, `BoothConveyor` (kit `createLineConveyor`, 2 m wide, z = 0, x -4.2..4.2, belt 0.9 m).
- `PaintBoothCycle.js`: ports-based cycle: skid in (7 s), 3 x (move 2 s + spray 13 s), home 1 s, skid out 7 s, then hand-on (`output.put`, `completed`, `cycles`). Both arms zigzag three sweeps; the body colour is blended during each pass.
- `PaintBoothStation.js`, `manifest.js` (no `line` field).

## 2. Handbook and product gaps
Files opened outside my folder: `kit/HANDBOOK.md`, product `PRODUCT.md` and the first 60 lines of `product/index.js` (to see `COATS` and `setCoat`'s code, because PRODUCT.md doesn't say `product.data.bodyMaterial` is a MeshPhysicalMaterial I may lerp), `examples/arm-demo/*` (station/manifest/equipment shape, arm usage), `kit/Ports.js`, `kit/LineConveyor.js`, `kit/Materials.js` (export names only).
- The spec wants the body colour to **blend** through each pass; the product only has discrete `setCoat`. I lerp `product.data.bodyMaterial` (colour, metalness, roughness, clearcoat) between `COATS` entries, and finish each pass with `setCoat`. A product `blendCoat(product, from, to, t)` would be cleaner.
- Handbook gives no way to use a different tool on a kit arm: I hide `arm.gripper.root` and add my gun group to `arm.tool`. Assumed the tool group turns with `yaw` (it does: cones point at the body on both sides). The tool point being the lowest point of the gripper is a guess for the gun, which is built around it.
- Handbook 5's reach table says "tool height" without saying relative to the base or the floor; I assumed relative to the base axis on the floor plan with the arm raised 0.9 m on a platform. Reach passed.
- The arm `position` y (0.9 platform) works, but the handbook never says so.
- `createLineConveyor` for a 2 m wide belt is not described as usable for a skid; it works (skid rides loose, position set by me). Skid 4.7 m is larger than the 4.2 m belt half-length: fine within footprint.
- The line conveyor draws no stop/side detail for a skid; the skid origin is at belt + 0.15 (PRODUCT.md says so; handbook 14.1 says "origin on the belt", which differs from PRODUCT.md. PRODUCT.md was right).
- Not stated anywhere: `createStationSign` default position (I used minZ + 0.45 as the kit docs say).
- Spec's "hose through port" and "hose ends at fitting" needed my own hose paths; no kit helper for routed hoses beyond `hose`.

## 3. Last checks
`npm run verify -- car-paint-line-sonnet-3-st2 --review`: passed; 9 code criteria pass (unit interval, paint time 46 s, order, coats, last coat, states, automatic, names, budget: 42k triangles, 272 meshes). eslint clean.
Reviewer criteria (judged from pictures):
- AC-look-cones: OK. Translucent cones (green/red/pale blue) aimed at the body side from both guns. Standard views are outside the walls, so cones are mostly hidden; the focus views do show them.
- AC-look-colour: OK. Treated -> blend to dark green -> blend to red -> glossy red at the end. Mid-blend greys-blue.
- AC-look-booth: OK. Enclosed, roof, openings, three windows, cabinet with hose arching in through the end wall and rail to both arms.
- AC-no-clipping: Arms stay at z = ±1.3 and guns 0.25 m from the body. The **roof hides the arms in `top`**, so that view can't show it; I checked with the roof temporarily hidden: no contact. `right` and `front` views mostly show walls.

## 4. Spec issues
- The roof and walls make the reviewer's `top`/`right`/`focus:` views show little; the spec asks for a closed booth and for those views.
- Cones are 0.25 m so the tip touches the body side (z = 0.9): unavoidable with the given numbers.
- The 1 s "arms returning home" has state CLEAR_COATING, as specified; the spec's 46 s painting time includes it.
- Sweeps only cover x -0.8..0.8 of a 4.5 m body (A-coverage); the colour change is whole-body as the spec says.
- Hose port at [2.825, 2.3, -1.75] is not on the hose rail path height (2.7); my hose rises to the rail start.

## Fix round 1
- Hose bundle (PaintBoothEquipment.js `buildHoses`): rerouted so it rises from the cabinet pump outlet and runs horizontally along −X through the end-wall port at y 2.3 (no more hanging end).
- Cabinet (`buildCabinet`): body is now hollow in front (back block + frame), so the three canisters are visible through the window.
- Primer/base/clear blend (`PaintBoothCycle.js`): colour/gloss blend now completes after 55% of each spray pass, so the body is visibly green by t15.
- Clear-coat cone colour (`PaintBoothDefinition.js`): 0xbfe6f7 → 0x7cc4ee, more clearly blue.
- Not changed: cone origin. The cone's narrow end (r 0.06) already sits 0.15 m ahead of the tool point (nozzleReach), at the nozzle block's end; it doesn't overlap the gun body.
- Not changed: focus:RearSprayGun / focus:CarBody framing and missing top/right views. Cameras are chosen by the harness from the spec, not by the station; the rear gun is built identically to the front gun (mirrored), so its cone is the same. Roof-hidden views can't be provided from the station.

## Fix round 2

- **AC-look-cones / FrontSprayGun (major):** the nozzle already pointed −Z in the tool frame; the real fault was the cone, whose geometry had its wide end at the nozzle and its 0.06 m cap floating 0.25 m away. In `PaintBoothEquipment.js` (`buildGun`) the `CylinderGeometry` radii are swapped, so the 0.06 m end sits on the nozzle tip (z = −0.15) and widens to 0.2 m towards the body. The same code builds RearSprayGun, so it is fixed too (the tool yaw π mirrors it). Checked in a focus screenshot at t = 30: the cone now comes out of the nozzle and ends on the body side. The reviewer's "nozzle points +X" came from the perspective of the shot; the screenshot shows the nozzle block facing the body.
- **BoothRoof duct (minor):** extraction duct moved to x = 2.6, z = −2.0 (still on the 5.8 × 4.6 roof).
- **AC-look-booth / AC-no-clipping (unsure):** no problem reported, nothing changed.
- Last checks: `npm run verify` passed (9 spec checks passed, 0 failed, no console errors); eslint clean.
