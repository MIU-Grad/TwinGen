#!/usr/bin/env bash
# The visual reviewer (step 10, D32): a separate Claude Code run that sees only a review packet
# (agent/review/make-packet.mjs): the screenshots, the spec and REVIEW.md. No code, no builder
# notes, no shell, no writing; the network reaches only api.anthropic.com. Signed in like the
# pilot (agent/pilot/README.md).
#
#   agent/review/run-review.sh <packet folder> sonnet|opus
#
# Output in <packet folder>/reviews/<model>/: review.json (the structured answer),
# transcript.jsonl, stderr.log, summary.txt (minutes, tokens, cost at API prices).
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/agent/review"
TOKEN_FILE="${TWINGEN_PILOT_TOKEN:-$HOME/.config/twingen-pilot/token.env}"
IMAGE=twingen-pilot

die() { echo "run-review: $*" >&2; exit 1; }
[ $# -eq 2 ] || die "usage: agent/review/run-review.sh <packet folder> sonnet|opus"
PACKET="$(cd "$1" && pwd)"
case "$2" in
  sonnet) MODEL=claude-sonnet-5-5 ;;
  opus) MODEL=claude-opus-5-5 ;;
  *) die "the model is sonnet or opus" ;;
esac
[ -f "$PACKET/REVIEW.md" ] && [ -f "$PACKET/spec.json" ] && [ -d "$PACKET/shots" ] || die "$PACKET is not a review packet"
[ -r "$TOKEN_FILE" ] || die "no token file at $TOKEN_FILE (see agent/pilot/README.md)"
[ -z "$(docker ps -q --filter "ancestor=$IMAGE")" ] || die "another pilot or review container is running; one at a time"

docker build -q -t "$IMAGE" -f "$REPO/agent/pilot/Dockerfile" "$REPO" >/dev/null

OUT="$PACKET/reviews/$2"
rm -rf "$OUT"
mkdir -p "$OUT"
echo "run-review: $(basename "$PACKET") on $MODEL, started $(date +%H:%M)…"
START=$(date +%s)
STATUS=0
# Only the packet's three parts are mounted: earlier reviews in reviews/ stay out of sight.
docker run --rm \
  --cpus 1 --memory 1g --memory-swap 1g --pids-limit 256 \
  --cap-add NET_ADMIN --cap-add NET_RAW --sysctl net.ipv6.conf.all.disable_ipv6=1 \
  --env-file "$TOKEN_FILE" -e REVIEW_MODEL="$MODEL" -e REVIEW_EFFORT="${REVIEW_EFFORT:-}" \
  -v "$PACKET/REVIEW.md:/review/REVIEW.md:ro" \
  -v "$PACKET/spec.json:/review/spec.json:ro" \
  -v "$PACKET/shots:/review/shots:ro" \
  -v "$HERE/REVIEWER.md:/agent/REVIEWER.md:ro" \
  -v "$HERE/review.schema.json:/agent/review.schema.json:ro" \
  -v "$HERE/review-entrypoint.sh:/agent/review-entrypoint.sh:ro" \
  --entrypoint /agent/review-entrypoint.sh \
  "$IMAGE" >"$OUT/transcript.jsonl" 2>"$OUT/stderr.log" || STATUS=$?
MINUTES=$(( ($(date +%s) - START + 30) / 60 ))

node "$REPO/agent/pilot/summarize.cjs" "$OUT/transcript.jsonl" "$MODEL" "$MINUTES" "$STATUS" >/dev/null
node -e '
  const fs = require("fs");
  const [transcript, out] = process.argv.slice(1);
  const lines = fs.readFileSync(transcript, "utf8").split("\n").filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
  const result = lines.filter((line) => line.type === "result").pop();
  let review = result?.structured_output;
  if (!review && typeof result?.result === "string") { try { review = JSON.parse(result.result); } catch {} }
  if (!review) { console.error("run-review: no structured answer in the transcript (see stderr.log)"); process.exit(1); }
  fs.writeFileSync(out, JSON.stringify(review, null, 2) + "\n");
  const count = (verdict) => review.criteria.filter((entry) => entry.verdict === verdict).length;
  console.log(`run-review: ${count("pass")} pass, ${count("fail")} fail, ${count("unsure")} unsure; ${review.otherProblems.length} other problems`);
' "$OUT/transcript.jsonl" "$OUT/review.json"
grep -E '^(minutes|cost)' "$OUT/summary.txt" | sed 's/^/run-review: /'
