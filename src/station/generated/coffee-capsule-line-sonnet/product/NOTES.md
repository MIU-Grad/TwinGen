# Notes

## What I built
`index.js`: a coffee capsule product (lathe cup, label band with white strips, domed coffee, foil lid, open carton box shown at `packed`). `PRODUCT.md` documents frame, parts, stages, exports.

## Gaps
- Frames disagree: ST1/ST2 put the origin at the capsule's bottom centre (ST2 also lists CapsuleBody at y 0.025, i.e. the cup's centre); ST3 puts it halfway up. I used the line spec's frame (underside middle); ST3 must subtract 0.025 from y. Documented in PRODUCT.md.
- Part ids differ per station for the capsule (`Capsule`, `CapsuleBody`): both exist (`Capsule` = group with everything, `CapsuleBody` = cup inside it).
- ST2 size height 0.053 (with lid) vs the product's 0.05: the lid sits on top at 0.0515.
- Carrier is not part of the product (stations build it). Colours and shapes (taper, rim, label text as white strips instead of a texture) are my choice.
- `packed` shows one capsule in slot 0 of a box; the product is a single capsule, not ten.

## Last check:product
✓ product CoffeeCapsule: every stage made, named and disposed; PRODUCT.md matches. ESLint: clean.
