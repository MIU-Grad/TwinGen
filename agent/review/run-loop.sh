#!/usr/bin/env bash
# The review → fix loop (step 10, D32) on a generated station: screenshots, a visual review in its
# own context, and a fix; at most 2 fix rounds, then a final review, and the station goes to you.
# It stops early when the review passes every criterion with no major problem.
#
#   agent/review/run-loop.sh <slug> [builder model] [reviewer model]     (sonnet|opus; by default
#                                                         the builder is sonnet, the reviewer opus: D29, D32)
#
# Output: agent/review/runs/loop/<slug>-<time>/round<N>/ (shots/, packet/ with reviews/ and
# fix/), and loop.txt, the round-by-round record. Everything runs one at a time.
#
# A line (step 1.6, line-build.mjs) sets, in the environment:
#   REVIEW_SPEC          the spec (or a whole line's review document); by default the spec.json
#                        of generated/<slug>/, else the one whose meta.id is <slug> (a station in a line)
#   REVIEW_VERIFY_ARGS   more arguments for verify (take-shots.sh): --review-criteria, --review-views
#   MAX_FIX_ROUNDS       (default 2)
#   FIX_FOLDER, FIX_LINE where the fixer works (run-fix.sh)
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/agent/review"
MAX_FIX_ROUNDS="${MAX_FIX_ROUNDS:-2}"

die() { echo "run-loop: $*" >&2; exit 1; }
[ $# -ge 1 ] || die "usage: agent/review/run-loop.sh <slug> [builder model] [reviewer model]"
SLUG="$1"; BUILDER="${2:-sonnet}"; REVIEWER="${3:-opus}"
SPEC="${REVIEW_SPEC:-$REPO/src/station/generated/$SLUG/spec.json}"
[ -f "$SPEC" ] || SPEC="$(node "$HERE/find-spec.mjs" "$SLUG" 2>/dev/null)" || true
[ -f "$SPEC" ] || die "no spec for $SLUG"
LOOP="$HERE/runs/loop/$SLUG-$(date +%Y%m%d-%H%M)"
mkdir -p "$LOOP"
echo "loop record: $LOOP"
log() { echo "$*" | tee -a "$LOOP/loop.txt"; }
log "loop: $SLUG, builder $BUILDER, reviewer $REVIEWER, at most $MAX_FIX_ROUNDS fix rounds, started $(date '+%F %H:%M')"

ROUND=0
while true; do
  DIR="$LOOP/round$ROUND"
  "$HERE/take-shots.sh" "$SLUG" "$DIR/shots"
  node "$HERE/make-packet.mjs" "$DIR/shots/$SLUG" "$SPEC" "$DIR/packet"
  "$HERE/run-review.sh" "$DIR/packet" "$REVIEWER"
  VERDICT=$(node -e '
    const fs = require("fs");
    const [reviewFile, reportFile] = process.argv.slice(1);
    const review = JSON.parse(fs.readFileSync(reviewFile, "utf8"));
    const report = JSON.parse(fs.readFileSync(reportFile, "utf8"));
    const failed = review.criteria.filter((entry) => entry.verdict === "fail").map((entry) => entry.id);
    const unsure = review.criteria.filter((entry) => entry.verdict === "unsure").map((entry) => entry.id);
    const majors = [...review.criteria.flatMap((entry) => entry.problems), ...review.otherProblems].filter((problem) => problem.severity === "major").length;
    const minors = [...review.criteria.flatMap((entry) => entry.problems), ...review.otherProblems].filter((problem) => problem.severity === "minor").length;
    const done = report.passed && failed.length === 0 && majors === 0;
    console.log(`${done ? "accepted" : "fix"} · code checks ${report.passed ? "pass" : "FAIL"} · failed ${failed.join(", ") || "none"} · unsure ${unsure.join(", ") || "none"} · ${majors} major, ${minors} minor problems`);
  ' "$DIR/packet/reviews/$REVIEWER/review.json" "$DIR/shots/$SLUG/report.json")
  log "round $ROUND review: $VERDICT · $(grep -E '^cost' "$DIR/packet/reviews/$REVIEWER/summary.txt")"
  case "$VERDICT" in accepted*) log "loop: accepted after $ROUND fix rounds"; break ;; esac
  if [ "$ROUND" -ge "$MAX_FIX_ROUNDS" ]; then log "loop: $MAX_FIX_ROUNDS fix rounds done; handed over with the last review's problems"; break; fi
  ROUND=$((ROUND + 1))
  "$HERE/run-fix.sh" "$SLUG" "$DIR/packet" "$REVIEWER" "$BUILDER" "$ROUND" "$DIR/shots/$SLUG/report.json"
  log "fix round $ROUND: $(grep -E '^(minutes|cost)' "$DIR/packet/fix/summary.txt" | tr '\n' ' ')"
done
log "loop: finished $(date '+%F %H:%M'). Record: $LOOP"
