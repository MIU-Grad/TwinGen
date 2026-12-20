# Product: Bluetooth speaker

A cylindrical portable speaker (0.08 m across, 0.18 m tall housing), standing upright with its
open end up in a grey carrier tray. ST1 puts a driver and a battery pack in, ST2 fits the end cap
with 4 screws, ST3 tests it. The tray travels with the speaker: it is part of the product.

**Product frame** (the station specs' "speaker space"): the origin is the **bottom centre of the
housing**, and the housing stands on the belt through the round bore of its tray, so the origin
is also the middle of the product's underside, **on the belt top**. +X is the flow direction, +Y
up, +Z the front. Put `product.root` with its origin on the belt (y = 0.9 m in the station); the
specs' `originAtWork` heights 0.91 / 0.905 / 0.94 assumed a tray floor under the housing, which
this tray doesn't have (see NOTES.md). The parts' `end.at` of ST1 and ST2 hold exactly in this
frame. The product never rotates.

## Objects (names)

```
BluetoothSpeaker            root (product id), origin on the belt
├─ SpeakerTray              carrier, 0.14 × 0.04 × 0.14, origin = product origin
│  ├─ Tray body             grey block with a 0.085 m bore through it
│  └─ Locating ring         darker ring round the bore on the top face
└─ SpeakerHousing           group at [0, 0.09, 0] (housing centre); carries all parts below
   ├─ Housing               group at the same point: Housing shell (dark blue cup, open top,
   │                        wall 4 mm: inner radius 0.036, floor top y 0.005), Grille band
   │                        (black, y 0.03…0.14, 2 mm proud)
   ├─ Driver                from 'loaded':  centre at [0, 0.02, 0], 0.065 Ø × 0.03, silver dust cap up
   ├─ Battery               from 'loaded':  centre at [0, 0.045, 0], 0.06 × 0.02 × 0.04, white label up
   ├─ EndCap                from 'capped':  centre at [0, 0.1875, 0], 0.08 Ø × 0.015 (y 0.18…0.195),
   │                        children Cap disc, Power button (orange), End cap screw 1…4
   └─ TestLabel             from 'tested':  Test sticker (front wall, +Z, y ≈ 0.16) and Test dot
                            (cap top), green = pass, red = fail
```

All positions above are in the product frame. The parts are children of `SpeakerHousing`, so a
station that lifts the speaker (ST3) moves `SpeakerHousing` and everything comes with it; the
tray stays. ST1's spec calls the housing `Housing`, ST2's and ST3's `SpeakerHousing`: both names
exist (`Housing` inside `SpeakerHousing`, at the same point).

Screw seats (cap-local, head seat on the cap top, driving order +X, +Z, −X, −Z): `[0.037, 0.0075,
0]`, `[0, 0.0075, 0.037]`, `[-0.037, 0.0075, 0]`, `[0, 0.0075, -0.037]`; in the product frame add
`[0, 0.1875, 0]` (`screwPoint(i)`). Heads: silver, 4.5 mm Ø, 2 mm high.

## Stages

- `open-housing`: the tray and the empty dark-blue housing, open at the top (dark inside seen from above).
- `loaded`: driver (black, silver centre) on the housing floor and the battery pack (dark grey, white label) flat on top of it, seen through the open top.
- `capped`: light grey end cap with an orange power button on the housing, 4 silver screw heads round its edge.
- `tested`: as capped plus a test label: a green sticker on the front wall and a green dot on the cap (red if `data.testPassed` is false).

## How a station uses it

- **Alone:** make products with `createProduct({ stage: <the stage it takes>, serial })`.
- **ST1:** make `createDriver()` and `createBattery()` at their tray poses (children of the
  station root), carry them, and when each is placed call `fitPart(product, part)` (it snaps the
  part to its spot in `SpeakerHousing`). After both: `setStage(product, 'loaded')`.
- **ST2:** make `createEndCap()` (screws hidden), carry it, `fitPart(product, cap)`, then after
  each screw `showScrews(product, n)` (n = 1…4), then `setStage(product, 'capped')`.
- **ST3:** lift `product.root.getObjectByName('SpeakerHousing')` (attach it to the gripper), put it
  back into `product.root` at `[0, 0.09, 0]` (`partPoint('SpeakerHousing')`, rotation 0), then
  `setTestResult(product, pass)` and `setStage(product, 'tested')`. Follow `product.data.reject`
  if it is a boolean (`pass = !reject`).
- `setStage` keeps parts a station fitted and only makes the ones missing; going back to an
  earlier stage removes later parts. Calling it while `SpeakerHousing` is out of `product.root`
  throws.

## Exports

- `createProduct({ stage, serial })`: a new speaker in its tray at `stage`, numbered `serial`, as a port product `{ root, serial, stage, data, dispose() }`; `root` is the group `BluetoothSpeaker`.
- `STAGES`: the stage names in order: `open-housing`, `loaded`, `capped`, `tested`.
- `setStage(product, stage)`: shows the parts the product has at `stage` (makes missing ones, removes later ones) and sets `product.stage`. Returns nothing.
- `fitPart(product, part, { snap = true })`: puts a loose part (`Driver`, `Battery`, `EndCap`) into `SpeakerHousing` at its fitted spot (`snap: false` keeps its world pose instead), replacing a part of that name. Returns the part.
- `createDriver(name = 'Driver')`: one loose driver group, origin at the disc centre, silver cap up; grasp `[0, 0.015, 0]` (top face).
- `createBattery(name = 'Battery')`: one loose battery pack group, origin at the box centre, label up; grasp `[0, 0.01, 0]`.
- `createEndCap({ name = 'EndCap', screws = 0 })`: one loose end cap group, origin at the disc centre, with `End cap screw 1…4` (the first `screws` shown); grasp `[0, 0, 0]`, gripped across Z (width 0.08).
- `showScrews(capOrProduct, count)`: shows the first `count` screws of an end cap (a cap group or a product), hides the rest.
- `setTestResult(product, pass)`: sets `product.data.testPassed` and colours the test label green (pass) or red (fail).
- `partPoint(id)`: a new `THREE.Vector3`, where part `id` (`SpeakerHousing`, `Housing`, `Driver`, `Battery`, `EndCap`, `TestLabel`) has its origin when fitted, in the product frame.
- `screwPoint(index)`: a new `THREE.Vector3`, screw seat `index` (0…3, driving order) in the product frame.
- `PRODUCT_SIZE`: `[0.08, 0.18, 0.08]`, the speaker without its tray.
- `TRAY`: the carrier: `id` `SpeakerTray`, `size` `[0.14, 0.04, 0.14]`, `boreDiameter` 0.085, `cornerRadius`.
- `HOUSING`: `radius` 0.04, `innerRadius` 0.036, `height` 0.18, `floor` 0.005, `center` `[0, 0.09, 0]`, `grille` `{ from: 0.03, to: 0.14, proud: 0.002 }`.
- `PARTS`: per part id: `stage` (first stage it shows at), `at` (fitted origin, product frame), `size`, and `grasp` for the parts a station carries.
- `END_CAP_SCREWS`: the 4 screw seats, cap-local, in driving order.
