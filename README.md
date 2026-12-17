# TWINGEN

> **Proof-of-concept visualization layer for the Agentic Digital Twin Framework**

A web-based 3D Digital Twin demonstration built with **Three.js** for visualizing and interacting with industrial assets represented as GLB models.

The demo explores how different industrial machines and robots can be integrated into a common Digital Twin environment, with support for embedded GLB animations and interactive joint control for compatible articulated models.

<p align="center">
  <img src="docs/media/printer-line.gif" alt="The 3D printer assembly line running in the Factory Hall" width="860">
</p>

---

## Overview

This project represents the **3D visualization layer** of our broader Agentic Digital Twin framework.

The goal is to provide a common environment where industrial assets can be:

- Loaded as 3D models
- Selected dynamically
- Visualized in a shared Digital Twin environment
- Animated when animations are embedded in the GLB
- Interactively controlled when a model provides a suitable joint structure
- Extended with additional assets without redesigning the visualization system

The current implementation is a **demo/prototype** and focuses specifically on the 3D visualization and asset interaction layer.

## Getting started

Install dependencies and start the development server:

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite (usually `http://localhost:5173`).

To run the app with Docker Compose instead:

```sh
docker compose up
```

The Station Builder and *Edit line* also need the agent server, on the host: `npm run agent`
([agent/server/README.md](agent/server/README.md), "Under docker compose").

## Deploying to Vercel

The repository includes Vercel settings for the Vite production build (`npm ci`,
`npm run build`, and `dist`). Import the Git repository into Vercel to enable
automatic deployments, or run `npx vercel` from this directory after signing in.

## Development checks

```sh
npm run lint
npm test
npm run build
```

---

## Milestones

| Milestone | Date | What it contains | Links |
|---|---|---|---|
| **Prototype** | December 2026 | Machine tab (model import, rigging, forward and inverse kinematics, poses, sequences, animated GLB export), drag-and-drop scene editor with DXF floor plans, the lubricant line and factory, the six-station 3D printer assembly line, Factory Hall environment | [Release page](https://github.com/Yehiahany2005/TwinGen/releases/tag/v1.0-prototype) · [Source (archive branch)](https://github.com/Yehiahany2005/TwinGen/tree/archive/prototype-v1) |

The prototype is frozen at tag `v1.0-prototype` and on branch `archive/prototype-v1`. New work continues on `main`.

---

## Gallery

### Lubricant line

Jerry cans are filled, capped, packed into cases, palletized and stretch-wrapped, shown here as one continuous factory line.

<p align="center">
  <img src="docs/media/factory.jpg" alt="The full lubricant line in the Factory Hall, with live station cards" width="860">
</p>

| S1 · Oil Filling & Capping | S2 · Jerry Can Case Packing | S3 · Palletizing & Wrapping |
|:---:|:---:|:---:|
| <img src="docs/media/oil-station.jpg" alt="Station 1: oil filling and capping" width="280"> | <img src="docs/media/packing-station.jpg" alt="Station 2: case packing" width="280"> | <img src="docs/media/station-3.jpg" alt="Station 3: palletizing and wrapping with an ABB robot" width="280"> |

### 3D printer assembly line

Six stations assemble a desktop 3D printer from a kit of parts. Below, ST1's SCARA robot picks each part into its slot in the kit tray while the status panel follows every step.

<p align="center">
  <img src="docs/media/printer-st1.gif" alt="ST1 Component Kitting: a SCARA robot kitting printer parts" width="860">
</p>

<p align="center">
  <img src="docs/media/printer-line.jpg" alt="The full 3D printer assembly line with live station cards" width="860">
</p>

| ST1 · Component Kitting | ST2 · Frame Assembly | ST3 · Electronics Wiring |
|:---:|:---:|:---:|
| <img src="docs/media/printer-st1.jpg" alt="ST1 Component Kitting" width="280"> | <img src="docs/media/printer-st2.jpg" alt="ST2 Frame Assembly" width="280"> | <img src="docs/media/printer-st3.jpg" alt="ST3 Electronics Wiring" width="280"> |
| **ST4 · Calibration & Testing** | **ST5 · Quality Inspection** | **ST6 · Packaging & Dispatch** |
| <img src="docs/media/printer-st4.jpg" alt="ST4 Calibration and Testing" width="280"> | <img src="docs/media/printer-st5.jpg" alt="ST5 Quality Inspection" width="280"> | <img src="docs/media/printer-st6.jpg" alt="ST6 Packaging and Dispatch" width="280"> |

### Machine tab

One model at a time, with its joints, poses, sequences and click-to-reach (inverse kinematics). Here, the imported ABB IRB 6760.

<p align="center">
  <img src="docs/media/machine.jpg" alt="Machine tab with the ABB IRB 6760 robot" width="860">
</p>

---

## Two tabs

The sidebar has two tabs that share one 3D view. The menu in the header follows the tab.

- **Machine**: one model at a time (built-in or imported), with its joints, poses, sequences,
  Joint Setup, Animation Setup and Reach. The header menu picks the model.
- **Scene**: whole scenes. The header menu has two kinds:
  - **Built-in scenes**: the lubricant line (Factory, and Stations 1, 2 and 3 on their own) and the
    3D printer assembly line (the whole line, and ST1–ST6 on their own), made in code. Start, Reset
    and Speed run them; a live status shows in the sidebar. They can't be edited.
  - **My scenes**: scenes you build by drag and drop (Add, move, turn, mount tools, Play with
    physics). Each robot can have a **Program** (reach, grip, release, wait for a box, repeat
    across a grid…) that it runs when you press Play; **Pick & place** writes a whole palletizing
    cycle for you. Kept in this browser; Export makes a `.dtscene` file to share.

Code layout: `src/main.js` (shared view, tab switching, frame loop), `src/app/` (the two tabs),
`src/station/` (built-in scenes), `src/studio/` (scene editor), `src/ui/` (Machine panels and
header menus).

---

## 3D printer assembly line

A second production line built the same way as the lubricant line (procedural Three.js, one
definition file per station, timed step queues), in `src/station/printer-line/`. It assembles an
open-frame, i3-style desktop FDM printer (the layout of common "Ender-3 class" machines) from 14
kit positions. Every part is modelled with its real mounting: T-slot extrusions, NEMA 17 motors
on brackets, a lead screw through a brass nut, V-wheels on the rails, a PSU and a mainboard box
hung from tabs on the base rails, cap screws that appear when driven, connectors and cable clips.
Nothing floats: each part rests on what carries it.

| Station | Function | Input port → output port |
|---|---|---|
| ST1 | Component Kitting: line-side supermarket (labelled totes, long-part cradle, bed and base-frame nests) with pick-to-light; a SCARA (analytic IK) places one of each into its foam cut-out in the kit tray | empty carrier → kitted carrier |
| ST2 | Frame Assembly in real build order: Z and Y motors, bed on its V-wheels, uprights, X-axis slid down the uprights, lead screw threaded into the nut, top bar. A gantry gripper places each part, its automatic screwdriver drives all 12 screws | kitted → framed |
| ST3 | Electronics Wiring: mainboard box, PSU, hotend (slid in under its shelf) and LCD fastened; 7 cables plugged at the device, laid through the frame clips and plugged into the mainboard; continuity test | framed → wired |
| ST4 | Calibration & Testing: enclosure with shutters, docking connector; self test, homing X/Y/Z, belt-tension and resonance tests, 3 × 3 bed mesh with the probe, heat-up, purge line, 40 mm test cube | wired → tested (bed flatness on the unit record) |
| ST5 | Quality Inspection: vision bridge (cameras, light bars, laser line) and QC checklist, QC PASS / REJECT label, out-of-spec units diverted to the reject lane | tested → inspected (or reject lane) |
| ST6 | Packaging & Dispatch: printer lifted by its top bar onto bottom foam in a carton, dust bag, top foam with accessory box, flaps folded, taped, labelled, palletised 2 × 2 × 2 | inspected → carton on pallet, empty carrier to the return line |

Each station works on its own (it feeds itself and retires its output down a lift) or in the line.
The line connects stations only through their **ports** (`cycle.ports.input.take()`,
`cycle.ports.output.ready()` / `put()`), with a one-carrier transfer conveyor between neighbours
and back-pressure when it is occupied. A run is 8 printers; with the built-in test results two of
them fail inspection.

Layout: `common/` (shared definition, materials, product model, conveyor, robots, station shell,
cycle base and pick-and-place), `st1-kitting/` … `st6-packaging/` (Definition, Equipment, Cycle,
Station per station), `line/` (layout, line controller, overlay content).

## Joints and animations

Any model, including imported STEP/IGES files, can be made movable and animated in the browser:

1. **Joint Setup**: pick the parts that move and define how they rotate or slide.
2. **Animation Setup**: jog the joints into position and save poses, then chain poses into
   sequences with move times and waits. Sequences play and loop in the app.
3. **Reach**: in the bar above the 3D view, set the **Tool tip** (click the very end of the tool, e.g.
   gripper fingertips), switch on **Reach** and click anywhere: the machine moves its tool there (inverse kinematics), or explains why
   it can't (too far, a joint would pass its range, or the tool can't point that way).
4. **Export GLB with animations**: every sequence becomes a real animation clip inside a `.glb`
   file that plays in Blender, Unity, Unreal and web viewers.

Imported models are kept in this browser (IndexedDB), so they are still listed after a page
refresh. Pick models from the menu in the header (Machine tab); the ✕ next to an imported model
deletes it from the device. Nothing is uploaded.

Joints, poses and sequences are saved in the browser and in the `.rig.json` file
(Joint Setup → Export), which can be loaded again onto the original model. Animated
exports are always GLB: STEP and other CAD formats have no way to store animation.
