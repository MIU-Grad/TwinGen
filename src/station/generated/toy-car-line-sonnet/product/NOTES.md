# Notes

## Built
`index.js` + `PRODUCT.md`: a toy car (`ToyCar` root; body with lower block, cabin and grain stripes; holes, axles, four wheels, a green check plate), four stages, `setStage`, `setHoles`, loose axle makers.

## Gaps / decisions
- Part ids differ between station specs: st1/st3 call the body `CarBody` (origin at centre), st2 `Body` (origin at bottom). Both exist (`Body` nested in `CarBody`).
- st2 carries `AxleA`/`AxleB`; st3 names `FrontAxle`, `RearAxle`, four `Wheel*` parts. Both sets exist: loose `AxleA/B` from `createAxleA/B`, fitted parts in the car shown by `setStage('axled')`. AxleA = rear (x -0.03), AxleB = front.
- Body width: line spec 0.04 (that is the wheels' span), st1 0.04, st2 0.024, st3 0.028 (and product 0.046). Chose body 0.024 wide, wheels 8 mm thick at z ±0.012..0.02 (st2). st3's 6 mm wheels at z 0.017 are not used.
- Body height 0.045 (st3 says 0.035; used line spec). Rod 46 mm (st3) sticks 3 mm beyond the wheels, slightly beyond the 0.04 width. Hole diameter 4.2 mm (st1) rather than 5 mm (st2).
- Colours chosen: wood #d9b27c, wheels #e3c28f, steel #c4cad0, check plate green. `checked` is distinguished by a green plate (not specified).

## check:product
`npm run check:product`: ✓ product ToyCar: every stage made, named and disposed; PRODUCT.md matches. ESLint: clean.
