# Notes: BluetoothSpeaker product

## What I built

`index.js` is a speaker in a grey carrier tray, with a root group named `BluetoothSpeaker`. The
housing is a dark blue cup with an open top and a black grille band. It sits in a group named
`SpeakerHousing` (at the housing centre) that also holds the parts the stations add: `Driver` and
`Battery` (stage `loaded`), `EndCap` with an orange button and 4 screws (`capped`), and
`TestLabel` (`tested`, green for a pass, red for a fail). There are factories for the loose parts
the stations carry (`createDriver`, `createBattery`, `createEndCap`), plus `fitPart`,
`showScrews`, `setTestResult` and `setStage`, and the numbers as plain values (`PARTS`, `HOUSING`,
`TRAY`, `END_CAP_SCREWS`, `partPoint`, `screwPoint`). At the last stage it has 19 meshes and
about 1,240 triangles. `PRODUCT.md` documents all of it.

## Gaps and disagreements in the specs

- **Product origin.** The three station specs put the "speaker space" origin at different
  heights above the tray's underside: 0.01 (ST1), 0.005 (ST2) and 0.04 (ST3, which has the
  speaker standing on a flat plate). The line (`Line.js`) and the spec ports put the product root
  at belt height (0.9). I put the origin at the housing's bottom centre and made the tray a
  carrier with a 0.085 m bore through it, so the housing stands on the belt inside the bore. That
  way the origin is both the specs' speaker origin and the middle of the product's underside on
  the belt. ST1's and ST2's `end.at` values hold exactly. The specs' `originAtWork` heights
  (0.91, 0.905, 0.94) should be read as 0.9.
- **Tray floor.** ST1 and ST2 describe a tray with a floor and ST3 describes a flat plate. Because
  of the bore, this tray has no floor under the housing. Its look: a grey 0.14 × 0.04 × 0.14
  block with rounded corners and a darker locating ring round the bore (2 mm high, on top).
- **Housing name.** ST1 calls it `Housing`; ST2 and ST3 call it `SpeakerHousing`. Both names exist:
  the group `SpeakerHousing` carries everything, and the group `Housing` inside it holds the
  shell and the grille. Both sit at [0, 0.09, 0].
- **ST3's housing** is 0.16 high with its centre at 0.08 and the cap at 0.16–0.18. ST1 and ST2
  say 0.18 high (centre 0.09) with the cap at 0.18–0.195. I followed ST1, ST2 and the line spec.
  ST3's partPlacement criterion (`SpeakerHousing` at [0, 0.08, 0], within 5 mm) will be 10 mm
  off if ST3 puts the housing back where it was: **ST3's builder must know this.** ST3's grille
  band (0.01–0.06) and screw head size (3 mm) also disagree with ST1 and ST2.
- **Wall thickness.** ST1 says 2.5 mm and ST2 says 6 mm. I chose 4 mm (inner radius 0.036). At
  6 mm, the corners of the battery (half-diagonal 0.036) would cut into the wall. At 2.5 mm, the
  screws (radius 0.037) would miss the wall.
- **Grille band.** ST1 says y 0.03–0.15 and ST2 says 0.03–0.14. I used 0.03–0.14. The tray hides
  the band up to 0.04. It is plain black, with no mesh texture.
- **Power button.** ST2 says 4 mm high and ST3 says 3 mm. I used 4 mm, so the top of the product
  is at y 0.199.
- **Colours I chose.** Housing 0x1d2f5e, cap 0xc9ccd0, button 0xf07a1a, tray 0x8c9196 with a
  ring of 0x6b7075, battery 0x3a3d42, red battery lead, silver screws and dust cap.
- **Test result look.** The specs give none. I added a small sticker on the front wall (+Z) and a
  dot on the cap top. It is green for a pass and red for a fail (`setTestResult`, or
  `data.reject === true` when no result is set).
- **Driver shape.** A tapered black basket, a rim, a dark cone and a silver dust cap. The battery's
  "short lead" is a small red bar on its top.
- Screw heads are 4.5 mm across and 2 mm high, centred 1 mm above the seat at y 0.0075 on the cap.

## Last check

`npm run check:product -- src/station/generated/bluetooth-speaker-line-opus`:
`✓ product BluetoothSpeaker: every stage (open-housing → loaded → capped → tested) made, named and disposed; PRODUCT.md matches.`
`npx eslint src/station/generated/bluetooth-speaker-line-opus/product` reports nothing.
