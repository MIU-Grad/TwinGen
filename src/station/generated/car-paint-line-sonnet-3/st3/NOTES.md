# ST3 · Curing oven and inspection — notes

## 1. What I built
- `OvenInspectionDefinition.js`: numbers (ports, timings, gantry, travel recipe) and state names.
- `OvenInspectionEquipment.js`: floor, sign, skid conveyor (stop pin + locator at x=0), the custom `OvenTunnel` (walls, glass band, 9 glowing elements, roof gear, temperature display), `CameraGantry` with a `Camera` (housing, lens, light sheet) on its tool, `ResultLight`, control panel, stack light.
- `OvenInspectionCycle.js`: the spec's steps in order (60 s/unit), written around `standAlonePorts`. Every 10th serial fails (red light only; the body goes on, no reject).
- `OvenInspectionStation.js`: class `OvenInspectionStation extends StationController`. `manifest.js`: no `line` field.

## 2. Handbook and product gaps
- Opened outside my folder: `kit/Motion.js`, `kit/Robots.js`, `kit/Equipment.js`, `kit/Materials.js`, `kit/StationController.js` (to confirm exact APIs: trapezoid formulas, gantry tool group, conveyor root position, lamp helpers), `examples/pick-demo/*` (station/manifest pattern), `line/manifest.js` (to learn the class name/file the program imports: `OvenInspectionStation.js`).
- Guessed: the product's origin is on the skid's top, so I put its root at port y + 0.15 (the handbook 14.1 says to use the port `at` as is, which would sink the skid by 0.15 m). Lifting by locator.lift gives 1.058.
- The handbook doesn't say `queueToolMove` has no onStart; I toggle the light sheet from its onUpdate.
- The camera replaces the gripper: I hide the kit `Gripper` (still in the scene) and add `Camera` to the tool. A kit gantry without a gripper would be cleaner.
- Fail rule (every 10th serial) is my choice; the spec gives only the 90/10 share.
- The oven-temperature status is 20 until Start, then 180.
- Handbook gap: `src/station/registry.js` globs every manifest, and `line/manifest.js` statically imports `../st1/PretreatmentStation.js` and `../st2/PaintBoothStation.js`. In this run those folders don't exist, so Vite answers 500 for the registry and the app never opens ANY station. The verify tool waited 300 s and timed out ("could not be checked"). I can't write outside my folder, so I couldn't fix it. A line manifest should only exist once all its stations do, or the registry should tolerate a failing manifest.

## 3. Last check results
- `npx eslint` on my folder: clean.
- `npm run verify`: NOT RUN to completion (3 attempts, all blocked by the registry 500 above). No check, `code` criterion or screenshot is confirmed. `--review` was not run, so I give no verdict on the four `reviewer` criteria.
- The five files parse with esbuild, and Vite serves each of them with HTTP 200.
- Unchecked risks: the `outside` check (the 4.7 m skid overhangs x = 2.1 by ~0.25 m at the work position), and the look of the glow and light sheet.

## 4. Spec remarks
- The skid overhangs the footprint by 0.25 m at the work position (the spec admits it).
- The "handoff" step moves the skid only 0.2 m in 4 s (0.05 m/s), slower than the belt speed.
