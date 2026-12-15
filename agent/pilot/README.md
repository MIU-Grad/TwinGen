# The pilot (step 9)

Claude Code rebuilds ST2 from its spec (`src/station/printer-line/st2-frame/spec.json`) and the
kit handbook, inside a capped, offline Docker container. See `docs/STATION_BUILDER_AGENT.md`,
step 9 and D28.

## One-time: the sign-in token

The pilot uses your Claude Code subscription through a long-lived token, never your login files.
In your own terminal:

```bash
claude setup-token          # opens the browser, then prints a token starting with sk-ant-oat
mkdir -p ~/.config/twingen-pilot
read -rsp 'Paste the token: ' T && printf 'CLAUDE_CODE_OAUTH_TOKEN=%s\n' "$T" > ~/.config/twingen-pilot/token.env && unset T && echo
chmod 600 ~/.config/twingen-pilot/token.env
```

The token stays outside the repo. Revoke it from your Claude account settings when the pilot is over.

## A run

```bash
agent/pilot/run-pilot.sh sonnet     # then, when it has finished:
agent/pilot/run-pilot.sh opus
agent/pilot/run-pilot.sh sonnet --spec path/to/spec.json   # any approved spec (end-to-end test)
```

A line (step 1.4 of the line builder, D44; the page's Build step runs these for you, in order):

```bash
agent/pilot/run-pilot.sh sonnet --line toy-car-line-sonnet --product                 # its product/
agent/pilot/run-pilot.sh sonnet --line toy-car-line-sonnet --station spec.st1.json   # its st1/, …
TWINGEN_PILOT_DRY_RUN=1 agent/pilot/run-pilot.sh sonnet --line … --product           # what would run
```

- `src/station/generated/<line>/line/line-spec.json` (and `line/stations/<code>.json`) must be there
  first: the program writes them from the approved documents. They are mounted read-only.
- `--product` writes `<line>/product/` (prompt `PROMPT_PRODUCT.md`); then the script itself checks it
  (`npm run check:product`) in a second short run of the same container: `verify-out/product/report.json`.
- `--station` writes `<line>/<code>/` with manifest id `<line>-<code>` (prompt `PROMPT_LINE_STATION.md`);
  the line's `product/` is mounted read-only, so the station imports it and can't change it.
- The line's own `line/manifest.js` and `line.json` are written by the program afterwards
  (`agent/line-builder/line-files.mjs`), and `npm run verify -- <line>` runs the whole line to the end.

- One run at a time. It refuses to start with less than 7 GB of free memory.
- Caps: 4 cores, 6 GB (no swap), 512 processes, 45 minutes (D28).
- Graphics card (D37): when the computer has an Intel or AMD GPU, `gpu.sh` lends the container its
  render node only (drawing, no display), and verify draws on it through Mesa's Vulkan driver:
  the review screenshots of a station took 1 min instead of 9. `TWINGEN_GPU=0` turns it off.
- Network: only `api.anthropic.com`. Files: a snapshot of the repo without `.git`, `.env`,
  `docs/`, `agent/`, `sim/`, the original ST2 and earlier pilot output (`snapshot-exclude.txt`);
  the agent can write only its own folder and `verify-out/`.
- Output: the station in `src/station/generated/st2-pilot-<model>/`, or with `--spec`
  `<spec id>-<model>/` (the spec must be `approved`), with the agent's `NOTES.md`, and the run's record in `agent/pilot/runs/` (git-ignored): `transcript.jsonl`,
  `stderr.log`, `verify-out/`, `summary.txt` (minutes, turns, tokens, cost at API prices).
