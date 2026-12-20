# Notes

## Built
`index.js`: CarBody (skid + sedan shell from boxes, one shared-per-unit body material, result light, cure stamp), four stages, `setCoat`/`setWetness`/`setResult` helpers for stations. `PRODUCT.md` documents them.

## Gaps
- Frame: the station specs put the origin on the skid's top, so I followed them (not the belt default); skid hangs below y = 0.
- Part ids disagree: ST1/ST2 call the body `BodyShell`, ST3 `CarShell` (centre origin, end.at [0,0.7,0]). Both exist: `BodyShell` contains `CarShell` at [0,0.7,0].
- ST3 `originAtWork` y = 1.058 vs 1.05 elsewhere: left to the stations.
- Skid details differ per spec (ribs/eyes/rails/runners/posts): I merged them; the "locating posts" of ST2 are omitted.
- Colours/shape are my choice (grey #8a8f94, purple tint #9a8fb0, primer #1f5a3a, red #b3151b); the product at `inspected` has a cure stamp and result light (default pass) to differ from `painted`.
- No part is brought by a station, so there are no loose-part makers.

## Last check:product
✓ product CarBody: every stage (bare → treated → painted → inspected) made, named and disposed; PRODUCT.md matches. ESLint clean.
