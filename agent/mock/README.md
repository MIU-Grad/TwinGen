# The mock set (D18)

Saved runs that the Station Builder page (agent.html) replays when a role is on **Mock** in Crew: no Claude call, no cost,
no Docker. The real checks still run on what is replayed (the clarifier's turn checks, the spec
writer's five layers), so a mock run exercises everything but the model.

| Role | Saved runs |
| --- | --- |
| Clarifier | `bearing-press` (with two injection attempts), `labelling` (everything given up front) |
| Spec writer | `bearing-press` (the spec built end to end), `labelling` (three changes asked: one made, two declined) |
| Builder | `bearing-press` (Sonnet, 38 min, all 10 code criteria; replayed in 40 s, with its real report, screenshots and notes) |
| Reviewer and fixer | `st2-loop` (Opus reviewing, Sonnet fixing, accepted after 2 fix rounds; one line every 2 s) |
| A line (step 1.4) | `toy-car-line` for the Clarifier (Haiku, 5 turns) and the Spec writer (Sonnet: the line spec and 3 station specs, replayed through the real `LineSpecWriter` and its checks); `line-demo` for the Builder (each step replays the bearing-press build; the line step is the handbook's example line with its real verify report and 4 screenshots), or `toy-car-line` (the same replay, ending with the real toy-car line in `generated/toy-car-line-sonnet`, its verify report and 4 screenshots) |

`manifest.json` lists them with their source runs. A replayed build or review is the saved
station, not the one in the spec you approved; the screens say so.

## Remaking it

```bash
node --import ./agent/spec-writer/register-json.mjs agent/mock/make-mock-set.mjs
```

It reads the run records on this machine (`agent/clarifier/runs/`, `agent/spec-writer/runs/`,
`agent/pilot/runs/`, `agent/review/runs/`; the sources are at the top of the script), corrects the
early clarifier runs' running cost totals, and shrinks the screenshots to 960 px JPEGs with
ffmpeg so the whole set stays about 1.2 MB.

`node --import ./agent/spec-writer/register-json.mjs agent/mock/make-mock-set.mjs --line` remakes only
the line set (from the page build `agent/builds/cb773a1b` and the example line's verify run in
`agent/pilot/runs/line-demo-verify-20261215/`), leaving the rest as it is. Without ffmpeg (a Mac),
`sips` shrinks the screenshots.
