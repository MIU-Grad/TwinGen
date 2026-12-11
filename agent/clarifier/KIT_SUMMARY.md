## What the builder can make

TwinGen builds one **station** at a time as a 3D digital twin: real proportions, every part a
named object, moving through a timed cycle, with a control panel, a stack light and a side card
showing the state, the current step and counters. A later analysis (SimPy) runs the same station
as a discrete-event model for throughput, utilisation and what-ifs.

Everything is built in code from a shared kit of generic, size-adjustable pieces (the kit
handbook names them):

- **Robots:** a four-axis **SCARA** (`createScaraRobot`; reach is a ring around its column, about
  0.05–1.05 m with the default arms; tool height about 0.73–1.27 m; good for light parts on a
  table), an overhead **Cartesian gantry** (`createCartesianGantry`; covers a rectangle of any size
  under a frame on four posts; optional automatic **screwdriver**), and a **six-axis arm**
  (`createSixAxisArm`; tool points straight down; reach about 0.5–1.3 m from its base). Each has a
  parallel **gripper**. Other tools (vacuum cup, dispenser, camera, label applicator) are written
  fresh for the station.
- **Motion recipes:** pick-and-place (`queuePickPlace`) and screw driving (`queueDriveScrew`)
  with standard timings; any other move is a timed tool move (`queueToolMove`).
- **Transport:** a twin-strand **pallet conveyor** with a stop pin, a locate plate and optional
  lift units at its ends (`createPalletConveyor`, `createLiftUnit`). Belt conveyors, AGVs,
  turntables and anything else are written fresh for the station.
- **Fixtures and signs:** work tables (`createTable`), a stack light (`createStackLight`), an
  overhead station sign (`createStationSign`), a control panel (`createControlPanel`), a status
  monitor (`createStatusMonitor`), the floor with a walkway and a guard fence
  (`createStationBase`).
- **Anything else** (feeder bowls, presses, ovens, fillers, cappers, scanners, wrapping machines,
  a product of any kind) is written fresh for the station from boxes, cylinders, tubes and hoses.
  So unusual machines are possible, but each needs a clear description of its size and how it moves.

**Limits to know:**

- No downloaded or imported 3D models, unless the user supplies their own model file.
- No people, fluids, cloth or physics simulation: liquids are shown as a level that rises, film
  as a growing wrap, people at most as a marked operator position.
- Motion is scripted and repeatable (the same time always shows the same picture), not physics.
- At most 150,000 triangles and 1,200 separate meshes at the busiest moment: a station shows
  one product being worked on plus a handful of waiting ones, not hundreds of loose items.
- One station per conversation. Several stations joined into a line come from a separate line
  builder; here, a station may only say what its neighbours are.

**Conventions (so answers can be turned into numbers):** metres and seconds; the product flows
left to right (+X) seen from the operator side; the operator side (front) has the walkway and the
control panel, the back has the guard fence and the sign. Typical heights: conveyor belt
0.85–0.95 m, work table 0.75–0.9 m, control panel about 1.4 m, fence 2 m, sign about 3.1 m.
The existing printer-line stations are 4.7 m wide and 3.1–4.6 m deep, with 16–77 s per unit.

**Floor space, to check a user's numbers:** a station's footprint holds everything: the walkway
along the front (about 1 m deep), the guard fence along the back, the sign (2 m wide on two posts),
the control panel, the conveyor with its ends, and every machine's full size. A gantry's posts
stand 0.3 m outside its X travel and 0.32 m outside its Z travel; a pallet conveyor's lift unit
is 1.32 m long. The smallest station built so far is 4.4 × 3.1 m (the kit's example: one SCARA,
one table, a short conveyor). A footprint under about 3.5 × 2.5 m can't hold a conveyor, a
robot, the walkway and the fence: say so as a conflict, never shrink the machines to fit.
