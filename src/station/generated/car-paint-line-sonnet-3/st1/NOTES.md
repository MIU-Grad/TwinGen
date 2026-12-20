# ST1 · Pre-treatment: notes

## Built
- `St1Definition.js`: numbers (bounds, ports, belt, tank, hoist, timings, drip, state colours).
- `St1Equipment.js`: materials; floor, 2 m belt (`createLineConveyor`, named MainConveyor), DipTank (plate, walls, rim caps, ribs, drain, translucent purple `Solution` box whose top face is a lighter material), OverheadHoist (4 posts, plates, 2 rails, HoistBridge with beam, trucks, motor box, drums, 2 cables that change length, yellow `SkidHooks` frame with 4 rods and hooks), sign, panel, stack light.
- `St1Cycle.js`: the 16 spec steps (timings add up to 60 s, 48 s work), ports, hoist carrying the skid, tinting/wetness, drip drops (max 30, 0.4 s life, shared geometry).
- `PretreatmentStation.js`, `manifest.js`.

## Handbook and product gaps
- Opened outside my folder: `kit/LineConveyor.js` and `kit/Line.js` (how the line places a product's y), `kit/StationController.js`, `kit/Ports.js`, `examples/pick-demo/*Station.js`, `manifest.js`, and `line/line-spec.json`, `product/index.js` (to see the frame code; PRODUCT.md was enough for the API).
- **Product frame vs ports:** product origin is the skid top (belt + 0.15) but handbook 14.1 says put the product at `ports.input.at`, and `Line.js:186` puts product roots at `y = beltHeight`, which would sink the skid 0.15 m into the belts between stations. I set y = at.y + 0.15 myself inside the station. The line should add the product's frame offset.
- Handbook 14.1 doesn't say what to do with y when the product frame isn't the underside; I guessed.
- `treated` coat colour (0x9a8fb0) is a pale lilac; the "purple tint" is weak. Not changeable by me. Wetness from `setWetness` is subtle too.
- Spec check `AC-placement` prints "BodyShell is not handled here" (a warning, not a failure): the part isn't handled by this station, so the check is skipped.
- Spec hook frame heights vs. hook-point: rods 1.9 + hook 0.1 given; I put the hook as a 3/4 torus ring tip 2.0 below the frame centre.
- Spec `MainConveyor` kit is `createLineConveyor`, handbook example for 2 m wide belts was missing; used the one-segment path trick from handbook 4.
- No handbook text on a custom hoist (non-kit robot): moved it by plain eased poses in steps.
- Handbook says `createStationSign` at `z = minZ + 0.45`; spec position (-3.75) matches.

## Last check results
`npm run verify -- car-paint-line-sonnet-3-st1 --review`: all automatic checks pass (24k triangles, 210 meshes); 9 code criteria pass, 0 fail; eslint clean.
Reviewer criteria (judged from screenshots):
- AC-look-submerged: pass; body under the solution during the hold, faintly tinted (lilac through purple).
- AC-look-drip: pass; body hangs above the rim, drops fall (small, 3 cm).
- AC-look-hooks: pass; hooks sit at eye height beside the skid ends (small, hard to see at distance).
- AC-look-hoist: pass; all listed parts present.
- AC-look-result: acceptable; purple-lilac dry body on dark grey skid.
- AC-no-clipping: pass by construction (rods at x ±2.3 clear body ends x ±2.25 by 3.5 cm); only skimmed the screenshots.

## Spec notes
- Spec says hook frame goes to 3.1 m "hooked" and rods are at x = ±2.3, only 5 cm from the body's end (x ±2.25): tight but valid.
- Spec's belt is 2 m wide while the line spec says 0.4 default belts elsewhere: consistent with line spec belt width 2.
