# Product: Coffee capsule

A small silver aluminium capsule (40 mm across the rim, 50 mm high, slightly tapered cup) with a
dark brown label band (white text strips on its +Z side). It is filled with coffee, closed with a
foil lid and finally packed in a white carton box. The unit models the capsule only, not the
carrier (the stations build the pocket carrier).

**Product frame:** the origin is the middle of the capsule's underside (on the carrier's top face
at the stations), +X is the flow direction, +Y up. The capsule never rotates. The unit's scene
object is named `CoffeeCapsule`. Mind the ST3 spec: it puts its origin halfway up the capsule
(0.025 higher): subtract 0.025 from y when using this product's numbers there.

**Parts** (all found by name, e.g. `root.getObjectByName('Coffee')`):
- `Capsule`: group with the whole capsule (cup, label, coffee, lid). Move this to carry the capsule; it sits at `[0,0,0]` (at `packed`: `[0, 0.004, 0]`, on the box floor).
- `CapsuleBody`: the cup with its label (children `Cup shell`, `Label band`, `Label text 1-3`), inside `Capsule`.
- `Coffee`: ground coffee inside `Capsule`, origin the middle of its underside at `[0, 0.003, 0]` (on the cup floor), 0.032 across, 0.025 high, domed. Shown from `filled`. A station may scale its y from 0 to 1 to grow the fill.
- `FoilLid`: round foil disc inside `Capsule`, 0.044 across and 0.003 thick, origin its centre; sealed position `[0, 0.0515, 0]` (resting on the rim at 0.05). Shown from `sealed`.
- `CartonBox`: white open box 0.26 × 0.06 × 0.15, wall 0.004, origin the middle of its floor's underside. Shown at `packed` only, placed at `[0.1, 0, 0.03]` so the capsule stands in slot 0. Slots: `slotPoint(0..9)` in the box frame, row z = -0.03 first (x = -0.1 … 0.1, pitch 0.05), then row z = +0.03.

Loose parts (`createCoffee`, `createFoilLid`, `createCartonBox`) have no parent: add them to your station, carry them, and when placed either `attach` them to the product or let `setStage` show the one that already is in the unit (then dispose your loose copy).

## Stages

- `empty`: open empty silver cup with its label; no coffee, no lid, no box.
- `filled`: the cup has the dark brown coffee fill (`Coffee` visible).
- `sealed`: a silver foil lid closes the cup (`FoilLid` visible).
- `packed`: the sealed capsule stands in slot 0 of a white carton box (`CartonBox` visible, `Capsule` raised 4 mm).

## Exports

- `createProduct({ stage, serial })`: a new capsule at `stage`, numbered `serial`, as a port product `{ root, serial, stage, data, dispose() }`. Parts not yet present exist but are hidden.
- `setStage(product, stage)`: shows and hides the parts for `stage`, places the box and capsule for `packed`, and sets `product.stage`. Call it when a station completes its work (fill: `filled`, seal: `sealed`, boxing: `packed`).
- `STAGES`: the stage names in order.
- `CAPSULE`: numbers: `size`, `baseRadius`, `rimRadius`, `height`, `floor` (3 mm) and `label` (`y0`, `y1`).
- `COFFEE`: `size` and `at` (the fill's position in the product frame).
- `LID`: `size` and `at` (the sealed lid's centre in the product frame).
- `BOX`: `size`, `wall`, `slotX` and `slotZ` of the carton box.
- `createCoffee(name)`: one loose, domed fill mesh (origin the middle of its underside, 0.025 high; scale y to grow it).
- `createFoilLid(name)`: one loose foil lid mesh, origin its centre.
- `createCartonBox(name)`: one loose open carton box (group), origin the middle of its floor's underside.
- `slotPoint(index)`: a `THREE.Vector3` in the box frame: the base centre of a capsule in slot `index` (0-9).
