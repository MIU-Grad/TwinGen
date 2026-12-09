# Kit handbook

*The complete guide to `src/station/kit/` for anyone writing a station, above all the Station Builder Agent. Read all of it before writing a station: it replaces reading the 13,000 lines of existing station code. A test (`kit/handbook.test.js`) fails if a kit export is missing here or if the example station below differs from the real files. **Any change to `kit/` updates this handbook in the same commit.***

---

## 1. Hard rules

1. **A generated station lives in `src/station/generated/<slug>/`** and imports only from `kit/`, its own folder (`./…`) and `three`. A library station compiled from a `spec.json` (section 3.5) also imports `src/station/library/`. Never from another station, `src/motion/`, `src/studio/` or anywhere else.
2. **No imported models** (GLB, STEP, OBJ…). Everything is built from the kit's helpers and `three` geometry, unless the user supplies a model for the station.
3. **Write only inside your own folder.** Don't edit `kit/` or other stations. If the kit lacks something generic, say so instead of copying it into your folder.
4. **Every object gets a readable name** (`'Gripper body'`, `'Feeder bowl M3'`). Checks and future rigs find parts by name, and an unnamed object fails the tests.
5. **Everything that moves, moves inside a sequencer step** (section 6). No `setTimeout`, no `Date.now()`, no free-running animation.
6. **The station must pass the automatic checks** (section 3.4, `npm run verify -- <id>`): every object named, within the triangle budget, no invalid positions, nothing below the floor or outside the footprint, every robot target reachable, no six-axis arm jumping between configurations, and a cycle that runs. Only imports from `kit/`, its own folder and `three` are allowed, and every status field must read cleanly.

## 2. Conventions

- **Units:** metres and seconds. Angles in radians.
- **Axes:** Y is up and the floor is `y = 0`. **Product flows along +X.** `z = 0` is the main conveyor's centre line. **+Z is the front**: the operator side, where the walkway, the control panel and the camera are. The back (−Z) gets the guard fence and the station sign.
- **The station's origin** is at floor level on the conveyor centre line, near the middle of the station. Everything is placed relative to the station root group. Never assume the root sits at the world origin: a line moves it.
- **Positions** passed to kit helpers are `[x, y, z]` arrays. Robot targets and pick/place poses use `THREE.Vector3` or `{ x, y, z, yaw }`.
- **Rotation:** a positive rotation about +Y turns +X towards −Z. A heading towards `(dx, dz)` is `Math.atan2(-dz, dx)`.
- **Panels face +Z** (`createControlPanel`, `createStatusMonitor`). Rotate them a little about Y (≈ 0.3 rad) to face the camera.
- **Names:** groups in PascalCase for machines and assemblies (`'InfeedConveyor'`, `'ScrewPresenter'`), meshes in plain words (`'Feeder bowl'`, `'Table leg'`). Number repeated objects (`'Part 12'`).

## 3. A station's files

A station is a folder with these files (the example in section 13 has all of them):

| File | What goes in it |
|---|---|
| `<Name>Definition.js` | **The numbers only:** sizes, positions, ranges, speeds, timings, grip widths, clearances, colours, and the state names (`Object.freeze({ … })`). Plain values, no three.js objects. A short comment at the top describes the process. |
| `<Name>Equipment.js` | The station's own materials (kit materials plus its finishes), the machines that make this station what it is (written with the Geometry helpers), and a `build…()` function that assembles the whole station and returns its **parts** object: `{ root, materials, conveyor, robot, controlPanel, stackLight, … }`. A tree comment shows the hierarchy. |
| `<Name>Cycle.js` | The process: a class with a `StepSequencer`, a `status` object, `start / reset / setSpeed / update / emit`, `queue(…)` (what kit recipes call) and `plan()`, which queues the next machine cycle. |
| `<Name>Station.js` | The controller with the **standard station interface** (below). Builds the parts on first `show()`. |
| `manifest.js` | How the app finds and shows the station (section 3.2). |

### 3.1 The standard station interface

The controller class exposes:

| Member | What it does |
|---|---|
| `root` | The station's root group (`null` before the first `show()`). |
| `show()` | Builds on the first call, makes the root visible, applies the `StationEnvironment`, frames the camera (`cameraManager?.frameObject(root, controls)`), refreshes the panel and emits the status once. |
| `hide()` | Resets the cycle, hides the root, restores the environment. |
| `startCycle()` / `resetCycle()` | Start the process / put everything back to its start state. |
| `setCycleSpeed(speed)` | Speed multiplier (1, 2, 10…). |
| `update(delta)` | Called every frame with real seconds. Does nothing while hidden. Advances the cycle and refreshes the control panel every 0.1 s. |
| `setCycleUpdateHandler(handler)` | The app's listener. Call `handler({ status, running })` whenever the status changes. |

`cycleStation(station)` (in `StationManifest.js`) turns such a class into the runtime the app uses.

### 3.2 The manifest

`manifest.js` default-exports `defineStation({ … })`. The fields (full description at the top of `StationManifest.js`):

- `id`: lower-case letters, digits and dashes; the folder's slug. Browsers remember it, so it never changes.
- `name` (menu card and loading screen), `type` (one line in the menu), `description` (a few sentences for the sidebar card).
- `line` (optional): `{ id, tag, short, order }` to place the station in a production line's menu section. Without it the station is listed under "Other built-in scenes".
- `create(context)`: imports the station class **inside** the function (`await import('./MyStation.js')`) and returns `cycleStation(new MyStation({ scene, renderer, cameraManager, controls }))`.
- `fields`: the sidebar read-out, `[label, (status) => text]` pairs. Use `words(status.state)` for state names. Start with `Process State`, `Current Step`; end with the totals (`Machine Cycles`).
- `robot` and `debug`: leave out (used only by hand-written stations).

### 3.3 Status

`status` is one plain object of strings and numbers, created in full in `reset()`: `state`, `step`, `speed`, the equipment states (`conveyor`, `robot`, `gripper`…) and the counters. **Never put three.js objects in it**: it is copied, compared and shown as text. Every key the fields read must exist from `reset()` on, or the card shows "undefined".

### 3.4 Checking your station

Open any station at a chosen moment and view with the **test address**:

`http://localhost:5173/?station=<id>&t=12.5&cam=front`

- `t`: simulated seconds since Start. The station runs at speed 1 in fixed steps of 1/30 s, so the same address always shows the same moment.
- `cam`: `iso` (default), `front`, `back`, `left`, `right`, `top`, or `focus:<object name>` to frame one named object.
- Optional: `env=studio` or `env=hall`, `seed=1` (repeatable noise textures), `clean=1` (3D view only, without the header and side panel).

`npm run verify -- <id> --t 5,20 --cam iso,front,focus:ScaraRobot` opens the station in a headless browser, saves the screenshots and a `report.json` to `verify-out/<id>/`, and runs the automatic checks for 60 simulated seconds (`--run` changes that). A failed check prints what, where and when:

```
✗ unreachable: ScaraRobot: target (0.136, 1.086, -0.587) is out of reach (at 29.5 s)
```

| Check | Fails when |
|---|---|
| `unnamed` | An object has no name (its path is given). |
| `budget` | More than 150,000 triangles or 800 meshes. |
| `invalid` | A position is not a number (NaN or infinite). |
| `belowFloor` | A visible mesh reaches more than 5 mm below the floor (the slab of `createStationBase` is exempt). |
| `outside` | A visible mesh reaches more than 5 cm past the footprint given to `createStationBase`. |
| `unreachable` | A kit robot is sent to a target it can't reach (`state.reachable` false), even for one moment of a move. |
| `jump` | A six-axis arm jumped: in one move a joint turned far more than the tool moved (a flip to another configuration). The message names the joint and where. |
| `noProgress` | Fewer than 3 steps in the first 10 s: the cycle doesn't run. |
| `stalled` (warning) | One step shows for more than 60 s. |
| console | Any error in the browser console. |

The report also lists every step with the time it started (`transitions`): use it to check the cycle's timing. Checks against a spec (cycle time, every planned step ran, each part within 5 mm of its target) come with the spec format.

### 3.5 Library stations and generated lines

Most stations the Station Builder makes are not written by hand against the kit: they are **library stations**, described as data in a `spec.json` and compiled into code. The library (`src/station/library/`, from the DT_station_gen merge) is built on the kit. `library/core/primitives.js` re-exports the kit's `Geometry.js`. `library/core/StepSequencer.js` is the kit's `StepSequencer.js`. Generated stations use `StationEnvironment`. Its parts:

| Folder | What is in it |
|---|---|
| `library/components/` | The catalog: conveyors, robots, machines, fixtures, station furniture, tools (`registry`) |
| `library/ops/`, `library/products/` | The operations a station's process is written in, and the products (catalog and parametric) |
| `library/station/`, `library/line/` | `StationCycle`, indexing, ports and placement; the line layout and `Line` |
| `library/runtime/` | `LibraryStation` and `LibraryLine`: the standard station interface (section 3.1) around a compiled build, through `cycleStation` |

**`spec.json` is the source; the code is generated from it.** Never edit a generated `.js` file: each one starts with a "Do not edit" header naming its spec, `npm run compile` writes it again from the spec, and the writer refuses to overwrite a file without that header. A generated line looks like this:

```
src/station/generated/<line>/
  line.spec.json        the line: product, stations in flow order, the transport between them
  brief.json            the approved brief it was built from (Station Builder runs only)
  line.js, manifest.js  the full-line scene
  <station>/spec.json   one station: layout, equipment, process, timing
  <station>/station.js, manifest.js
  <station>/copies/<id>/station.js   a parallel copy of a slow station (no manifest of its own)
```

- **Build:** `npm run compile` compiles every generated folder. `npm run compile -- --import x.factory.json --as <folder>` converts a DT_station_gen line first. The Station Builder writes the same files at the end of a run.
- **Check:** `validateSpec(spec, { library })` runs the schema and the library checks (catalog, reach, clashes, takt, a played run), reporting the exact field in `spec.json`. `npm run verify -- <id>` checks the compiled scene like any station. A full-line scene gets one triangle budget per station it holds.
- **Menu:** generated lines are listed after the hand-written ones, in the order of `meta.order`.

## 4. Kit reference

Every export, by file. "`parent`" is the group the new object is added to; positions are station-space `[x, y, z]` unless stated.

### `Geometry.js`: shapes

| Export | Use |
|---|---|
| `group(parent, name, position?)` | New named `THREE.Group`; `parent` may be `null`. Returns the group. |
| `addMesh(parent, geometry, material, name, position?, { castShadow = true, receiveShadow = true })` | Adds a named mesh with shadows on. Returns the mesh. `parent` may be null (add it yourself later). |
| `roundedBoxGeometry([w, h, d], radius = 0.01, segments = 3)` | Bevelled box geometry. The radius is clamped so thin plates stay valid. |
| `roundedBox(parent, [w, h, d], position, material, name, radius = 0.01)` | **The default for anything boxy**: bevelled edges catch the light. Returns the mesh. |
| `box(parent, [w, h, d], position, material, name)` | Sharp box, for small or hidden parts (rails, ties, strips). |
| `cylinderGeometry(radius, height, { radiusBottom = radius, segments = 24, axis = 'y', openEnded = false })` | Cylinder or cone geometry along `axis` (`'x'`, `'y'` or `'z'`). |
| `cylinder(parent, radius, height, position, material, name, options?)` | Cylinder mesh; `options` as above. E.g. `cylinder(root, 0.045, 0.16, [0, 0.9, 0], materials.motor, 'Motor', { axis: 'x', segments: 20 })`. |
| `cylinderBetween(parent, from, to, radius, material, name, segments = 16)` | A rod from point `from` to point `to` (arrays). Struts, rods, cables. |
| `pipeRun(parent, points, radius, material, name)` | Rigid pipe through a list of points, with an elbow sphere at each bend. Returns a group. |
| `flange(parent, radius, position, material, name, axis = 'y')` | 18 mm pipe flange disc. |
| `canvasTexture(width, height, draw, { fallback }?)` | Texture drawn by `draw(context2d, width, height)`. For screens, markings and custom labels. In Node (tests, no DOM) it returns a 1×1 texture of `fallback` ([r, g, b, a], 0–255, grey by default), so a station still builds headless. |

### `Materials.js`: finishes

`createKitMaterials()` returns the shared material set. **Create it once per station** and pass it everywhere. Materials are shared, never one per object. A station adds its own finishes: `{ ...createKitMaterials(), part: new THREE.MeshStandardMaterial({ … }) }`.

| Material | For |
|---|---|
| `stainless` | Clean steel surfaces: table tops, pedestals, tanks, cylinders. |
| `brushed` | Brushed steel trims and bases. |
| `chrome` | Polished pins, guide rods, linear guides, bits. |
| `aluminium` | Extrusion profiles, conveyor frames, rails, rams, brackets. |
| `frame` / `frameDark` | Painted structural steel: posts, legs, ties / dark plates, base plates, fingers. |
| `motor` | Servo motors and gearboxes. |
| `machineBlue` / `machineGrey` / `machineWhite` | Machine bodies and covers: blue accents and housings / grey carriages and grippers / white robot links. |
| `gantryOrange` | Gantry beams (the gantry's default frame colour). |
| `darkPanel` | Dark cabinet and control panels. |
| `safetyYellow` | Guard posts, lift frames, stop pins, anything that warns. |
| `rubber` | Feet, pads, tyres, seals. |
| `plasticBlack` | Plastic covers, bezels, caps, energy chains. |
| `guide` | Off-white UHMW guide rails, feed tubes. |
| `belt` / `beltReturn` | Belt top (textured) / belt underside and pulleys. |
| `hose` / `airLine` | Black hoses and cables / blue pneumatic tubing. |
| `guard` | Clear polycarbonate guarding (transparent, double-sided). |
| `sightGlass` | Glass windows. |
| `lens` | Camera lenses, glossy black optics. |
| `fence` | Wire-mesh fence panels (textured). |
| `emergency` / `buttonGreen` | E-stop red / start buttons. |
| `floor` / `floorLine` | Used by `createStationBase` only (they carry a depth offset). |

- **Clone a material only when one object needs to change it**, and clone its texture too (`m = materials.belt.clone(); m.map = materials.belt.map.clone(); m.map.repeat.set(…)`), as the conveyor and the fence do.
- `createLampMaterial(color)`: a lamp material that can glow; **one per lamp**. `setLamp(material, on, intensity = 1.6)` switches it.
- `textLabel({ width = 512, height = 256, background = '#ffffff', color = '#111', lines: [{ text, size = 48, y (0–1), bold = true }], border = null })`: a texture with centred lines of text, shrunk to fit. Put it on a `MeshStandardMaterial({ map })` on a box face or plane.

### `Motion.js`: easing and moves

| Export | Use |
|---|---|
| `smoother(t)` | Quintic ease 0→1, smooth start and stop; `t` is clamped. Wrap every progress you animate with it. |
| `lerpTool(from, to, t)` | Blends two tool poses `{ x, y, z, yaw }`; yaw takes the short way round. |
| `trapezoidDuration(distance, speed, ramp)` | Seconds for a conveyor move: accelerate for `ramp` s, cruise at `speed` m/s, decelerate. Keep `distance ≥ speed × ramp`. |
| `trapezoidTravel(t, distance, speed, ramp)` | Metres covered `t` s into that move (signed like `distance`). |
| `queueToolMove(cycle, robot, to, state, label, duration, status = {}, onUpdate = null)` | Queues an eased tool move from wherever the tool is when the step starts. `to` may give only some of `x, y, z, yaw`. `onUpdate(progress, pose)` runs after the tool moved (to carry something). |

### `StepSequencer.js`: the timed step queue

`new StepSequencer({ plan, onStepStart })`, then `queue(state, label, duration, status = {}, { onStart, onUpdate, onEnd })`, `advance(seconds)` and `clear()`. Section 6 explains it in full.

### `Robots.js`: robots

`createScaraRobot({ materials, position, links = [0.55, 0.5], armHeight = 1.45, maxGap = 0.26, name = 'ScaraRobot' })`: a four-axis SCARA standing at `position` (base on the floor). Reach is a ring around it, from `|l1 − l2|` to `l1 + l2` metres. Add `robot.root` to the station root.

`createCartesianGantry({ materials, x: [x0, x1], z: [z0, z1], beamY = 2.4, maxGap = 0.2, fingerLength = 0.12, minToolY = 0.85, name = 'CartesianGantry', frameMaterial = materials.gantryOrange, extras = null, screwdriver = false })`: an overhead gantry whose tool travels over `x × z`. Its four posts stand 0.3 m outside the X range and 0.32 m outside the Z range. `minToolY` is the lowest tool height the ram is built long enough for. `extras(tool)` adds your own items to the tool. `screwdriver: true` adds an automatic screwdriver beside the gripper.

`createSixAxisArm({ materials, position = [0, 0, 0], heading = 0, shoulderHeight = 0.65, shoulderOffset = 0.15, upperArm = 0.7, elbowOffset = 0.1, forearm = 0.72, wrist = 0.1, maxGap = 0.2, fingerLength = 0.12, name = 'SixAxisArm', bodyMaterial = materials.gantryOrange, jointMaterial = materials.frameDark })`: a six-axis industrial arm on a floor base at `position`, facing `heading` (radians, 0 faces +X; a heading towards `(dx, dz)` is `Math.atan2(-dz, dx)`). The tool always points straight down. Section 5 gives its reach; section 8 how it moves. About 8,300 triangles and 31 meshes.

All three return the robot interface of section 5. `robotOf(group)` returns the robot interface built on a robot's `root` (or `null`); the checks use it to find every robot in a station.

### `PickPlace.js`: motion recipes

`queuePickPlace(cycle, { … })` and `queueDriveScrew(cycle, { … })`. Section 7.

### `Equipment.js`: generic equipment

| Export | Use |
|---|---|
| `createPalletConveyor({ materials, name = 'PalletConveyor', start, end, beltHeight, strandZ, strandWidth, carrierLength, stopX = null, lifts = [], returnLine = true, drive = true })` | Twin-strand belt conveyor along +X from `start` to `end`; strands at `z = ±strandZ`; belt top at `beltHeight`. `stopX` adds a stop pin and a lift-and-locate plate there; `lifts` adds lift units at those X; `returnLine` draws the return strands below. Returns `{ root, stop, locator, advance(distance) }`: `stop.set(0–1)` raises the pin, `locator.set(0–1)` lifts the carrier by `locator.lift` (8 mm), and `advance(metres)` scrolls the belts and turns the pulleys. Feed `advance` the distance moved **this frame**. |
| `createLiftUnit(materials, { beltHeight, strandZ })` | Yellow lift frame at a conveyor end. Returns the **group** itself (not `{ root }`). |
| `createStackLight(materials, height = 2.1)` | Red, amber and green signal tower. Returns `{ root, set(mode) }`, with mode `'run'`, `'wait'`, `'alarm'` or `'off'`. |
| `createStationSign(materials, { code, title, color = '#2c5d8f', height = 3.1 })` | Double-sided overhead sign on two posts. Returns `{ root }`. Put it at the back: `z = minZ + 0.45`. |
| `createTable(materials, { length, width, height, top = materials.stainless, name = 'Table' })` | Work table, origin at the floor in its centre. Returns `{ root, topY }`. |
| `createStatusMonitor(materials, { name = 'Monitor', size = [0.7, 0.42], height = 1.45, draw })` | Pedestal monitor facing +Z. `draw(context, width, height, data)` paints the screen. Returns `{ root, update(data) }`, which redraws only when `data` changed. |

### `ControlPanel.js`: the HMI

`createControlPanel({ materials, title, describe, stateColors = {} })`: a pedestal HMI with a live screen, buttons and an E-stop, facing +Z (about 1.4 m tall). Returns `{ root, update(status) }`. The screen shows `title`, `status.state` (coloured by `stateColors[state]`), `status.step`, then `describe(status)` → `{ rows: [[label, value], …], bar: { fraction (0–1), label } }`. Up to 6 rows fit. It redraws only when the status changed. Place it at the front, beside the walkway: `position.set(x, 0, ≈0.9)`, `rotation.y ≈ 0.3`.

### `StationBase.js`: the floor

`createStationBase({ materials, bounds: { minX, maxX, minZ, maxZ }, walkwayZ = 0.9 })`: the floor slab with yellow edge markings, a walkway line at `z = walkwayZ` and a wire-mesh guard fence along the back (`z = minZ + 0.25`, 2 m high). Returns `{ root }`. `bounds` is the station's footprint; everything else must fit inside it. The root keeps a copy in `userData.stationBounds` and the slab is marked `userData.floor`: the checks use both (section 3.4).

### `StationEnvironment.js`: reflections

`new StationEnvironment({ scene, renderer })` with `apply()` (in `show()`) and `restore()` (in `hide()`). Gives painted metal its studio reflections. With no renderer (a station inside a line) both do nothing.

### `StationManifest.js`: the manifest

`defineStation(manifest)` marks the manifest; `cycleStation(station)` wraps a controller with the standard interface; `words(value)` turns `'TOTE_SWAP'` into `'TOTE SWAP'`; `manifestProblems(manifest)` lists what is wrong with a manifest (empty when fine).

## 5. The robot interface

`createScaraRobot`, `createCartesianGantry` and `createSixAxisArm` return the same interface, so recipes drive any of them:

| Member | Meaning |
|---|---|
| `root` | The robot's group; add it to the station root. |
| `setTool({ x, y, z, yaw })` | Moves the **tool point** to a station-space position; missing keys keep their value. |
| `state` | The current `{ x, y, z, yaw, reachable }`. `reachable` is false when the last target was out of reach. Read it; change it only through `setTool`. |
| `toolPoint()` | The tool point as a `THREE.Vector3`. |
| `setGrip(gap)` | Finger gap in metres. |
| `tool` | The tool group (its origin is the tool point). |
| `gripper` | `setGap(gap)`, `setHolding(true/false)` (the green grip LED), `root`. |

- **The tool point is the centre between the fingertips.** To grip a part by its middle, put the tool point at the part's centre.
- **The fingers close along the tool's local Z.** At `yaw = 0` they close along station Z, so the grip gap is the part's size along Z. Turn the tool with `yaw` to grip across another direction.
- **SCARA reach:** a target outside the ring sets `state.reachable = false` and the arm stops at the edge. Check `reachable` for every target. Keep the tool between `armHeight − 0.72` and `armHeight − 0.18` m above the robot's base (0.73–1.27 m with the default `armHeight`), so the quill stays in its housing.
- **Gantry range:** `gantry.range` holds `{ x, z, y }`. X and Z stop at the ends of their travel (the range ±5 cm) and the tool falls short. `state.reachable` turns false for a target outside X ± 5 cm, Z ± 5 cm, or a height outside `minToolY` to `beamY − 0.1`.
- **Six-axis arm reach** (default sizes): the tool can point straight down at targets **0.5 to 1.3 m from the base axis** (measured on the floor plan) at tool heights from 0.1 to 1.1 m. Further out it reaches 1.5 m at heights of 0.2–0.6 m, but only 1.1 m at 1.4 m high. Behind the base it is stopped by A1's ±170°. Every target on the way counts, **including the travel height `clearY`**: a slot that is reachable at the bottom can be out of reach at `clearY` above it. A target out of reach sets `state.reachable = false` and the arm stops as close as it gets.
- **Six-axis arm extras:** `arm.joints()` gives the joint values in degrees (`{ a1, …, a6 }`) for a panel or a status read-out. `arm.rig` is its Rig (`src/motion/Rig.js`): read it, don't set joints through it.
- **Six-axis arm jumps:** `state.jumps` counts the moves where a joint turned far more than the tool moved (a flip to another configuration), and `state.lastJump` says which joint, how far and where. The `jump` check fails on any. A move longer than 0.5 m in one call (a reset, a first pose) is a **placement**: it is solved from the arm's starting pose, never counts as a jump, and the same target always gives the same pose.
- **Gantry screwdriver** (`screwdriver: true`): `gantry.screwdriver` has `offset` (a Vector3 from the tool point to the bit, in tool space), `tipY(extend)`, `set(extend 0–1, spin)` and `showScrew(visible)`. Use it through `queueDriveScrew`.
- **Holding a part:** let the recipe's `carry(point, yaw, swing)` set the part's position from the tool point every frame (section 7). The part stays a child of the station root, so part and gripper can never drift apart. When placed, `newParent.attach(part)` moves it into whatever carries it next (a tote, a carrier) while keeping its world position.

## 6. The sequencer and the cycle

A step is `{ state, label, duration, status, onStart, onUpdate, onEnd }`:

- `state`: the process state shown on the panel and the card (e.g. `'PICKING'`).
- `label`: the human-readable step (`'Part 3 to pick point'`), shown as "Current Step".
- `duration`: in **sim seconds**. `0` makes an instant marker step (it runs `onStart`, `onUpdate(1, 0)`, `onEnd` at once).
- `status`: values merged into the status when the step starts (e.g. `{ conveyor: 'RUNNING' }`).
- `onStart()`, `onUpdate(progress, previous, step)`, `onEnd()`. `progress` runs 0→1 over the step; `previous` is the progress at the last call. Use `previous` for per-frame amounts such as `conveyor.advance(travel(progress) − travel(previous))`.

**How a cycle runs:**

1. The cycle's `update(delta)` calls `sequencer.advance(delta × speed)` while running.
2. `advance` uses up that time across as many steps as it covers and runs every step's callbacks in order. **At 10× speed no step is skipped.**
3. When the queue is empty, the sequencer calls `plan()`. `plan()` looks at the status and queues the next machine cycle (or a tote swap, a wait…). If it queues nothing, the station idles this frame and `plan()` is asked again next frame. To wait for something, queue a short hold step (≈ 0.25 s) instead.
4. `onStepStart(step)` (given to the sequencer) copies `state`, `label` and `status` into the cycle's status object.
5. After advancing, the cycle calls `emit()`, which calls the station's handler with `{ status, running }`. The app reads the manifest fields from that status every 0.1 s, and the control panel redraws within 0.1 s.

**Rules for steps:**

- **Compute positions from `progress`**, eased with `smoother`. Don't add `velocity × delta` each frame: from progress the move always ends exactly where it should, at any speed.
- **Create objects in `onStart`** of the step where they appear (not in `plan()`), and remove them in the step where they disappear. Keep every object the cycle creates in a set, and remove them all in `reset()`. Free their geometry (`geometry.dispose()`), but never a shared material.
- **A machine cycle ends with a zero-length marker step** whose `onEnd` counts the cycle (`status.cycles += 1`).
- `reset()` stops, clears the queue, removes created objects, puts every machine to its home pose and rebuilds the full status.

## 7. Motion recipes (`PickPlace.js`)

### `queuePickPlace(cycle, options)`

Queues: clear up → approach → descend → grip → lift → transfer → (insert) → place → release. The robot does **not** return home: queue that yourself with `queueToolMove(…, timing.home)`.

| Option | Meaning |
|---|---|
| `robot` | Any robot with the interface of section 5. |
| `state`, `name` | Process state for all its steps; the part's name for the step labels (`'Gripping part 3'`). |
| `from`, `to` | Grasp poses `{ point: THREE.Vector3, yaw, swing }` in station space: where the tool point is when the part is gripped / released. `swing` is the part's own turn about the finger axis (picked lying, placed upright); it blends during the transfer. |
| `clearY` | Height the tool point travels at. It must clear everything between pick and place, **including the part hanging below it**: `clearY − part half-height` must be above every obstacle. |
| `gap`, `openGap` | Finger gap when gripping (the part's width across the fingers) and when open. |
| `timing` | `{ approach, descend, grip, lift, transfer, place, release }` in seconds. Typical: `0.6, 0.35, 0.2, 0.35, 0.8, 0.45, 0.2`. The first "clear up" step is a fixed 0.2 s. |
| `carry(point, yaw, swing)` | Positions the held part from the tool point, every frame from lift to place. |
| `placeCarry(point, yaw, swing, progress)` | Optional: replaces `carry` during the final place (e.g. a screw that turns as it goes in). |
| `insert` | Optional `THREE.Vector3`: the part is lowered beside its seat, then slides in along this vector. |
| `onPick()` / `onPlace()` | Called when the gripper starts closing / starts opening. |
| `status` | Extra status merged into every step. The recipe sets `robot` (`CLEAR, APPROACH, DESCEND, GRIP, LIFT, TRANSFER, PLACE, INSERT, RELEASE`) and `gripper` (`OPEN, CLOSING, HOLDING, OPENING`). |

It starts by rising straight up to `clearY`, so the empty gripper never cuts through finished work, and it switches the gripper's grip LED.

### `queueDriveScrew(cycle, { gantry, point, centerX = 0, state, label, timing = {}, onDriven, status = {} })`

Needs a gantry built with `screwdriver: true`. `point` is the station-space seat of the screw head. Queues: feed the screw and travel over the hole (never lower than the tool already is) → lower → drive (the bit turns 8 times) → "torque OK" and retract. `timing` defaults to `{ travel: 0.35, lower: 0.18, drive: 0.4, retract: 0.15 }`. The wrist turns so the gripper stays on the outboard side of `centerX`. `onDriven()` runs when the screw is home. Sets `status.screwdriver` to `FEEDING, POSITIONING, RUNNING, TORQUE OK`.

### `queueToolMove` (in `Motion.js`)

For every other move: home, park, wait positions, carrying something with `onUpdate(progress, pose)`.

## 8. Kinematics

- **Cartesian gantry:** each axis moves directly, so there is no calculation: `setTool` places the bridge, carriage, ram and wrist.
- **SCARA:** two-link inverse kinematics in the XZ plane by the law of cosines (elbow right-handed), done inside `setTool`. `state.reachable` reports targets outside the ring.
- **Six-axis arm (`createSixAxisArm`):** built in code, its six joints described in the Rig format (`src/motion/Rig.js`) and moved by the project's IK solver (`solveReach` in `src/motion/InverseKinematics.js`; tested in plan step 7). Each `setTool` solves from the arm's current pose, so a smooth move gives a smooth arm motion; about 1–2 ms per call. It holds the tool straight down, turns A6 for `yaw`, and keeps one configuration: **elbow up and wrist not flipped**. Don't write your own solver for it, and don't import from `src/motion/` (rule 1): use the kit arm.
- **Choosing a robot:** a gantry for work spread over a rectangle beneath a frame, a SCARA for fast moves within a ring at one working height, the six-axis arm for reaching round itself (conveyor to a table beside it, a pallet, a machine door) and over larger height differences.

## 9. SimPy link

**Not built yet** (plan step 11). For now a station times itself from its definition's timings. When the event-log player exists, this section will describe the log format and how a station plays events instead of timing itself.

## 10. The quality bar

- **Real proportions:** use real-world sizes. Typical heights: conveyor belt 0.85–0.95 m, work table 0.75–0.9 m, control panel ≈ 1.4 m, guard fence 2 m, station sign ≈ 3.1 m. A person is 1.75 m.
- **Level of detail like the existing stations:** a machine is several named parts (base, body, motor, guards, fittings), not one box. Add the small things real machines have: feet, motors on drives, cables and hoses (`pipeRun`, `cylinderBetween`), labels (`textLabel`), lamps.
- **Bevels:** `roundedBox` for anything visible and boxy (radius 3–10 mm on small parts, up to 40 mm on robot links). `box` only for small, thin or hidden parts.
- **Cylinder segments:** 20–28 for large visible round parts, 12–16 for small ones, 6–8 for tiny ones and hex shapes.
- **Shadows:** on by default (`addMesh`). Transparent materials cast none: the controller's `build()` switches them off, as in the example.
- **No z-fighting:** two surfaces less than ~1 mm apart flicker as the camera moves. Draw text into the texture of one box instead of a plane floating in front of another, and keep stickers at least a few millimetres off their surface.
- **Budget:** at most **150,000 triangles and 800 meshes** per station (the test enforces it); aim for 30,000–90,000. For reference, the hand-written stations use 34,000 (ST4) to 171,000 (S1) triangles and 144 to 708 meshes.
- **The station fits in its `bounds`**, and the robot's targets are all reachable.

## 11. Lessons already learned

- Rounded-box radii are clamped, so a 2 mm plate with a 10 mm radius stays valid.
- The station sign's text is drawn into the texture of a single box. A separate text plane 1 mm in front of the frame flickered.
- The floor slab and its markings use polygon offset to win the depth test; the markings sit 1 mm above the slab.
- The sidebar status refreshes every 0.1 s. The control panel and the monitor redraw only when their data changed (compared as JSON), so keep the status small and plain.
- Station 3 reported its whole cycle object as status, which references meshes, and it must never be serialised. New stations keep the status plain.
- A station built inside a line has no renderer, so `StationEnvironment` does nothing there. That's expected.
- Moves computed from eased progress never skip or overshoot when the speed changes (station 1).
- The empty gripper rises straight up before moving across, and the screwdriver never travels lower than the tool already is, so neither cuts through finished work.
- The carried part is positioned from the tool point every frame, so part and gripper can't drift apart.
- Belt and fence materials are cloned per object, texture included, so each conveyor scrolls its own belt.
- Stations are built on first `show()`, so opening the app doesn't build every station.
- The belt speckle and other noise textures are random on every load. Checks must not depend on texture pixels.

## 12. Pitfalls

*A growing list: every mistake found in a generated station adds a line here.*

- A status key a field reads but `reset()` doesn't create shows "undefined" on the card.
- A SCARA target outside its ring stops at the edge: the checks report it (`unreachable`).
- **A SCARA can't reach the middle of its ring either:** nothing closer to its axis than `|l1 − l2|` (5 cm with the default links). A straight move between two reachable points can pass through that dead zone, even though both points are fine. Place the robot so its moves don't cross its own base, or add a waypoint around it. (Found in ST1's transfer of the Y motor assembly.)
- A gantry target outside its range stops at the end of the travel: the checks report it.
- **A six-axis arm's straight move that passes close to its base axis spins A1 very fast**, as the tool sweeps past the axis (the same problem as the SCARA's dead zone). Keep moves at least 0.5 m from the base axis, or add a waypoint round it.
- **A six-axis arm target can be in reach at the bottom and out of reach at `clearY`**: the reach shrinks with height (section 5). Check the far slots at travel height. (Found in EX2: the far corner of the tray at `clearY` = 1.15 m.)
- **The six-axis arm doesn't avoid collisions**, not even with its own base. Keep targets at least 0.5 m from the base axis, and keep everything it swings past lower than the tool's travel height.
- The gripper closes along the tool's local Z: at `yaw = 0` the grip gap is the part's size along Z.
- `clearY` must clear obstacles with the part hanging below the tool, not just the tool point.
- A conveyor move shorter than `speed × ramp` has no clean trapezoid profile; lower the ramp for short moves.
- `conveyor.advance()` takes the distance moved **this frame**, not the total.
- `createLiftUnit` returns the group itself; the other equipment builders return `{ root, … }`.
- `plan()` that queues nothing idles; queue a short hold step while waiting.
- Positions are relative to the station root. Don't assume it sits at the world origin.

## 13. Example station

A second example, `src/station/examples/arm-demo/` ("EX2 · Six-Axis Arm Demo"), has the same five files with the six-axis arm in place of the SCARA: the arm moves parts from the conveyor into a tray beside it, turned a quarter turn. It isn't copied here; read it when you use the arm.

`src/station/examples/pick-demo/` ("EX1 · Pick & Place Demo" in the app's menu) follows every rule above: parts ride a conveyor to a pick point, a SCARA places each one in a 2 × 2 tote, and a full tote is swapped for an empty one. Its five files, exactly as they are in the repository:

### `PickDemoDefinition.js`

```js
// src/station/examples/pick-demo/PickDemoDefinition.js
/**
 * EX1 · Pick & Place Demo: the handbook's example station (src/station/kit/HANDBOOK.md).
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the conveyor centre line,
 * +Z is the operator (front) side, Y is up and the floor is y = 0.
 *
 * Each cycle a part rides the conveyor to the pick point, the SCARA places it in the next slot
 * of a 2 × 2 tote, and a full tote is swapped for an empty one.
 */
export const PICK_DEMO = {
  code: 'EX1',
  title: 'Pick & Place Demo',
  bounds: { minX: -2.2, maxX: 2.2, minZ: -1.6, maxZ: 1.5 },
  conveyor: { start: -2.0, end: 0.6, beltHeight: 0.9, strandZ: 0.09, strandWidth: 0.035, carrierLength: 0.3, speed: 0.4, ramp: 0.4 },
  part: { size: [0.12, 0.08, 0.12], spawnX: -1.8, pickX: 0.3 },
  scara: { position: [0.55, 0, -0.75], links: [0.55, 0.5], maxGap: 0.2, home: { x: 0.55, y: 1.15, z: -0.1, yaw: 0 } },
  tote: { center: [1.25, -0.35], tableHeight: 0.75, columns: 2, rows: 2, pitch: 0.16, swapZ: 0.5 },
  grip: { gap: 0.12, open: 0.18 },
  clearY: 1.15,
  timing: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.45, release: 0.2, home: 0.6, toteSwap: 1.6 },
};

export const PICK_STATES = Object.freeze({ IDLE: 'IDLE', INFEED: 'INFEED', PICKING: 'PICKING', TOTE_SWAP: 'TOTE_SWAP' });
```

### `PickDemoEquipment.js`

```js
// src/station/examples/pick-demo/PickDemoEquipment.js
import * as THREE from 'three';
import { group, roundedBox } from '../../kit/Geometry.js';
import { createKitMaterials } from '../../kit/Materials.js';
import { createStationBase } from '../../kit/StationBase.js';
import { createPalletConveyor, createStackLight, createStationSign, createTable } from '../../kit/Equipment.js';
import { createControlPanel } from '../../kit/ControlPanel.js';
import { createScaraRobot } from '../../kit/Robots.js';
import { PICK_DEMO } from './PickDemoDefinition.js';

/** Kit materials plus this station's own finishes. */
function createPickDemoMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    part: standard({ color: 0xd8572a, metalness: 0.1, roughness: 0.45 }),
    tote: standard({ color: 0x2f6fb0, metalness: 0.05, roughness: 0.6 }),
  };
}

/** Open plastic tote, origin at the centre of its floor. Written for this station. */
function createTote(materials, { columns, rows, pitch }) {
  const root = group(null, 'Tote');
  const [width, depth, height, wall] = [columns * pitch + 0.04, rows * pitch + 0.04, 0.12, 0.012];
  roundedBox(root, [width, wall, depth], [0, wall / 2, 0], materials.tote, 'Tote floor', 0.004);
  [-1, 1].forEach((side) => {
    roundedBox(root, [width, height, wall], [0, height / 2, side * (depth / 2 - wall / 2)], materials.tote, 'Tote wall', 0.004);
    roundedBox(root, [wall, height, depth], [side * (width / 2 - wall / 2), height / 2, 0], materials.tote, 'Tote wall', 0.004);
  });
  return { root, floorY: wall };
}

/** One part: a small machined block. */
export function createPart(materials, size, serial) {
  const part = group(null, `Part ${serial}`);
  roundedBox(part, size, [0, 0, 0], materials.part, 'Part body', 0.01);
  return part;
}

function describe(status) {
  return {
    rows: [
      ['Robot', status.robot],
      ['Gripper', status.gripper],
      ['Tote', `${status.inTote} / ${status.toteSize}`],
      ['Parts picked', status.picked],
      ['Totes filled', status.totes],
    ],
    bar: { fraction: status.inTote / status.toteSize, label: `Tote ${status.inTote}/${status.toteSize}   ·   Speed ${status.speed}×` },
  };
}

/**
 * PickDemoStation
 * ├── StationBase (slab, markings, rear fence) · StationSign · ControlPanel · StackLight
 * ├── InfeedConveyor (pallet conveyor along +X)
 * ├── ScaraRobot (J1 › J2 › J3 › J4 › Tool › Gripper)
 * └── ToteTable › Tote (parts are attached to the tote once placed)
 */
export function buildPickDemo(definition = PICK_DEMO) {
  const materials = createPickDemoMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  root.add(createStationBase({ materials, bounds: definition.bounds, walkwayZ: 1.0 }).root);

  const { start, end, beltHeight, strandZ, strandWidth, carrierLength } = definition.conveyor;
  const conveyor = createPalletConveyor({ materials, name: 'InfeedConveyor', start, end, beltHeight, strandZ, strandWidth, carrierLength, returnLine: false });
  root.add(conveyor.root);

  const scara = createScaraRobot({ materials, ...definition.scara });
  root.add(scara.root);

  const [toteX, toteZ] = definition.tote.center;
  const table = createTable(materials, { length: 0.7, width: 0.6, height: definition.tote.tableHeight, name: 'ToteTable' });
  table.root.position.set(toteX, 0, toteZ);
  root.add(table.root);
  const tote = createTote(materials, definition.tote);
  tote.root.position.set(toteX, table.topY, toteZ);
  root.add(tote.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title });
  sign.root.position.set(0, 0, definition.bounds.minZ + 0.45);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: { PICKING: '#5d8de0', TOTE_SWAP: '#f2a516' } });
  controlPanel.root.position.set(-1.2, 0, 0.9);
  controlPanel.root.rotation.y = 0.3;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.position.set(1.85, 0, -0.65);
  root.add(stackLight.root);

  return { root, materials, conveyor, scara, tote, controlPanel, stackLight };
}
```

### `PickDemoCycle.js`

```js
// src/station/examples/pick-demo/PickDemoCycle.js
import * as THREE from 'three';
import { StepSequencer } from '../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../kit/Motion.js';
import { queuePickPlace } from '../../kit/PickPlace.js';
import { createPart } from './PickDemoEquipment.js';
import { PICK_DEMO, PICK_STATES } from './PickDemoDefinition.js';

/**
 * The station's process. `plan()` is called whenever the step queue runs dry and queues one
 * machine cycle (or a tote swap). Every visible change happens inside a step's callbacks, so
 * the cycle looks the same at 1× and 10× speed.
 */
export class PickDemoCycle {
  constructor({ parts, onUpdate, definition = PICK_DEMO }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.sequencer = new StepSequencer({
      plan: () => this.plan(),
      onStepStart: (step) => {
        this.status.state = step.state;
        this.status.step = step.label;
        Object.assign(this.status, step.status);
      },
    });
    this.reset();
  }

  /** What the kit's motion recipes call to add a step. */
  queue(state, label, duration, status = {}, callbacks = {}) {
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  start() {
    this.running = true;
    this.emit();
  }

  reset() {
    const { scara, tote } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((item) => this.discard(item));
    scara.setTool(this.definition.scara.home);
    scara.setGrip(this.definition.grip.open);
    scara.gripper.setHolding(false);
    tote.root.position.z = this.definition.tote.center[1];
    this.status = {
      state: PICK_STATES.IDLE,
      step: 'Ready',
      conveyor: 'STOPPED',
      robot: 'HOME',
      gripper: 'OPEN',
      inTote: 0,
      toteSize: this.definition.tote.columns * this.definition.tote.rows,
      picked: 0,
      totes: 0,
      cycles: 0,
      speed: this.speed,
    };
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    if (this.running) this.sequencer.advance(delta * this.speed);
    const swapping = this.status.state === PICK_STATES.TOTE_SWAP;
    this.parts.stackLight.set(!this.running ? 'off' : swapping ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  /** Removes an object this cycle created. Its geometry is freed; shared materials are not. */
  discard(item) {
    item.removeFromParent();
    item.traverse((object) => object.geometry?.dispose());
    this.items.delete(item);
  }

  plan() {
    if (this.status.inTote >= this.status.toteSize) this.planToteSwap();
    else this.planPart();
  }

  planPart() {
    const { part: partDef, conveyor: belt, grip, clearY, timing, scara: scaraDef } = this.definition;
    const { scara, tote, materials, root } = this.parts;
    const serial = this.status.picked + 1;
    const slot = this.status.inTote;
    const partY = belt.beltHeight + partDef.size[1] / 2;

    let part = null;
    const distance = partDef.pickX - partDef.spawnX;
    const duration = trapezoidDuration(distance, belt.speed, belt.ramp);
    this.queue(PICK_STATES.INFEED, `Part ${serial} to pick point`, duration, { conveyor: 'RUNNING' }, {
      onStart: () => {
        part = createPart(materials, partDef.size, serial);
        part.position.set(partDef.spawnX, partY, 0);
        root.add(part);
        this.items.add(part);
      },
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, distance, belt.speed, belt.ramp);
        const before = trapezoidTravel(previous * duration, distance, belt.speed, belt.ramp);
        part.position.x = partDef.spawnX + now;
        this.parts.conveyor.advance(now - before);
      },
    });

    const { columns, pitch, center } = this.definition.tote;
    const slotX = center[0] + ((slot % columns) - (columns - 1) / 2) * pitch;
    const slotZ = center[1] + (Math.floor(slot / columns) - (columns - 1) / 2) * pitch;
    const placeY = tote.root.position.y + tote.floorY + partDef.size[1] / 2;
    queuePickPlace(this, {
      robot: scara,
      state: PICK_STATES.PICKING,
      name: `part ${serial}`,
      from: { point: new THREE.Vector3(partDef.pickX, partY, 0), yaw: 0, swing: 0 },
      to: { point: new THREE.Vector3(slotX, placeY, slotZ), yaw: 0, swing: 0 },
      clearY,
      gap: grip.gap,
      openGap: grip.open,
      timing,
      status: { conveyor: 'STOPPED' },
      // While held, the part follows the tool point every frame.
      carry: (point, yaw) => {
        part.position.copy(point);
        part.rotation.y = yaw;
      },
      onPlace: () => {
        tote.root.attach(part);
        this.status.inTote += 1;
        this.status.picked += 1;
      },
    });
    queueToolMove(this, scara, scaraDef.home, PICK_STATES.PICKING, 'SCARA returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' });
    this.queue(PICK_STATES.PICKING, 'Cycle complete', 0, {}, { onEnd: () => { this.status.cycles += 1; } });
  }

  /** The operator slides the full tote out towards the front and back in empty. */
  planToteSwap() {
    const { tote } = this.parts;
    const z0 = this.definition.tote.center[1];
    const out = this.definition.tote.swapZ;
    let emptied = false;
    this.queue(PICK_STATES.TOTE_SWAP, 'Swapping full tote', this.definition.timing.toteSwap, { robot: 'HOME', conveyor: 'STOPPED' }, {
      onStart: () => { emptied = false; },
      onUpdate: (progress) => {
        if (progress >= 0.5 && !emptied) {
          emptied = true;
          this.items.forEach((item) => { if (item.parent === tote.root) this.discard(item); });
        }
        const there = progress < 0.5 ? smoother(progress * 2) : 1 - smoother(progress * 2 - 1);
        tote.root.position.z = z0 + out * there;
      },
      onEnd: () => {
        this.status.inTote = 0;
        this.status.totes += 1;
      },
    });
  }
}
```

### `PickDemoStation.js`

```js
// src/station/examples/pick-demo/PickDemoStation.js
import { StationEnvironment } from '../../kit/StationEnvironment.js';
import { buildPickDemo } from './PickDemoEquipment.js';
import { PickDemoCycle } from './PickDemoCycle.js';

const PANEL_REFRESH_SECONDS = 0.1;

/**
 * The station controller: the standard station interface the app drives through cycleStation()
 * (show / hide / startCycle / resetCycle / setCycleSpeed / update / setCycleUpdateHandler).
 * Built on first show, so opening the app doesn't build every station.
 */
export class PickDemoStation {
  constructor({ scene, renderer, cameraManager, controls }) {
    this.scene = scene;
    this.cameraManager = cameraManager;
    this.controls = controls;
    this.environment = new StationEnvironment({ scene, renderer });
    this.parts = null;
    this.cycle = null;
    this.panelTimer = 0;
    this.onCycleUpdate = null;
  }

  get root() {
    return this.parts?.root ?? null;
  }

  build() {
    this.parts = buildPickDemo();
    this.parts.root.visible = false;
    // See-through materials (guards, glass) cast no shadows.
    this.parts.root.traverse((object) => {
      if (object.isMesh && object.material?.transparent) object.castShadow = false;
    });
    this.scene.add(this.parts.root);
    this.cycle = new PickDemoCycle({ parts: this.parts, onUpdate: (status, running) => this.onCycleUpdate?.({ status, running }) });
  }

  show() {
    if (!this.parts) this.build();
    this.root.visible = true;
    this.environment.apply();
    this.cameraManager?.frameObject(this.root, this.controls);
    this.refreshPanel();
    this.cycle.emit();
  }

  hide() {
    if (!this.parts) return;
    this.cycle.reset();
    this.root.visible = false;
    this.environment.restore();
  }

  setCycleUpdateHandler(handler) {
    this.onCycleUpdate = handler;
  }

  startCycle() {
    this.cycle?.start();
  }

  resetCycle() {
    this.cycle?.reset();
    this.refreshPanel();
  }

  setCycleSpeed(speed) {
    this.cycle?.setSpeed(speed);
  }

  update(delta) {
    if (!this.root?.visible) return;
    this.cycle.update(delta);
    this.panelTimer += delta;
    if (this.panelTimer >= PANEL_REFRESH_SECONDS) this.refreshPanel();
  }

  refreshPanel() {
    this.panelTimer = 0;
    if (this.cycle) this.parts.controlPanel.update(this.cycle.status);
  }
}
```

### `manifest.js`

```js
// src/station/examples/pick-demo/manifest.js
import { cycleStation, defineStation, words } from '../../kit/StationManifest.js';

export default defineStation({
  id: 'pick-demo',
  name: 'EX1 · Pick & Place Demo',
  type: 'Handbook example: SCARA picks parts off a conveyor into a tote',
  description: 'The example station of the kit handbook. Parts ride the infeed conveyor to the pick point, a SCARA robot places each one in the next slot of a 2 × 2 tote, and a full tote is swapped for an empty one.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { PickDemoStation } = await import('./PickDemoStation.js');
    return cycleStation(new PickDemoStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Conveyor', (s) => s.conveyor],
    ['Robot', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Tote', (s) => `${s.inTote} / ${s.toteSize}`],
    ['Parts Picked', (s) => s.picked],
    ['Totes Filled', (s) => s.totes],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
```
