# Product: Puck tray

The example line's product (D36): a dark tray with three pockets in a row along the flow. Each
press of the line drops one puck into its pocket. It rides loose on the belt (no carrier).

**Product frame:** the origin is the middle of the tray's underside, on the belt; +X is the flow
direction, as at every station. The unit's scene object is named `Tray`; its parts are
`Tray body`, `Pocket 1`…`Pocket 3` and `Puck 1`…`Puck 3` (a puck is hidden until its stage).

## Stages

- `empty`: all three pockets empty.
- `one`: a red puck in the first pocket.
- `two`: red and yellow pucks in the first two pockets.
- `three`: all three pockets filled: red, yellow, blue.

## Exports

- `createProduct({ stage, serial })`: a new tray at `stage`, numbered `serial`, as a port product `{ root, serial, stage, data, dispose() }`.
- `setStage(product, stage)`: shows the pucks a tray has at `stage` and sets `product.stage`. A press calls it when its puck lands.
- `STAGES`: the stage names in order.
- `TRAY`: the tray's numbers: `size`, the pockets' `pocketX` and the puck's `radius` and `height`.
- `PUCK_COLORS`: the three pucks' colours, in pocket order.
- `createPuck(index, name)`: one loose puck (a press holds it before dropping it).
- `pocketPoint(index)`: the pocket's centre in the product frame, where a puck's centre sits when it is in.
