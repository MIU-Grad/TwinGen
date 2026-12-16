# The visual reviewer (step 10)

The reviewer judges a built station from screenshots and its spec, in its own context, apart
from the builder (D32 in `docs/STATION_BUILDER_AGENT.md`, section 22). A fixer then applies what
it found, and the loop repeats at most twice.

```
  take-shots.sh  ──►  make-packet.mjs  ──►  run-review.sh  ──►  run-fix.sh  ──┐
  (plain code,         (what the             (Claude, reads      (Claude, the   │
   no network)          reviewer sees)        files only)         pilot sandbox)│
        ▲                                                                      │
        └──────────────────────── at most 2 fix rounds ◄───────────────────────┘
```

| File | What it does |
|---|---|
| `take-shots.sh <id> <out> [defect.json]` | `npm run verify -- <id> --review` on a snapshot of the repo, in the pilot image with **no network**, 4 cores, 4 GB. The station's code runs only there. With a defect file, plants that defect in the snapshot (never in the repo). |
| `make-packet.mjs <verify folder> <spec> <packet>` | The packet, all the reviewer sees: `REVIEW.md` (criteria, screenshots, the panel read-out at each moment), `spec.json`, `shots/`. No code, no builder notes. |
| `run-review.sh <packet> sonnet\|opus` | The reviewer: Claude Code with only **Read and Glob**, the packet mounted read-only, the network limited to `api.anthropic.com`, $3 and 20 min caps. Its answer is held to `review.schema.json`. Prompt: `REVIEWER.md`. Output: `<packet>/reviews/<model>/review.json`. |
| `run-fix.sh <slug> <packet> <reviewer> sonnet\|opus <round> [report.json]` | The fixer: a fresh Claude Code run in the pilot's sandbox (D28) with the review, its screenshots and the automatic checks of the same run. Prompt: `FIXER.md`. |
| `run-loop.sh <slug> [builder] [reviewer]` | The whole loop on a generated station; stops when a review passes every criterion with no major problem, or after 2 fix rounds. Record in `runs/loop/`. |
| `benchmark.sh [variant…]` | The reviewer's test: each file in `defects/` (planted faults with an answer key, plus the untouched original), reviewed by Sonnet and Opus. |
| `score.mjs` | Scores the benchmark: defects caught or missed, false alarms. |

Sign-in, caps and the one-at-a-time rule are the pilot's (`agent/pilot/README.md`). Rendering
the 27 review screenshots of ST2 takes about 10–20 minutes. Run records are in `runs/`
(git-ignored).

## A line (step 1.6 of the line builder)

The same loop reviews a line built station by station (`agent/server/line-build.mjs`): each
station right after its build passes, then the whole line after its check. Nothing above changes;
the loop is only pointed elsewhere, through the environment of `run-loop.sh`:

| Variable | What it does |
|---|---|
| `REVIEW_SPEC` | The spec to judge against. By default `generated/<slug>/spec.json`, else the `spec.json` whose `meta.id` is the slug (`find-spec.mjs`: a station in a line). For the whole line, its review document `generated/<line>/line/review/line.json`. |
| `REVIEW_VERIFY_ARGS` | More arguments for verify (`take-shots.sh`): `--review-criteria <file>` (more reviewer criteria, or a whole line's only ones), `--review-views 2` (at most 2 views a moment, close-ups first; a moment and view two criteria ask for is shot once), `--run <s>` for the whole line. Paths relative to the repo, without spaces. |
| `MAX_FIX_ROUNDS` | 2 by default; 1 for the whole line. |
| `FIX_FOLDER`, `FIX_LINE` | Where the fixer works (`run-fix.sh`): `<line>/<code>` for a station, `<line>` for the whole line. The line's `product/` and `line/` are mounted read-only, and `FIXER_LINE.md` is added to `FIXER.md`. |

`agent/line-builder/line-review.mjs` writes what the reviewer judges into `line/review/`: a
station's contact criterion (nothing passes through anything, nothing floats; only when its spec
has no such criterion, 2 moments, its product close-up) and the whole line's review document (the
line spec with criteria the program writes: layout, flow, every belt hand-over in close-up,
contact, rejects; about 9 screenshots, times worked out from `line.json`). `REVIEWER.md` step 5
makes the contact check explicit for every review.
