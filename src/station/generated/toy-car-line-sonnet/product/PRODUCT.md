# Product: Wooden toy car

A small wooden toy car: light wood body (long lower block with a smaller cabin on top), two
4 mm steel axles and four wooden wheels (30 mm across). It rides loose on the belt (no carrier).
Overall size 0.1 × 0.045 × 0.04 m (length X, height Y, width Z).

**Product frame:** origin at the middle of the car's underside, on the belt; +X is the flow
direction (the car's front); +Y up; +Z across the car (operator side). The car never turns.
Station specs say `originAtWork` = [0, 0.9, 0]: put the car's root there.

The unit's scene object is named `ToyCar`. Its parts (direct children of `ToyCar`, found by name):

- `CarBody`: group whose origin is the body's centre, at [0, 0.0225, 0] (st1/st3 convention). Always visible.
- `Body`: child of `CarBody`, same shape with its origin at the bottom centre, at [0, 0, 0] in the product frame (st2 convention). Use either name; they are the same body.
- `AxleHole1 near`, `AxleHole1 far`, `AxleHole2 near`, `AxleHole2 far` (inside `Body`): dark discs on the side faces, hole 1 at x = -0.03 (rear), hole 2 at x = +0.03 (front), y = 0.015. Hidden at `body`, shown from `drilled`. `setHoles` shows them one hole at a time.
- `RearAxle` (x = -0.03), `FrontAxle` (x = +0.03): steel rods along Z, centre y = 0.015, 46 mm long. Visible from `axled`.
- `WheelRearNear`, `WheelRearFar`, `WheelFrontNear`, `WheelFrontFar`: wooden discs, radius 15 mm, 8 mm thick, at x = ∓0.03, y = 0.015, z = ±0.016 (Near = +Z, operator side; Far = -Z). Visible from `axled`. Hide one to make a car with a missing wheel.
- `CheckedMark`: a small green plate on the roof. Visible only at `checked`.

## Stages

- `body`: plain wooden body, no holes, no axles, no wheels.
- `drilled`: body with dark axle holes on both side faces.
- `axled`: two steel axles and four wheels fitted.
- `checked`: as `axled`, plus a green check plate on the roof.

## Exports

- `createProduct({ stage, serial })`: a new car at `stage` (default `body`), numbered `serial`, as a port product `{ root, serial, stage, data, dispose() }`. Station 1 gets `body`, station 2 `drilled`, station 3 `axled`.
- `STAGES`: the stage names in order.
- `setStage(product, stage)`: shows/hides holes, axles, wheels and the check plate for `stage` and sets `product.stage`. ST1 calls it with `drilled`, ST2 with `axled` (after the robot placed its axles), ST3 with `checked`. Parts you hide yourself afterwards (a missing wheel) stay as you set them only until the next `setStage`.
- `setHoles(product, count)`: shows 0, 1 or 2 axle holes (hole 1 first), for a drill that shows each hole when its drilling ends. Does not change `product.stage`.
- `createAxle(name)`: one loose axle assembly (steel rod + two wheels, 8 mm thick, 30 mm across) as a group named `name` ('AxleA' or 'AxleB'), origin at the rod's centre, rod along Z, bounding box ±0.015 × ±0.015 × ±0.02 (wheel faces at z = ±0.012…±0.02). Each call makes its own geometry and materials; dispose it with the kit's `disposeTree(group, { materials: group.userData.materials })`.
- `createAxleA()`: `createAxle('AxleA')`, goes into hole 1: rear, fitted point [-0.03, 0.015, 0].
- `createAxleB()`: `createAxle('AxleB')`, goes into hole 2: front, fitted point [0.03, 0.015, 0].
- `axlePoint(name)`: `THREE.Vector3` of the fitted centre of 'AxleA' or 'AxleB' in the product frame.
- `AXLE_POINTS`: the same points as plain arrays, `{ AxleA: [-0.03, 0.015, 0], AxleB: [0.03, 0.015, 0] }`.
- `CAR`: the car's numbers: `size`, `bodySize`, `lowerHeight`, `cabin`, `axleX` ([-0.03, 0.03]), `axleY` (0.015), `rod`, `wheel`, `hole`.
- `COLORS`: colours used (`wood`, `grain`, `wheel`, `steel`, `hole`, `ok`).

The fitted wheels/axles belong to the car from `axled` on. A station that carries `AxleA`/`AxleB`
loose and then drops them in should remove its loose copies and call `setStage(product, 'axled')`,
which shows the car's own fitted parts (identical look and place).
