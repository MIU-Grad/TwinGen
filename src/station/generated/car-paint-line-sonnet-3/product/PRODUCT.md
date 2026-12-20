# Product: Car body shell (`CarBody`)

A simplified sedan body shell (no wheels, no interior), 4.5 × 1.4 × 1.8 m (length x, height y, width z), on a dark grey steel skid 4.7 × 0.15 × 1.9 m. The unit's scene object is named `CarBody`.

**Product frame (differs from the default):** the origin is the bottom centre of the body **on the skid's top**, as the station specs' `frame` say. +X is the flow direction, +Y up. The skid hangs below the origin (its top is y = 0, its underside y = -0.15). So place the root with its origin at belt height + 0.15 (the spec's `originAtWork`). The body never rotates.

**Parts (named children):**
- `Skid` (group): `Skid plate`, `Skid rail 1..2`, `Skid cross rib 1..5`, `Skid runner 1..2` (z = ±0.7), `Lifting eye 1..4` (x = ±2.3, z = ±0.8, ring centre 0.05 above the skid top).
- `BodyShell` (group at the origin) holds `CarShell` (group at [0, 0.7, 0], the shell's centre; both names exist because the station specs use both). Inside: `Lower body` (y 0 to 0.75), `Cabin` (2.4 × 0.65 × 1.5, 0.1 behind the middle), `Hood`, `Boot`, `Side window 1..2`, `Windscreen`, `Rear window`, `Door line 1..2`. Bounding box [-2.25, 0, -0.9] to [2.25, 1.4, 0.9].
- `Result light` (sphere on the roof, hidden until `inspected`), `Cure stamp` (small plate on the roof, shown at `inspected`).

The body paint is ONE material (`product.data.bodyMaterial`): change it with `setCoat`, not by hand.

## Stages

- `bare`: grey metal body on the dark skid.
- `treated`: body tinted purple (dry).
- `painted`: glossy red clear-coated body.
- `inspected`: glossy red, with a cure stamp and the result light on the roof (green pass by default; `setResult` changes it).

## Exports

- `createProduct({ stage, serial })`: a new body on its skid at `stage` (default `bare`), numbered `serial`, as a port product `{ root, serial, stage, data, dispose() }`. Create the stage the station takes.
- `STAGES`: the stage names in order.
- `setStage(product, stage)`: shows the product as at `stage` (paint, light, stamp) and sets `product.stage`. Call it when the work gives the stage (pre-treatment: `treated`; booth: `painted`; oven: `inspected`).
- `setCoat(product, coat)`: sets the body paint: `'bare'`, `'treated'`, `'primer'` (dark green), `'base'` (glossy red) or `'clear'` (extra-glossy red). The booth calls it per pass. Recorded in `product.data.coat`.
- `setWetness(product, wet)`: wet 0..1 makes the body glisten (use 1 after the dip, ramp to 0 while it drips). `setStage` resets it to 0.
- `setResult(product, result)`: `'pass'` (green), `'fail'` (red) or `'none'` (light hidden); sets the `Result light` and `product.data.result`. Call after `setStage(product, 'inspected')`.
- `BODY`: `size`, `lowerHeight`, `cabinSize`, `cabinX` of the body, in the product frame.
- `SKID`: `size`, `eyeX`, `eyeZ`, `eyeY` of the skid and its lifting eyes.
- `COATS`: the paint looks (color, metalness, roughness, clearcoat) per coat name.
- `SHELL_CENTER`: where `CarShell`'s centre sits in the product frame, `[0, 0.7, 0]`.
- `RESULT_COLORS`: hex colours for `pass`, `fail`, `none`.
