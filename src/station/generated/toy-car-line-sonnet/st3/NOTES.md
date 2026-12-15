# ST3 · Check wheels — notes

## 1. What I built
- `CheckWheelsDefinition.js`: all numbers (ports, belt, camera, paddle, chute, bin, timings) and the state names.
- `CheckWheelsEquipment.js`: kit base/sign/panel/stack light, the kit line belt (`LineBelt`) with both side rails cut open around x=0, `CameraPost`, `CameraHead` › `WheelCamera` (ring light + pass/fail lamps), `PusherPaddle` › `PaddlePlate`, `RejectBin` (chute, crate, REJECTS label).
- `CheckWheelsCycle.js`: ports-based cycle: car in (4.7 s) → stop (0.3) → camera 3 s (wheel counted every 0.75 s) → decide 2 s → pass: release 0.3 + out 4.7 (setStage `checked`) / reject: paddle push 1.5 s (car slides down chute, removed in bin) + return 3.5 s. 15 s per car either way.
- `CheckWheelsStation.js`, `manifest.js` (id/name as required, no `line`).

## 2. Handbook and product gaps
- Opened outside my folder: `kit/LineConveyor.js` (handbook doesn't say the kit belt draws continuous side rails named 'Side rail', 0.07 m high, which would block the paddle; I replaced them with two shorter rails each, by name — a hack; the kit has no gap option), `product/index.js` lines 90–140 (to see `setStage`, what hides/shows wheels), `kit/Materials.js` (lamp helpers signature), `kit/Ports.js` names only.
- `PRODUCT.md` is fine; but spec part sizes (wheel 6 mm, body 0.035 high, 0.028 wide) differ from the product (8 mm wheels, 0.045 high, 0.024 wide). I used the product as is.
- `setStage(product,'checked')` re-shows all wheels; I only call it for passed cars. A missing wheel is made by hiding `WheelRearNear` on arrival (serial 2, then every 20th); in a line this vandalises an upstream car—the spec's demo asks for it.
- Handbook doesn't say whether `completed` counts a rejected car at the push end or at the end of the 15 s cycle; I count `completed` at the end of the paddle-return step so the unit interval is a steady 15 s (`rejected` counts at the end of the push).
- Handbook gives no way to check `--review` crash: the review run ended with "Cannot read properties of undefined (reading 'setView')" after taking all screenshots (and the first review run overlapped my own waiting loop; the screenshots exist).
- The kit's `createStationSign` has fixed height 3.1 m (spec says 3.33 envelope); unchanged.
- Guessed: colours (crate blue, chute grey, label yellow), lamp placement on camera, ring light moved to y 1.268–1.280 (spec y 1.29 would cut into the 0.06 box; its inner radius 0.016 to hug the lens), chute landing plate from belt edge (z -0.052) to z -0.12 so the car has support (spec chute begins at z -0.12, 7 cm from belt edge).

## 3. Last checks
`npm run verify -- toy-car-line-sonnet-st3`: passed; 8 code criteria pass (interval, check time, order, wheels, states, automatic, names, budget: 15,540 triangles, 124 meshes). ESLint clean.
Reviewer criteria (judged from screenshots, `--review`):
- AC-look-camera: camera on bracket over the stopped car, ring light on — OK (views at t=7).
- AC-look-car: light wood body, wooden wheels, steel axle ends visible — OK.
- AC-reject: paddle pushes car off, car slides on the chute into the bin — motion verified by pictures at 25.6 s (car at plate); later frames are partly hidden behind the near rail in the supplied views. Judged OK, not fully certain.
- AC-look-bin: bin at the back under the chute, paddle on the operator side — OK.

## 4. Spec remarks
- Chute begins 7 cm away from the belt edge (see above). Rails: spec asks for gaps, kit can't — hack above.
- The 'axled' car arriving in a line is intact; the spec's reject demo only makes sense alone.
