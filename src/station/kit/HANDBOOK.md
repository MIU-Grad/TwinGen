# Kit handbook

*The complete guide to `src/station/kit/` for anyone writing a station, above all the Station Builder Agent. Read all of it before writing a station: it replaces reading the 13,000 lines of existing station code. A test (`kit/handbook.test.js`) fails if a kit export is missing here or if the example station below differs from the real files. **Any change to `kit/` updates this handbook in the same commit.***

---

## 1. Hard rules

1. **A generated station lives in `src/station/generated/<slug>/`** and imports only from `../../kit/…`, its own folder (`./…`) and `three`. Never from another station, `src/motion/`, `src/studio/` or anywhere else. **One exception:** a station of a line (`src/station/generated/<line>/<station>/`, so the kit is `../../../kit/…`) also imports its line's product, `../product/index.js`, and nothing else of the line (section 14).
2. **No imported models** (GLB, STEP, OBJ…). Everything is built from the kit's helpers and `three` geometry, unless the user supplies a model for the station.
3. **Write only inside your own folder.** Don't edit `kit/` or other stations. If the kit lacks something generic, say so instead of copying it into your folder.
4. **Every object gets a readable name** (`'Gripper body'`, `'Feeder bowl M3'`). Checks and future rigs find parts by name, and an unnamed object fails the tests.
5. **Everything that moves, moves inside a sequencer step** (section 6). No `setTimeout`, no `Date.now()`, no free-running animation.
6. **The station must pass the automatic checks** (section 3.4, `npm run verify -- <id>`): every object named, within the triangle budget, no invalid positions, nothing below the floor or outside the footprint, every robot target reachable, no six-axis arm jumping between configurations, and a cycle that runs. Only imports from `kit/`, its own folder and `three` are allowed, and every status field must read cleanly.

## 2. Conventions

- **Units:** metres and seconds. Angles in radians.
- **Axes:** Y is up and the floor is `y = 0`. **Product flows along +X.** `z = 0` is the main conveyor's centre line. **+Z is the front**: the operator side, where the walkway, the control panel and the camera are. The back (−Z) gets the guard fence and the station sign.
- **Left, right, front, rear** mean as the operator sees the station, standing at the front (+Z) and facing it: left is −X (upstream), right is +X (downstream), front is +Z, rear is −Z. "The right rear column" is the one at the largest X and the smallest Z. When words still fit two things, the spec's coordinates decide.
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
| `<Name>Cycle.js` | The process: a class with a `StepSequencer`, a `status` object, its `ports` (section 14), `start / reset / setSpeed / update / emit`, `queue(…)` (what kit recipes call) and `plan()`, which queues the next machine cycle. |
| `<Name>Station.js` | The controller: a class that extends the kit's `StationController` and passes it `buildParts` and `createCycle` (section 3.1). Nothing else. |
| `manifest.js` | How the app finds and shows the station (section 3.2). |

### 3.1 The standard station interface

**Don't write it yourself:** extend `StationController` (in `StationController.js`) and give it two functions, as the example's `PickDemoStation.js` does:

- `buildParts()` returns the parts object. It must have `root` and `controlPanel`; it may have `update(delta, cycle)`, called every frame after the cycle (for animation that isn't a step, e.g. a spinning fan).
- `createCycle(parts, onUpdate)` returns the cycle. It must have `status`, `running`, `ports` (`{ input, output }`, section 14), `start()`, `reset()`, `update(delta)` and `setSpeed(speed)`, and call `onUpdate()` whenever the status changes (arguments are ignored: the controller reads `cycle.status` and `cycle.running`). The controller calls `reset()` once after creating it.

The controller then exposes:

| Member | What it does |
|---|---|
| `root` | The station's root group (`null` before the first `show()`). |
| `show()` | Builds on the first call, makes the root visible, applies the `StationEnvironment`, frames the camera (`cameraManager?.frameObject(root, controls)`), refreshes the panel and emits the status once. |
| `hide()` | Resets the cycle, hides the root, restores the environment. |
| `startCycle()` / `resetCycle()` | Start the process / put everything back to its start state. |
| `setCycleSpeed(speed)` | Speed multiplier (1, 2, 10…). |
| `update(delta)` | Called every frame with real seconds. Does nothing while hidden. Advances the cycle and refreshes the control panel every 0.1 s. |
| `setCycleUpdateHandler(handler)` | The app's listener. The controller calls `handler({ status, running })` whenever the cycle calls `onUpdate()`. |
| `visible`, `getBounds()` | Whether the root is shown; the root's bounding box. |

`cycleStation(station)` (in `StationManifest.js`) turns such a class into the runtime the app uses.

### 3.2 The manifest

`manifest.js` default-exports `defineStation({ … })`. The fields (full description at the top of `StationManifest.js`):

- `id`: lower-case letters, digits and dashes; the folder's slug. Browsers remember it, so it never changes.
- `name` (menu card and loading screen), `type` (one line in the menu), `description` (a few sentences for the sidebar card).
- `line` (optional): `{ id, tag, short, order }` to place the station in a production line's menu section. Without it the station is listed under "Single stations". A line you build doesn't need it: its stations sit in its folder (`<line>/st1/`, …, with the full line in `<line>/line/`), and the menu groups them by that folder.
- `create(context)`: imports the station class **inside** the function (`await import('./MyStation.js')`) and returns `cycleStation(new MyStation({ scene, renderer, cameraManager, controls }))`.
- `fields`: the sidebar read-out, `[label, (status) => text]` pairs. Use `words(status.state)` for state names. Start with `Process State`, `Current Step`; end with the totals (`Machine Cycles`).
- `group` (optional): a folder name for scenes that belong together but not to a line, such as `'ST2 pilot runs'`. A station you build leaves it out.
- `robot` and `debug`: leave out (used only by hand-written stations).

### 3.3 Status

`status` is one plain object of strings and numbers, created in full in `reset()`: `state`, `step`, `speed`, the equipment states (`conveyor`, `robot`, `gripper`…) and the counters. **Never put three.js objects in it**: it is copied, compared and shown as text. Every key the fields read must exist from `reset()` on, or the card shows "undefined". A value that isn't known yet (the screwdriver before the first screw, the unit before the first carrier) starts as `'—'`.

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
| `budget` | More than 150,000 triangles or 1,200 meshes at the busiest moment of the run (products and anything else made during the cycle count, hidden or not). |
| `invalid` | A position is not a number (NaN or infinite). |
| `belowFloor` | A visible mesh reaches more than 5 mm below the floor (the slab of `createStationBase` is exempt). |
| `outside` | A visible mesh reaches more than 5 cm past the footprint given to `createStationBase`. |
| `unreachable` | A kit robot is sent to a target it can't reach (`state.reachable` false), even for one moment of a move. |
| `jump` | A six-axis arm jumped: in one move a joint turned far more than the tool moved (a flip to another configuration). The message names the joint and where. |
| `noProgress` | Fewer than 3 steps in the first 10 s: the cycle doesn't run. |
| `stalled` (warning) | One step shows for more than 60 s. |
| console | Any error in the browser console. |

The report also lists every step with the time it started (`transitions`): use it to check the cycle's timing. A station with a spec (a `spec.json` in its folder whose `meta.id` is the station id) is also checked against the spec's `code` acceptance criteria in the same run (section 3.5); `--review` adds the screenshots its `reviewer` criteria ask for.

**Running verify:**

- **One run at a time.** A second run in parallel slows both until screenshots time out. Wait for one to finish before starting the next.
- **How fast:** with the graphics card (`--gpu`, or `TWINGEN_VERIFY_GPU=1`, which the agent's sandbox sets when it has one; the report's `renderer` names the card) a screenshot takes about a second, a plain run 10–20 s and `--review` about a minute. In software (the default, and the fallback) a plain run takes 1–3 minutes, `--review` about 5–10 (ST2 asks for 27 screenshots), and on a busy machine one screenshot can take 25–60 s; each may take up to 2 minutes before it fails.
- The views of the review frame the whole station, where a product is a few dozen pixels wide. To judge a product or a part, add your own close views: `--cam focus:<product id>` or `focus:<part id>` at the moments that matter.

### 3.5 Building from a spec

A station built by the agent starts from an approved `spec.json` (the format is `src/spec/station-spec.schema.json`; its `description` fields define every field). Build what it says; don't change it. What the spec's fields mean in kit terms:

- **Ids are object names.** Every id of the spec's equipment, tools, products, carriers, containers and parts must be the `name` of an object in the station (the `objectNames` criterion checks this). Name your groups by id, and rename a kit root when the spec gives it an id (`base.root.name = 'StationBase'`). **Tools too:** every kit robot names its gripper group `'Gripper'` (and a gantry's screwdriver `'Screwdriver'`); when the spec's tool id differs, rename it: `arm.gripper.root.name = 'BearingGripper'`, `gantry.tool.getObjectByName('Screwdriver').name = 'LidDriver'`. **Zones** (`layout.zones`) are areas for the checks and the reviewer, not objects: they need no object of their name (draw a floor marking only when the spec's details ask for one). **Copies of a part** (spares in a tray, the next units waiting): `partPlacement` measures the object of the part's name inside the product nearest its work position, so only the part in the product needs the id; give the copies their own names (`'Tray bearing 3'`) so that no other object carries it.
- **Two frames.** A pose whose `place` is `'assembled'` or one of the product's `containers` (a tray that travels with the product, like the kit tray) is in the **product frame**: the frame of the object named by the product id, with its origin where the spec's product section says. A pose whose `place` is a piece of **equipment** is in the **station frame**, even when that equipment is a tray (a parts tray on a table is equipment: it stays at the station). The program checks that such a point lies on that equipment. Build the product as a group named by the product id and add its parts to it, so the product frame is that group's frame. A container the spec places in the product frame (the kit tray) is a child of that group too.
- **A pose** is the position of the object's origin (its centre unless the spec says otherwise), then `yaw` (degrees, about +Y), then `swing` (degrees, about the object's own Z, the gripper's finger axis). As three.js: `part.rotation.set(0, yaw, swing, 'YZX')` with the angles in radians.
- **Grasp and tool point.** `grasp` is the part-local point the gripper holds. The tool point for a pose is `pose.at + R(yaw, swing) · grasp` (in the pose's frame; convert to the station frame for the recipe, e.g. `printer.localToWorld(point)` then `station.root.worldToLocal(point)`). The other way, in `carry(point, yaw, swing)`: `part.position = point − R(yaw, swing) · grasp`.
- **To recipe options:** `from` and `to` are the tool points and angles of the part's `start` and `end` poses (the tool's yaw is the pose's yaw: the fingers then close across the part's local Z, which is what `gripWidth` measures); `gap` is `gripWidth`; `clearY` is the product origin's station height plus `travelHeight` (it is the grasp point's height, in the product frame).
- **A part picked from equipment and assembled** (a bearing from a parts tray, a cap from a feeder): one object named by the part's id per unit. Create it in `onStart` of the step that picks it, at its `start` pose, as a child of the station root, and record it in the cycle's set. The recipe's `carry` moves it while held. In `onPlace`, `productGroup.attach(part)`: it keeps its world position and from then on moves with the product (its position is now in the product frame, where `partPlacement` measures it), and it leaves with the product, so removing the product removes it. If the equipment shows the waiting parts (a tray of copies, named apart), hide the copy in the slot being picked when the part is created, and show it again when the spec says the slot is refilled (or at once when the tray counts as always full).
- **Screws:** `at` is the part-local seat of the screw head (vertical, driven from above). Give `queueDriveScrew` that point in the station frame. Screw meshes that appear when driven start hidden.
- **`looks`** says what a part is made of and looks like. Where it names no colour, pick the usual one for that real part and say so in your notes.
- **Acceptance criteria:** `code` criteria are checked by `npm run verify` on the running station (section 3.4). `partPlacement` measures each part as the position of the object named by its id, in the frame of the object named by the product id, against `end.at`, when the work on a unit is done (the station leaves the states only work steps use); it must be within the criterion's tolerance. `reviewer` criteria name the views and moments to judge; take them with `--review` and judge them from the pictures (add close views, section 3.4).
- **The product is yours, unless the station is in a line.** A station on its own may import only the kit, its own folder and `three`, so it builds its product, carrier and tray itself, in its own folder, from the spec's sizes and `looks`, and makes them through its ports (section 14). A station of a line takes its product from the line's `product/` folder instead (section 14.2).
- **Counters and the idle station:** count a unit (`completed`) when it has left the station, at the end of its output step: the time between two counts is the unit interval the spec checks. Before Start the station is empty and `Ready`; the first unit arrives after Start.
- **Objects the station makes and removes** (products, carriers, labels with a unit's serial): remove them with `disposeTree(object, { materials })` (section 4), which frees their geometry and the materials you list (a material made for one unit, with its texture). Never list a shared material. **Every kit helper makes a new geometry for each mesh**, so nothing the kit builds shares geometry: freeing all of it is safe. If you reuse one geometry for many meshes (a tray's spare parts, a unit's balls), mark it `geometry.userData.shared = true` and `disposeTree` leaves it.
- **Details too small to see:** a feature under about 2 mm (a 0.5 mm seat step, a 1 mm chamfer) doesn't show in any view. Draw it at 2–3 mm, or as a change of finish, and list it in your notes.
- **When the spec is wrong** (two things overlap, a size clashes with a screw), keep the spec's intent, make the smallest change that works, and list it in your notes.

## 4. Kit reference

Every export, by file. "`parent`" is the group the new object is added to; positions are station-space `[x, y, z]` unless stated.

### `Geometry.js`: shapes

| Export | Use |
|---|---|
| `group(parent, name, position?)` | New named `THREE.Group`; `parent` may be `null`. Returns the group. |
| `addMesh(parent, geometry, material, name, position?, { castShadow = true, receiveShadow = true })` | Adds a named mesh with shadows on. Returns the mesh. Like every mesh helper below, `parent` may be `null` (add the mesh yourself later). |
| `roundedBoxGeometry([w, h, d], radius = 0.01, segments = 3)` | Bevelled box geometry. The radius is clamped so thin plates stay valid. |
| `roundedBox(parent, [w, h, d], position, material, name, radius = 0.01, segments = 3)` | **The default for anything boxy**: bevelled edges catch the light. Returns the mesh. **Cost:** 588 triangles with 3 segments, 300 with 2, 108 with 1. Use 1 for small parts of a product (a printer has about a hundred boxes); a plain `box` is 12. |
| `box(parent, [w, h, d], position, material, name)` | Sharp box, for small or hidden parts (rails, ties, strips). |
| `cylinderGeometry(radius, height, { radiusBottom = radius, segments = 24, axis = 'y', openEnded = false })` | Cylinder or cone geometry along `axis` (`'x'`, `'y'` or `'z'`). Costs 4 triangles per segment (96 with 24); 8–12 segments do for small parts. |
| `cylinder(parent, radius, height, position, material, name, options?)` | Cylinder mesh; `options` as above. E.g. `cylinder(root, 0.045, 0.16, [0, 0.9, 0], materials.motor, 'Motor', { axis: 'x', segments: 20 })`. |
| `latheGeometry(profile, { segments = 24, axis = 'y' })` | A turned shape: `profile` is the outline as `[radius, y]` points, turned about the local Y axis (or `'x'`, `'z'`). For a solid one, start and end on the axis (`[[0, 0], [0.03, 0], [0.03, 0.2], [0, 0.2]]`); for a ring, a hollow sleeve or a bearing race, give the closed cross-section (repeat the first point at the end). A closed outline's faces point outward whichever way round it is listed; list an open one from bottom to top. Costs 2 × (points − 1) × segments triangles. |
| `lathe(parent, profile, position, material, name, options?)` | Mesh of `latheGeometry`: shafts with steps and chamfers, rings, caps, nozzles, ram sleeves. E.g. a 62 mm bearing's outer race: `lathe(bearing, [[0.026, -0.008], [0.031, -0.008], [0.031, 0.008], [0.026, 0.008], [0.026, -0.008]], [0, 0, 0], steel, 'Outer race')`. |
| `cylinderBetween(parent, from, to, radius, material, name, segments = 16)` | A rod from point `from` to point `to` (arrays). Struts, rods, cables. |
| `pipeRun(parent, points, radius, material, name)` | Rigid pipe through a list of points, with an elbow sphere at each bend. Returns a group. |
| `hose(parent, points, radius, material, name, { segments = 24, radialSegments = 6 })` | Flexible hose, tube or cable: one smooth tube curving through a list of points (arrays), open at both ends (end it in a fitting or a body). Costs 2 × segments × radialSegments triangles (288 by default). Feed hoses, air lines, cables. |
| `flange(parent, radius, position, material, name, axis = 'y')` | 18 mm pipe flange disc. |
| `canvasTexture(width, height, draw)` | Texture drawn by `draw(context2d, width, height)`. For screens, markings and custom labels. |
| `disposeTree(object, { materials = [] })` | Removes an object the cycle made (a unit, a carrier, a label) from its parent and frees what it alone uses: every geometry in it once (an `InstancedMesh` too), except one marked `geometry.userData.shared = true`, and the `materials` listed, with their textures. Never list kit materials. |

Anything else `three` offers is fine too (rule 1): `THREE.TorusGeometry` for a ring of balls' cage or a seal, `THREE.RingGeometry` for a flat washer face, `THREE.InstancedMesh` for many equal small pieces (a bearing's balls, a tray of screws: one mesh however many there are). Name each mesh like any other.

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
- `createBeltMaterial(color)`: a belt surface in a colour of its own, cleat lines included (the normal `belt` is too dark to tint). One per conveyor colour.
- `createLampMaterial(color)`: a lamp material that can glow; **one per lamp**. `setLamp(material, on, intensity = 1.6)` switches it.
- `textLabel({ width = 512, height = 256, background = '#ffffff', color = '#111', lines: [{ text, size = 48, y (0–1), bold = true }], border = null })`: a texture with centred lines of text, shrunk to fit. Put it on a `MeshStandardMaterial({ map })` on a box face or plane.

### `Motion.js`: easing and moves

| Export | Use |
|---|---|
| `smoother(t)` | Quintic ease 0→1, smooth start and stop; `t` is clamped. Wrap every progress you animate with it. |
| `lerpTool(from, to, t)` | Blends two tool poses `{ x, y, z, yaw }`; yaw takes the short way round. |
| `trapezoidDuration(distance, speed, ramp)` | Seconds for a conveyor move: accelerate for `ramp` s, cruise at `speed` m/s, decelerate. Keep `distance ≥ speed × ramp`. |
| `trapezoidTravel(t, distance, speed, ramp)` | Metres covered `t` s into that move (signed like `distance`). |
| `queueToolMove(cycle, robot, to, state, label, duration, status = {}, onUpdate = null)` | Queues an eased tool move from wherever the tool is when the step starts. `to` may give only some of `x, y, z, yaw`. `onUpdate(progress, pose)` runs after the tool moved (to carry something). The tool goes in a straight line, except on a robot with its own `blend` (the SCARA swings round its column). |

### `StepSequencer.js`: the timed step queue

`new StepSequencer({ plan, onStepStart })`, then `queue(state, label, duration, status = {}, { onStart, onUpdate, onEnd })`, `advance(seconds)` and `clear()`. Section 6 explains it in full. It also has `now` (its own clock, exact within a frame) and a `stretch` hook: both belong to the simulation's log player (section 14.1), never set them yourself.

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
| `createPalletConveyor({ materials, name = 'PalletConveyor', start, end, beltHeight, strandZ, strandWidth, carrierLength, stopX = null, lifts = [], returnLine = true, drive = true })` | Twin-strand belt conveyor along +X from `start` to `end`; strands at `z = ±strandZ`; belt top at `beltHeight`. `stopX` adds a stop pin and a lift-and-locate plate there; `lifts` adds lift units at those X; `returnLine` draws the return strands below. Returns `{ root, stop, locator, advance(distance) }`: `stop.set(0–1)` raises the pin, `locator.set(0–1)` raises the locate plate, and `advance(metres)` scrolls the belts and turns the pulleys. Feed `advance` the distance moved **this frame**. **The conveyor draws no carrier:** the station builds its carriers and moves them along the belt, the carrier's underside on the belt top (`beltHeight`). **Nothing moves by itself:** the cycle raises and lowers the stop pin and the locate plate with `stop.set` and `locator.set` in its steps, and lifts the located carrier by `locator.lift` (8 mm) together with `locator.set(1)` (lower it again with `locator.set(0)`). Located, the carrier's top is at `beltHeight` + carrier thickness + 8 mm: the spec's `layout.workPosition` (0.85 + 0.03 + 0.008 = 0.888 m on the printer line). |
| `createLiftUnit(materials, { beltHeight, strandZ })` | Yellow lift frame at a conveyor end: 1.32 m along X, columns at `z = ±(strandZ + 0.11)`, `beltHeight + 0.15` tall. Returns the **group** itself (not `{ root }`), named `'LiftUnit'`: rename it (`lift.name = 'InputLift'`) when the spec gives it an id. |
| `createStackLight(materials, height = 2.1)` | Red, amber and green signal tower. Returns `{ root, set(mode) }`, with mode `'run'`, `'wait'`, `'alarm'` or `'off'`. |
| `createStationSign(materials, { code, title, color = '#2c5d8f', height = 3.1 })` | Double-sided overhead sign: a 2.0 × 0.46 m panel at `height` on two posts at `x = ±0.9`. Returns `{ root }`. Put it at the back: `z = minZ + 0.45`. Keep other equipment clear of the posts. |
| `createTable(materials, { length, width, height, top = materials.stainless, name = 'Table' })` | Work table, origin at the floor in its centre. Returns `{ root, topY }`. |
| `createStatusMonitor(materials, { name = 'Monitor', size = [0.7, 0.42], height = 1.45, draw })` | Pedestal monitor facing +Z. `draw(context, width, height, data)` paints the screen. Returns `{ root, update(data) }`, which redraws only when `data` changed. |

### `ControlPanel.js`: the HMI

`createControlPanel({ materials, title, describe, stateColors = {} })`: a pedestal HMI with a live screen, buttons and an E-stop, facing +Z (about 1.4 m tall). Returns `{ root, update(status) }`. The screen shows `title`, `status.state` (coloured by `stateColors[state]`), `status.step`, then `describe(status)` → `{ rows: [[label, value], …], bar: { fraction (0–1), label } }`. Up to 6 rows fit. It redraws only when the status changed. Place it at the front, beside the walkway: `position.set(x, 0, ≈0.9)`, `rotation.y ≈ 0.3`.

### `StationBase.js`: the floor

`createStationBase({ materials, bounds: { minX, maxX, minZ, maxZ }, walkwayZ = 0.9 })`: the floor slab with yellow edge markings, a walkway line at `z = walkwayZ` and a wire-mesh guard fence along the back (`z = minZ + 0.25`, 2 m high). Returns `{ root }`. `bounds` is the station's footprint; everything else must fit inside it. The root keeps a copy in `userData.stationBounds` and the slab is marked `userData.floor`: the checks use both (section 3.4).

### `StationEnvironment.js`: reflections

`new StationEnvironment({ scene, renderer })` with `apply()` (in `show()`) and `restore()` (in `hide()`). Gives painted metal its studio reflections. With no renderer (a station inside a line) both do nothing.

### `StationController.js`: the station controller

`new StationController({ scene, renderer, cameraManager, controls, buildParts, createCycle })`: the standard station interface of section 3.1. A station's `<Name>Station.js` extends it and passes `buildParts` and `createCycle`. Builds the parts on the first `show()`, turns off shadows of see-through materials, adds the root to the scene, creates the cycle and resets it; applies and restores the `StationEnvironment`; refreshes the control panel every 0.1 s.

### `StationManifest.js`: the manifest

`defineStation(manifest)` marks the manifest; `cycleStation(station)` wraps a controller with the standard interface; `words(value)` turns `'TOTE_SWAP'` into `'TOTE SWAP'`; `manifestProblems(manifest)` lists what is wrong with a manifest (empty when fine).

### `Ports.js`: taking products in and handing them on

Every station takes the products it works on through `cycle.ports.input` and hands them on through `cycle.ports.output` (section 14). The same station then runs alone or in a line.

| Export | Use |
|---|---|
| `productHandle(root, { serial, stage, data = {}, materials = [] })` | Wraps a product's group as the product the ports pass: `{ root, serial, stage, data, dispose() }`. `dispose()` removes it with `disposeTree`, freeing the `materials` listed (ones made for this unit only). `data` carries what stations pass on about the unit (a measured value, a pass/fail). |
| `standAlonePorts({ make, waiting = 'Waiting for a product' })` | The ports of a station on its own: `input.take()` returns `make(serial)` (a new product, serials 1, 2, 3… from the last `reset()`), `output.ready()` is always true and `output.put(product)` disposes it. Also `reset()`, which the cycle calls from its own `reset()`. Create them once, in the cycle's constructor: in a line, the line replaces both ports after the station is built. |

### `LineLayout.js`: where a line's stations stand

Plain maths (no three.js objects), used by `Line.js`. Each station is given by its footprint and its two ports, in its own frame: `{ footprint: { center: [x, z], size: [x, z] }, input: { at, edge }, output: { at, edge } }`, where `at` is where a product stands as it arrives or leaves (on the belt) and `edge` is where the belt leaves the footprint.

| Export | Use |
|---|---|
| `layoutLine(stations, { template = 'straight', gap = 1.2, radius = 0.8, aisle = 1.5, turnAfter })` | Places the stations: `'straight'` end to end along +X; `'L'` with one quarter turn towards the operator side after station `turnAfter` (0-based; default: the middle); `'U'` with two, so the second leg comes back facing the first across `aisle` metres of walkway. `gap` is the belt between two stations' edges, `radius` the curve's centre line. Returns `{ stations: [{ position: [x, z], heading, box }], joins: [{ belt, travel }], bounds, problems }`: `belt` is the path from one station's output edge to the next one's input edge, `travel` the way a product goes (output `at` to input `at`), `problems` what can't work (empty when the layout is fine). |
| `LinePath` | A path of straight pieces and curves: `new LinePath(segments)`, `length`, `pointAt(s)` → `{ x, z, heading }` (clamped to the ends), `concat(...segments)`. A segment is `{ kind: 'line', from: [x, z], to: [x, z] }` or `{ kind: 'arc', center: [x, z], radius, from: heading, to: heading }`. |
| `toLine(position, heading, [x, z])` | A point of a station's frame in the line's frame, for a station at `position` turned by `heading`. |
| `LINE_TEMPLATES` | `['straight', 'L', 'U']`. |

### `LineConveyor.js`: belts between stations

`createLineConveyor({ materials, path, beltHeight, width = 0.4, name = 'LineConveyor' })`: a flat belt conveyor along a `LinePath`, straight pieces and curves, with side rails, legs and end rollers; the belt top at `beltHeight`. Returns `{ root, advance(distance) }`; `advance` scrolls the straight belts by the distance moved this frame. Products ride loose on it and turn with its curves. A station may use it for its own straight belt too: `createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [start, 0], to: [end, 0] }]), beltHeight, width })` (the example line's press does).

### `Line.js`: a whole line

| Export | Use |
|---|---|
| `ProductionLine` | `new ProductionLine({ scene, renderer, name, stations, layout, product, runSize = 8, belt = {} })`: the line built from its stations' own classes. `belt`: `{ width, speed, pitch, looks: { belt, frame } }` (`looks`: optional colours of the belts between stations). `stations`: `[{ id, name, Station, ports: { input: { at, edge }, output: { at, edge } }, footprint: { center, size } }]` in flow order; `layout`: the options of `layoutLine`; `product`: `{ create({ stage, serial }), stage }`, how the first station's products are made and at which stage; `belt`: `{ width = 0.4, speed = 0.3, pitch = 0.5, ramp = 0.3 }`, `pitch` being the belt length one product needs. It places the stations, joins them with `createLineConveyor`, and connects the ports: products released at the first station (`runSize` per run), each belt a queue (products stop `pitch` behind the one ahead; the first waits at the end until the next station takes it; a full belt holds the station before it). `problems` lists what can't be built (a bad layout, belts at different heights); `buffers` gives each belt's `{ from, to, length, capacity, travelSeconds }` for the simulation model; `status` has `state`, `step` (the latest step of any station), `released`, `runSize`, `completed`, `rejected` (each station's `rejects` counter, or `rejected` if it has none), `inProcess`, `belts` and `station1`, `station2`…; the line root's `userData.stationBounds` is the floor it covers. Interface: `show`, `hide`, `start`, `reset`, `setSpeed`, `update`, `onUpdate`. |
| `lineRuntime(line, { cameraManager, controls })` | Wraps a `ProductionLine` as the runtime a manifest's `create()` returns. Its `stationCount` gives the automatic checks a station's triangle budget for each station, and `npm run verify` on a line also checks that it finishes its whole run within `--run` seconds (`lineRun`). |
| `lineFields(stationNames)` | The status read-out of a line for the manifest's `fields`: the line's state and latest step, one row per station, the belts, units in process, completed and rejected. |
| `LINE_STATES` | `IDLE`, `RUNNING`, `FINISHED` (every unit of the run has left the line or was rejected). |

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
| `blend(from, to, t)` | SCARA only: the pose a fraction `t` of the way between two tool poses, as its joints would move it. `queueToolMove` uses it; you don't call it. |

- **The tool point is the centre between the fingertips, at their lower end.** The fingers rise from it (`fingerLength` up, 0.12 m by default) to the gripper body, so the tool point is the lowest point of the gripper. To grip a part by its middle, put the tool point at the part's centre.
- **The fingers close along the tool's local Z.** At `yaw = 0` they close along station Z, so the grip gap is the part's size along Z. Turn the tool with `yaw` to grip across another direction.
- **The gripper's size**, for clearances (the same gripper on every kit robot): each finger is 12 mm thick (across the gap) and 40 mm wide (along the tool's X). With a gap `g`, the fingers' inner faces are at ±`g`/2 and their outer faces at ±(`g`/2 + 0.012) from the tool point; a 4 mm rubber pad on each fingertip stands into the gap, so it presses a little into a part gripped at its exact width (that reads as a firm grip), so **an open gripper is `openGap` + 24 mm wide** across its fingers. Picking a part from among others (a slot in a tray, a row on a nest), the open fingers must clear the neighbours: `openGap`/2 + 0.012 < pitch − the neighbour's half-width. Above the fingers, a rail `maxGap` + 50 mm long sits `fingerLength` above the tool point, and the body (90 mm along X, 50 mm high) above that.
- **SCARA reach:** a target outside the ring sets `state.reachable = false` and the arm stops at the edge. Check `reachable` for every target. Keep the tool between `armHeight − 0.72` and `armHeight − 0.18` m above the robot's base (0.73–1.27 m with the default `armHeight`), so the quill stays in its housing.
- **Gantry range:** `gantry.range` holds `{ x, z, y }`. X and Z stop at the ends of their travel (the range ±5 cm) and the tool falls short. `state.reachable` turns false for a target outside X ± 5 cm, Z ± 5 cm, or a height outside `minToolY` to `beamY − 0.1`.
- **Six-axis arm reach** (default sizes, tool pointing straight down; distance from the base axis on the floor plan, measured on a 10 cm grid: keep 5 cm inside these edges):

  | Tool height | Reach |
  |---|---|
  | 0.1–0.8 m | 0.5–1.5 m |
  | 0.9–1.0 m | 0.5–1.4 m |
  | 1.1–1.2 m | 0.5–1.3 m |
  | 1.3 m | 0.5–1.2 m |
  | 1.4 m | 0.5–1.1 m |
  | 1.5 m | 0.5–0.9 m |
  | above 1.5 m | out of reach |

  Closer than 0.5 m the solver reaches many targets, but the arm would hit its own base (section 12). Behind the base it is stopped by A1's ±170°. Every target on the way counts, **including the travel height `clearY`**: a slot that is reachable at the bottom can be out of reach at `clearY` above it. A target out of reach sets `state.reachable = false` and the arm stops as close as it gets.
- **Six-axis arm extras:** `arm.joints()` gives the joint values in degrees (`{ a1, …, a6 }`) for a panel or a status read-out. `arm.rig` is its Rig (`src/motion/Rig.js`): read it, don't set joints through it.
- **Six-axis arm jumps:** `state.jumps` counts the moves where a joint turned far more than the tool moved (a flip to another configuration), and `state.lastJump` says which joint, how far and where. The `jump` check fails on any. A move longer than 0.5 m in one call (a reset, a first pose) is a **placement**: it is solved from the arm's starting pose, never counts as a jump, and the same target always gives the same pose.
- **Gantry screwdriver** (`screwdriver: true`): `gantry.screwdriver` has `offset` (a Vector3 from the tool point to the bit, in tool space), `tipY(extend)`, `set(extend 0–1, spin)` and `showScrew(visible)`. Use it through `queueDriveScrew`. **Its size**, for clearances: the bit is 0.13 m from the tool point along the tool's +X (`offset`); its tip is 0.02 m above the tool point retracted and 0.03 m below it extended (`tipY(extend) = 0.02 − 0.05 × extend`); the blue spindle motor (radius 0.012 m) spans 0.14–0.26 m above the tool point with the default fingers. **Its screw feed is drawn whole:** a 4 mm tube (`'Screw feed tube'`) leaves an angled inlet on the nose, rises up to 0.04 m outboard of the spindle (+X), arches over its top (up to about 0.32 m above the tool point) and enters the rotary union on the wrist motor; from there `'Ram feed tube'` runs up the ram's +X face into the carriage, and the bridge's energy chain stands for the rest. Don't add your own tube to the tool. Your station's own screw supply (feeder bowls, a presenter) runs its hoses (`hose`) up to the gantry's frame (a post or a rail beam), not to the moving tool, and never ends them in mid-air. The kit names the tool groups `'Gripper'` and `'Screwdriver'`.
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
- **Create objects in `onStart`** of the step where they appear (not in `plan()`), and remove them in the step where they disappear. The one call in `plan()` that may make an object is `ports.input.take()` (section 14): the product it returns joins the scene in the first step of its work. Keep every object the cycle creates in a set, and remove them all in `reset()`. Remove each with `disposeTree` (section 4): it frees the geometry, never a shared material.
- **A machine cycle ends with a zero-length marker step** whose `onEnd` counts the cycle (`status.cycles += 1`).
- `reset()` stops, clears the queue, removes created objects, puts every machine to its home pose and rebuilds the full status.

## 7. Motion recipes (`PickPlace.js`)

### `queuePickPlace(cycle, options)`

Queues: clear up → approach → descend → grip → lift → transfer → (insert) → place → release. **How it ends:** the gripper is open at `openGap` (its LED off, `status.gripper` left at `'OPENING'` until your next step sets it), and the tool is still at the place point with the open fingers round the part. The robot does **not** return home: queue that yourself, **rising first**. A straight move from the place point to home drags the open fingers sideways through the part just placed. Queue a short rise straight up to `clearY` (`queueToolMove(cycle, robot, { y: clearY }, state, 'Gripper rising', timing.lift, { gripper: 'OPEN' })`), then the move home (`timing.home`). When the spec gives one step for the retreat, split its duration between the two moves and give both the step's name.

| Option | Meaning |
|---|---|
| `robot` | Any robot with the interface of section 5. |
| `state`, `name` | Process state for all its steps; the part's name for the step labels, used as given (no case change). The labels are, in order: `Gripper clearing up`, `Moving to <name>`, `Descending to <name>`, `Gripping <name>`, `Lifting <name>`, `Transferring <name>`, (with `insert`: `Lowering <name>`, `Sliding <name> into place`; without: `Placing <name>`), `Releasing <name>`. A spec's build-order criterion looks for `Placing <name>` (or `Sliding <name> into place`). |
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

Needs a gantry built with `screwdriver: true`. `point` is the station-space seat of the screw head. Queues: feed the screw and travel over the hole (never lower than the tool already is) → lower → drive (the bit turns 8 times) → "torque OK" and retract. The step labels are `Screw fed · <label>`, `Screwdriver down · <label>`, `Driving screw · <label>`, `Torque OK · <label>`. **The travel rises only a little:** during its first third it rises to 6 cm above the screw seat, or stays at the current height if that is higher; it never goes lower. Right after a place, the tool is usually already higher than that, so the open gripper moves sideways at the part's height. If it would sweep through the part just placed (or anything else), queue a `queueToolMove` up first. **`centerX`** is the station-space x of the product's centre: the wrist turns so the gripper stays on the side of the screw away from it, outside the product. `timing` defaults to `{ travel: 0.35, lower: 0.18, drive: 0.4, retract: 0.15 }`. The wrist turns so the gripper stays on the outboard side of `centerX`. `onDriven()` runs when the screw is home. Sets `status.screwdriver` to `FEEDING, POSITIONING, RUNNING, TORQUE OK`.

### `queueToolMove` (in `Motion.js`)

For every other move: home, park, wait positions, carrying something with `onUpdate(progress, pose)`.

## 8. Kinematics

- **Cartesian gantry:** each axis moves directly, so there is no calculation: `setTool` places the bridge, carriage, ram and wrist.
- **SCARA:** two-link inverse kinematics in the XZ plane by the law of cosines (elbow right-handed), done inside `setTool`. `state.reachable` reports targets outside the ring. Its moves swing round the column, as a real SCARA's joint moves do: the distance from the column and the turn angle change evenly (`blend`), so a move between two points on the ring never crosses the robot's own axis.
- **Six-axis arm (`createSixAxisArm`):** built in code, its six joints described in the Rig format (`src/motion/Rig.js`) and moved by the project's IK solver (`solveReach` in `src/motion/InverseKinematics.js`; tested in plan step 7). Each `setTool` solves from the arm's current pose, so a smooth move gives a smooth arm motion; about 1–2 ms per call. It holds the tool straight down, turns A6 for `yaw`, and keeps one configuration: **elbow up and wrist not flipped**. Don't write your own solver for it, and don't import from `src/motion/` (rule 1): use the kit arm.
- **Choosing a robot:** a gantry for work spread over a rectangle beneath a frame, a SCARA for fast moves within a ring at one working height, the six-axis arm for reaching round itself (conveyor to a table beside it, a pallet, a machine door) and over larger height differences.

## 9. SimPy link

**Not built yet** (plan step 11). For now a station times itself from its definition's timings. When the event-log player exists, this section will describe the log format and how a station plays events instead of timing itself.

## 10. The quality bar

- **Real proportions:** use real-world sizes. Typical heights: conveyor belt 0.85–0.95 m, work table 0.75–0.9 m, control panel ≈ 1.4 m, guard fence 2 m, station sign ≈ 3.1 m. A person is 1.75 m.
- **Level of detail like the existing stations:** a machine is several named parts (base, body, motor, guards, fittings), not one box. Add the small things real machines have: feet, motors on drives, cables and hoses (`hose`, `pipeRun`, `cylinderBetween`), every hose and cable ending at something (a fitting, a machine, a frame), never in mid-air, labels (`textLabel`), lamps.
- **Bevels:** `roundedBox` for anything visible and boxy (radius 3–10 mm on small parts, up to 40 mm on robot links). `box` only for small, thin or hidden parts.
- **Cylinder segments:** 20–28 for large visible round parts, 12–16 for small ones, 6–8 for tiny ones and hex shapes.
- **Shadows:** on by default (`addMesh`). Transparent materials cast none: the controller's `build()` switches them off, as in the example.
- **No z-fighting:** two surfaces less than ~1 mm apart flicker as the camera moves. Draw text into the texture of one box instead of a plane floating in front of another, and keep stickers at least a few millimetres off their surface.
- **Budget:** at most **150,000 triangles and 1,200 meshes** per station, counted at the busiest moment of the run: the products, cartons and anything else the cycle makes count too, hidden or not (the test enforces it). Aim for 30,000–90,000 triangles. Remove what will never be seen again instead of hiding it. For reference, the hand-written printer stations peak at 56,000 (ST4) to 103,000 (ST1) triangles and 399 to 871 meshes.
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
- **A SCARA can't reach the middle of its ring either:** nothing closer to its axis than `|l1 − l2|` (5 cm with the default links). Moves made with `queueToolMove` or the recipes swing round the column, so they never pass through it; a target you give `setTool` yourself still must not be inside it. Because moves swing, a move between two points on opposite sides of the robot sweeps round it: keep the space round the robot at the travel height clear.
- A gantry target outside its range stops at the end of the travel: the checks report it.
- **A six-axis arm's straight move that passes close to its base axis spins A1 very fast**, as the tool sweeps past the axis (the same problem as the SCARA's dead zone). Keep moves at least 0.5 m from the base axis, or add a waypoint round it.
- **A six-axis arm target can be in reach at the bottom and out of reach at `clearY`**: the reach shrinks with height (section 5). Check the far slots at travel height. (Found in EX2: the far corner of the tray at `clearY` = 1.15 m.)
- **The six-axis arm doesn't avoid collisions**, not even with its own base. Keep targets at least 0.5 m from the base axis, and keep everything it swings past lower than the tool's travel height.
- The gripper closes along the tool's local Z: at `yaw = 0` the grip gap is the part's size along Z.
- `clearY` must clear obstacles with the part hanging below the tool, not just the tool point.
- After `queuePickPlace` the open fingers are still round the placed part: rise straight up before moving home (section 7). (Found in the second end-to-end test, 2026-12-12; `queueDriveScrew` has the same rule.)
- A conveyor move shorter than `speed × ramp` has no clean trapezoid profile; lower the ramp for short moves.
- `conveyor.advance()` takes the distance moved **this frame**, not the total.
- `createLiftUnit` returns the group itself; the other equipment builders return `{ root, … }`.
- `plan()` that queues nothing idles; queue a short hold step while waiting.
- Positions are relative to the station root. Don't assume it sits at the world origin.
- **Found in the pilot (2026-12-10, ST2 rebuilt from its spec):**
  - The screwdriver's spindle stands right above the bit: a screw close to a tall part (an upright's foot) puts the spindle into that part. Keep such screws at least the spindle's radius (12 mm) plus a few millimetres from the part's face. Check the clearance with the sizes in section 5. (The spindle was 22 mm in radius until the pilot showed ST2's upright screws couldn't clear it.)
  - `queueDriveScrew` rises only to 6 cm above the seat: after a place, the open gripper slides along the part just placed unless you move up first (section 7).
  - A table or bench placed from a spec position can run into a gantry post (posts stand 0.3 m outside the X range and 0.32 m outside the Z range), the sign's posts (`x = ±0.9`) or the rear fence (`z = minZ + 0.25`). Check each piece of equipment against them.
  - Two verify runs at once time out. Run one at a time (section 3.4).
- **Found in the end-to-end test (2026-12-12, the bearing press built from a written spec):**
  - An open gripper is 24 mm wider than its gap (section 5): opened to 0.1 m over a tray with 0.08 m slots, its fingers came down on the next bearing. Check `openGap` against the pitch.
  - A custom machine described piece by piece can overlap itself: a column's base plate is wider than the column (the press's oil tank stood on one). Check each piece's position and size against the others, and move the smaller one.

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
import { productHandle, standAlonePorts } from '../../kit/Ports.js';
import { createPart } from './PickDemoEquipment.js';
import { PICK_DEMO, PICK_STATES } from './PickDemoDefinition.js';

/**
 * The station's process. `plan()` is called whenever the step queue runs dry and queues one
 * machine cycle (or a tote swap). Every visible change happens inside a step's callbacks, so
 * the cycle looks the same at 1× and 10× speed. Parts come in through the input port and a full
 * tote hands its parts on through the output port (kit Ports.js): alone, the input makes a new
 * part and the output removes what it gets.
 */
export class PickDemoCycle {
  constructor({ parts, onUpdate, definition = PICK_DEMO }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.ports = standAlonePorts({ make: (serial) => productHandle(createPart(this.parts.materials, this.definition.part.size, serial), { serial, stage: 'loose' }) });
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
    this.items.forEach((part) => part.dispose());
    this.items.clear();
    this.ports.reset();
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

  plan() {
    if (this.status.inTote >= this.status.toteSize) this.planToteSwap();
    else this.planPart();
  }

  planPart() {
    const { part: partDef, conveyor: belt, grip, clearY, timing, scara: scaraDef } = this.definition;
    const { scara, tote, root } = this.parts;
    const product = this.ports.input.take();
    const { serial } = product;
    const slot = this.status.inTote;
    const partY = belt.beltHeight + partDef.size[1] / 2;

    let part = null;
    const distance = partDef.pickX - partDef.spawnX;
    const duration = trapezoidDuration(distance, belt.speed, belt.ramp);
    this.queue(PICK_STATES.INFEED, `Part ${serial} to pick point`, duration, { conveyor: 'RUNNING' }, {
      onStart: () => {
        part = product.root;
        part.position.set(partDef.spawnX, partY, 0);
        root.add(part);
        this.items.add(product);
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
    // The open fingers are still round the part: rise straight up before moving across.
    queueToolMove(this, scara, { y: clearY }, PICK_STATES.PICKING, 'SCARA rising', timing.lift, { robot: 'RISE', gripper: 'OPEN' });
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
          // The full tote's parts are handed on (alone, the output port removes them).
          this.items.forEach((part) => {
            if (part.root.parent !== tote.root) return;
            this.items.delete(part);
            this.ports.output.put(part);
          });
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
import { StationController } from '../../kit/StationController.js';
import { buildPickDemo } from './PickDemoEquipment.js';
import { PickDemoCycle } from './PickDemoCycle.js';

/**
 * The station controller. The kit's StationController gives the standard station interface
 * (show / hide / startCycle / resetCycle / setCycleSpeed / update / setCycleUpdateHandler);
 * the station only says how to build its parts and its cycle.
 */
export class PickDemoStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildPickDemo(),
      createCycle: (parts, onUpdate) => new PickDemoCycle({ parts, onUpdate }),
    });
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

## 14. A station in a line

A line is several stations joined by belts, with one product passing through all of them (D36, D40). **You never write the line:** the kit's `ProductionLine` (section 4, `Line.js`) places the stations, builds the belts between them and passes the products along. What you write is a station that takes its products in and hands them on through its **ports**, which every station does whether it is in a line or not.

### 14.1 Ports, in every station

The cycle keeps `this.ports`, made once in its constructor with `standAlonePorts({ make })`, and goes through it for every product:

- **In:** `plan()` asks `this.ports.input.take()` for the next product. `null` means none is there yet: queue a short wait step (≈ 0.5 s, state `WAITING`, label `this.ports.input.waiting`) and return; `plan()` asks again after it. A product comes as `{ root, serial, stage, data, dispose() }`. In the first step of its work, attach it to the station at the input point: `root.attach(product.root)`, `product.root.position.set(...inputAt)`, `product.root.rotation.set(0, 0, 0)`, and add it to the cycle's set.
- **Out:** when the work is done and the product stands at the output point, keep it as finished. Next time `plan()` runs, hand it on first: if `this.ports.output.ready()` is false, queue a short hold step (state `HOLDING`) and return; otherwise a zero-length step whose `onEnd` removes it from the cycle's set, calls `this.ports.output.put(product)` and counts it (`completed`). **After `put` the product is no longer yours:** never move or dispose it again.
- **Rejects:** a product your station keeps back (a reject bin, a scrap chute) never reaches `put`. Count it in `this.status.rejects`, and dispose it once it is out of sight (`product.dispose()`). The line adds up every station's `rejects`: a product neither put nor counted stays "in process", and the line's run never finishes.
- **Who decides a reject:** when `product.data.reject` is a boolean, follow it: `true` takes the reject path, `false` the good path. A line playing a SimPy run sets it on every product before your station takes it, so the 3D line rejects exactly the units the simulation did. Only when it is not set does your station use its own rule (a share of the serials, a measured value). Decide once, when the product is taken.
- **The simulation drives your steps from outside** (`src/sim/`): when a line plays a SimPy run, the kit stretches your steps so each phase ends when the log says, holds your ports until the log's time, and during a breakdown pauses your sequencer, sets `status.state` to `DOWN` and the stack light to `alarm`. Nothing to write for it: keep every motion a function of the step's progress, queue the steps of a product's work together when you take it, and give each step the state its spec step has (the state tells the kit the step's phase).
- **`reset()`** disposes the products still in the station (`product.dispose()`), forgets the finished one and calls `this.ports.reset?.()`.
- **Alone**, `standAlonePorts` makes a new product for every `take()` (with `make(serial)`) and disposes every product it is given: the station looks as it always did. **In a line**, the line replaces both ports after building the station.

**The ports' points come from the spec:** `layout.ports.input.at` and `layout.ports.output.at` (on the belt), `…edge` (where the belt leaves the footprint). The line lays the stations out from those numbers and the footprint, so build them exactly: the belt runs along `z = 0` from the input edge to the output edge, at the spec's belt height, and a product's origin sits on the belt (its underside's middle, unless the spec's product frame says otherwise).

### 14.2 The line's product

In a line, the product is written once, in the line's `product/` folder (`src/station/generated/<line>/product/index.js`), before the stations. **A station of a line imports its product from `../product/index.js` and builds no product of its own** (the one exception to hard rule 1). You see that folder but can't change it. If the product lacks something your station needs (a part's name, a stage), say so in your notes instead of copying it. Its file exports at least `createProduct({ stage, serial })`, the stages in order, and what changes a product from one stage to the next; its `PRODUCT.md` lists the rest. A station in a line:

- makes its stand-alone products with the line's `createProduct({ stage: <the stage it takes>, serial })`;
- leaves each product at the stage it gives (the spec's `products[].arrives.stage` and `leaves.stage`);
- works on the product's parts by their names, as the product file gives them.

**`PRODUCT.md`** sits beside `index.js` and is what you read instead of the product's code: what the product is and its frame, the names of its parts, a `## Stages` list (one item per stage, in order, starting `` - `stage`: ``) and a `## Exports` list (one item per export of `index.js`, starting `` - `name` ``). A test keeps both lists equal to the code (`src/station/product.test.js`), and the stages equal to the line spec's. The example line's is `src/station/examples/line-demo/product/PRODUCT.md`.

### 14.3 The example line

`src/station/examples/line-demo/` ("EX4 · Example Line (L)" in the app's menu, "EX3 · Puck Press (alone)" for one station) is a small line in this layout: `product/index.js` (a tray with three pockets), `press/` (one station, a puck press, used three times with different numbers), and `line/manifest.js`. Its product and its press's cycle, exactly as they are in the repository:

### `product/index.js`

```js
// src/station/examples/line-demo/product/index.js
import * as THREE from 'three';
import { cylinder, group, roundedBox } from '../../../kit/Geometry.js';
import { productHandle } from '../../../kit/Ports.js';

/**
 * The line's product (D36): a tray with three pockets. Each press of the line drops one puck
 * into its pocket, so the stages are 'empty', 'one', 'two', 'three'. Product only: no machines,
 * no motion. Every station of the line imports this file and nothing else from outside the kit.
 *
 * Product frame: the origin is the middle of the tray's underside, on the belt. +X is the flow
 * direction, as at every station.
 */
export const STAGES = Object.freeze(['empty', 'one', 'two', 'three']);
export const TRAY = Object.freeze({ size: [0.3, 0.03, 0.2], pocketX: [-0.09, 0, 0.09], puck: { radius: 0.032, height: 0.022 } });
export const PUCK_COLORS = Object.freeze([0xd94f3d, 0xf2b632, 0x3b7dd8]);

// One set of materials for every tray of the line (shared: never disposed with a unit).
let shared = null;
function materials() {
  shared ??= {
    tray: new THREE.MeshStandardMaterial({ color: 0x2b2f33, metalness: 0.05, roughness: 0.7 }),
    pocket: new THREE.MeshStandardMaterial({ color: 0x15181b, metalness: 0, roughness: 0.9 }),
    pucks: PUCK_COLORS.map((color) => new THREE.MeshStandardMaterial({ color, metalness: 0.1, roughness: 0.45 })),
  };
  return shared;
}

/** A puck on its own (a press holds one before it drops it). */
export function createPuck(index, name = `Puck ${index + 1}`) {
  const { radius, height } = TRAY.puck;
  return cylinder(null, radius, height, [0, 0, 0], materials().pucks[index], name, { segments: 20 });
}

/** The pocket's centre in the product frame, where a puck's centre sits when it is in. */
export function pocketPoint(index) {
  return new THREE.Vector3(TRAY.pocketX[index], TRAY.size[1] - 0.006 + TRAY.puck.height / 2, 0);
}

/** Shows the pucks a tray has at `stage`. */
export function setStage(product, stage) {
  const count = STAGES.indexOf(stage);
  product.root.children.filter((child) => child.name.startsWith('Puck ')).forEach((puck, index) => { puck.visible = index < count; });
  product.stage = stage;
}

/** A new tray at `stage`, numbered `serial`: { root, serial, stage, data, dispose() } (Ports.js). */
export function createProduct({ stage = 'empty', serial }) {
  const m = materials();
  const root = group(null, 'Tray');
  roundedBox(root, TRAY.size, [0, TRAY.size[1] / 2, 0], m.tray, 'Tray body', 0.006, 1);
  TRAY.pocketX.forEach((x, index) => {
    cylinder(root, TRAY.puck.radius + 0.004, 0.002, [x, TRAY.size[1] + 0.0005, 0], m.pocket, `Pocket ${index + 1}`, { segments: 20 });
    const puck = createPuck(index);
    puck.position.copy(pocketPoint(index));
    root.add(puck);
  });
  const product = productHandle(root, { serial, stage });
  setStage(product, stage);
  return product;
}
```

### `press/PuckPressCycle.js`

```js
// src/station/examples/line-demo/press/PuckPressCycle.js
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct, pocketPoint, setStage, TRAY } from '../product/index.js';
import { PRESS_STATES } from './PuckPressDefinition.js';

/**
 * The press's process, written around its ports (kit Ports.js): `plan()` first hands on a
 * finished tray (or holds while the next place is full), then takes the next tray (or waits while
 * none is there), and queues its work. Alone, the ports make a new tray at the stage this press
 * takes and remove the finished one; in a line, the line connects them to its belts.
 */
export class PuckPressCycle {
  constructor({ parts, onUpdate, definition }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.finished = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: definition.takes, serial }) });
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

  queue(state, label, duration, status = {}, callbacks = {}) {
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  start() {
    this.running = true;
    this.emit();
  }

  reset() {
    this.running = false;
    this.sequencer.clear();
    // Trays still in the station go; a tray already handed on belongs to the line.
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    this.ports.reset?.();
    this.parts.ram.position.y = this.definition.ram.up;
    this.parts.puck.visible = true;
    this.status = {
      state: PRESS_STATES.IDLE,
      step: 'Ready',
      unit: '—',
      belt: 'STOPPED',
      ram: 'UP',
      completed: 0,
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
    const waiting = this.status.state === PRESS_STATES.WAITING || this.status.state === PRESS_STATES.HOLDING;
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  plan() {
    if (this.finished) {
      this.planHandOn();
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(PRESS_STATES.WAITING, this.ports.input.waiting, this.definition.timing.wait, { belt: 'STOPPED' });
      return;
    }
    this.planTray(product);
  }

  /** Hands the finished tray on, or holds it at the output point while the next place is full. */
  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(PRESS_STATES.HOLDING, 'Holding: the next belt is full', this.definition.timing.wait, { belt: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(PRESS_STATES.OUTFEED, `Tray ${product.serial} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
      },
    });
  }

  planTray(product) {
    const { belt, ports, ram, timing, pocket, gives } = this.definition;
    const { root, conveyor } = this.parts;
    // The tray stops with its pocket under the ram.
    const stopX = ram.x - TRAY.pocketX[pocket];
    const ride = (from, to, state, label) => {
      const distance = to - from;
      const duration = trapezoidDuration(distance, belt.speed, belt.ramp);
      this.queue(state, label, duration, { belt: 'RUNNING', unit: `T-${String(product.serial).padStart(3, '0')}` }, {
        onUpdate: (progress, previous) => {
          const now = trapezoidTravel(progress * duration, distance, belt.speed, belt.ramp);
          const before = trapezoidTravel(previous * duration, distance, belt.speed, belt.ramp);
          product.root.position.x = from + now;
          conveyor.advance(now - before);
        },
      });
    };

    // In: the tray joins the station at its input point, in the station's frame.
    this.queue(PRESS_STATES.INFEED, `Tray ${product.serial} in`, 0, {}, {
      onEnd: () => {
        root.attach(product.root);
        product.root.position.set(...ports.input.at);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
    });
    ride(ports.input.at[0], stopX, PRESS_STATES.INFEED, `Tray ${product.serial} to the press`);

    // The ram comes down with the puck, lets go, and goes back up.
    const down = belt.height + pocketPoint(pocket).y + TRAY.puck.height / 2;
    const moveRam = (from, to, label, duration, status) => this.queue(PRESS_STATES.PRESSING, label, duration, { belt: 'STOPPED', ...status }, {
      onUpdate: (progress) => { this.parts.ram.position.y = from + (to - from) * smoother(progress); },
    });
    moveRam(ram.up, down, 'Ram down', timing.down, { ram: 'DOWN' });
    this.queue(PRESS_STATES.PRESSING, 'Puck in', timing.drop, {}, {
      onEnd: () => {
        this.parts.puck.visible = false;
        setStage(product, gives);
      },
    });
    moveRam(down, ram.up, 'Ram up', timing.up, { ram: 'UP' });
    this.queue(PRESS_STATES.PRESSING, 'Next puck loaded', 0, {}, { onEnd: () => { this.parts.puck.visible = true; } });

    // Out: to the output point, where it waits to be handed on.
    ride(stopX, ports.output.at[0], PRESS_STATES.OUTFEED, `Tray ${product.serial} to the output`);
    this.queue(PRESS_STATES.OUTFEED, `Tray ${product.serial} at the output`, 0, {}, { onEnd: () => { this.finished = product; } });
  }
}
```

The line's manifest is all a line needs besides its stations and its product. **For a generated line the program writes it** from the line spec; it is shown so that you know how your station is used:

```js
// src/station/examples/line-demo/line/manifest.js
import { defineStation } from '../../../kit/StationManifest.js';
import { lineFields } from '../../../kit/Line.js';

// The handbook's example line (D40): three puck presses in an L, joined by the kit's belts. A
// generated line's manifest looks the same: the program writes it from the line spec.
const STATIONS = ['P1 Red puck press', 'P2 Yellow puck press', 'P3 Blue puck press'];

export default defineStation({
  id: 'line-demo',
  name: 'EX4 · Example Line (L)',
  type: 'Handbook example: three stations joined into one line by the kit',
  description: 'Trays pass through three puck presses, each dropping one puck, on belts the kit lays out in an L. A full belt holds the press before it; an empty one keeps the next press waiting.',
  async create({ scene, renderer, cameraManager, controls }) {
    const [{ ProductionLine, lineRuntime }, { puckPress }, { PUCK_PRESSES }, product] = await Promise.all([
      import('../../../kit/Line.js'),
      import('../press/PuckPressStation.js'),
      import('../press/PuckPressDefinition.js'),
      import('../product/index.js'),
    ]);
    const line = new ProductionLine({
      scene,
      renderer,
      name: 'Example line',
      stations: PUCK_PRESSES.map((definition, index) => ({
        id: definition.code,
        name: STATIONS[index],
        Station: puckPress(definition),
        ports: definition.ports,
        footprint: { center: [0, (definition.bounds.minZ + definition.bounds.maxZ) / 2], size: [definition.bounds.maxX - definition.bounds.minX, definition.bounds.maxZ - definition.bounds.minZ] },
      })),
      layout: { template: 'L', gap: 1.4, radius: 0.8, aisle: 1.5 },
      product: { create: product.createProduct, stage: product.STAGES[0] },
      runSize: 6,
      belt: { width: 0.34, speed: 0.3, pitch: 0.42 },
    });
    return lineRuntime(line, { cameraManager, controls });
  },
  fields: lineFields(STATIONS),
});
```
