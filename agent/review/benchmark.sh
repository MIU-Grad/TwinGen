#!/usr/bin/env bash
# The visual reviewer's benchmark (step 10, D32): planted-defect copies of a hand-written station
# (agent/review/defects/*.json) plus the untouched original, each reviewed by Sonnet and by Opus,
# scored against the answer key.
#
#   agent/review/benchmark.sh [variant…]          (default: every file in defects/)
#
# Steps already done are skipped (delete a folder to redo it), so a stopped run picks up where it
# was. Everything runs one at a time. Output: agent/review/runs/bench/<variant>/ and score.json.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/agent/review"
BENCH="$HERE/runs/bench"
MODELS="${REVIEW_MODELS:-sonnet opus}"

if [ $# -eq 0 ]; then set -- $(cd "$HERE/defects" && ls *.json | sed 's/\.json$//'); fi
for VARIANT in "$@"; do
  DEFECT="$HERE/defects/$VARIANT.json"
  [ -f "$DEFECT" ] || { echo "benchmark: no $DEFECT" >&2; exit 1; }
  ID=$(node -p "require('$DEFECT').station")
  DIR="$BENCH/$VARIANT"
  [ -f "$DIR/shots/$ID/report.json" ] || "$HERE/take-shots.sh" "$ID" "$DIR/shots" "$DEFECT"
  [ -f "$DIR/packet/REVIEW.md" ] || node "$HERE/make-packet.mjs" "$DIR/shots/$ID" "$(node "$HERE/find-spec.mjs" "$ID")" "$DIR/packet"
  for MODEL in $MODELS; do
    [ -f "$DIR/packet/reviews/$MODEL/review.json" ] || "$HERE/run-review.sh" "$DIR/packet" "$MODEL"
  done
done
node "$HERE/score.mjs" "$BENCH"
