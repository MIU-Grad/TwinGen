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
