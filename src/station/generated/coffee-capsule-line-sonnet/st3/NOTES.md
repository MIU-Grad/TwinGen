# ST3 · Inspection and boxing — notes

## 1. What I built
- `InspectionDefinition.js`: numbers (positions, timings, reject rule) and state names.
- `InspectionEquipment.js`: materials, pocket carrier, carton box with four flaps, camera with glowing ring light, box table + carriage, magazine, outfeed, reject chute / pusher / bin, and `buildInspection()` (kit base, belt, sign, HMI, status monitor, stack light, gantry).
- `InspectionCycle.js`: the process around the ports. Per unit: carrier in (0.5 s) → camera check (1 s) → gantry pick-and-place into box slot or onto the reject pad (1.6 s) → rise + home with box indexing (0.4 s) → pusher (rejects, 0.6 s) → carrier out (0.5 s) → box change (10 s, tenth capsule). Rejects are counted in `status.rejects` and never `put`; accepted ones are `put` once the carrier has left.
- `InspectionStation.js`, `manifest.js` (no `line` field).
- Reject rule when `product.data.reject` is unset: serial % 100 === 7.

## 2. Handbook and product gaps
- Files opened outside my folder: `kit/LineConveyor.js` and `kit/LineLayout.js` (handbook lists `createLineConveyor` but not that `path` must be a `LinePath` instance: a plain `{segments}` object crashes with `path.pointAt is not a function`); `kit/PickPlace.js` (to confirm labels/ending); `product/index.js` (only to read `slotPoint` and `setStage`).
- Handbook gives no way to know whether a line's belt carries a carrier: the kit's Line moves only `product.root`. I draw the pocket carrier myself at the station, at the input point, and remove it at the output; so the capsule hops 3 cm onto the carrier at the input.
- Product frame mismatch (spec: origin mid-capsule; PRODUCT.md: underside). I used the underside, root y = 0.93, and grip at +0.025.
- `setStage(product, 'packed')` models one capsule in a box of its own; a station that packs ten into one shared box can't use it. I build the box with `createCartonBox`, move the product's `Capsule` group into it at `slotPoint(i)` and set `product.stage = 'packed'` myself. The `product.root` handed to `output.put` is therefore an empty shell. The product needs a "pack into a box" concept (or the line's output must say what to put for a box of ten).
- Handbook says line ports "put" each finished product; with a box of ten it's unclear what leaves: I put one product per accepted capsule.
- The 10 s box change (after carrier out) makes the 10th unit's interval 14 s; the `unitInterval` check still passed (probably median).
- Guessed: carrier colour, cardboard flaps, camera/pusher/bin colours, the reject slide motion, magazine blank count (40 × 3.25 mm so the top is at 0.44 m).

## 3. Last checks
`npm run verify` passes: 9 code criteria passed, 0 failed; 39,856 triangles, 284 meshes. ESLint clean.
Reviewer criteria: see the end of this file.

## 4. Spec remarks
- Spec's size-based position of the gantry posts (x = -0.4 and 1.15) comes from the kit's 0.3 m rule; fine.
- Pusher head retracted at z = -0.365 and capsule on the pad at -0.45 leave a 4.5 cm gap before contact; the pusher's 0.10 m stroke ends with the capsule at the pad's end (-0.51), so the capsule slides on by its own momentum (animated).

## Reviewer verdicts (from the `--review` run plus my own close views)
- AC-look-capsule: pass (silver cup, foil lid, brown label with white strips; seen in the box close-up).
- AC-look-camera: pass by construction (post, tilted head, lens, ring light on during the check); I did not inspect the close-up image myself.
- AC-box-ten: capsules land in separate slots (two seen at t = 7.3 in the right rows); flaps close after the tenth. I did not watch the box close in a picture.
- AC-reject-lane: pusher, pad, sloping chute and bin are built at the spec's places; not inspected in a close-up (`focus:RejectChute` frames the belt rail in front of it).
- AC-camera-monitor: the monitor shows PASS in green at t = 20 s (iso picture).
- AC-no-clipping: geometry checked by arithmetic (fingers' outer faces 4 mm from the box wall); not judged from pictures.
- Note: `focus:<name>` frames oddly for groups with parts spread out (`BoxTable` points at the outfeed side). `focus:CoffeeCapsule` fails when the capsule has just been handed on in the stand-alone run (it is disposed at `put`).
