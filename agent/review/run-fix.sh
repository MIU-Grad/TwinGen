#!/usr/bin/env bash
# The fixer (step 10, D32): a fresh Claude Code run in the pilot's sandbox (D28: offline but for
# api.anthropic.com, capped, the original ST2 and other generated stations hidden) that applies a
# visual review to a generated station. It sees the station's folder (writable), the handbook,
# and the review: review.json, REVIEW.md and the screenshots (read-only, in /review).
#
#   agent/review/run-fix.sh <slug> <packet folder> <reviewer model> sonnet|opus <round> [report.json]
#
# report.json: the automatic checks from the same screenshot run (verify's report), shown to the
# fixer as /review/checks.json.
#
# Output: the station changed in place in src/station/generated/<slug>/ (NOTES.md gets a
# "Fix round" section), the run's record in <packet folder>/fix/ (transcript.jsonl, stderr.log,
# verify-out/, summary.txt).
#
# A line (step 1.6) sets FIX_LINE=<line> and FIX_FOLDER: <line>/<code> for a station of it, or
# <line> for the whole line. The folder is writable; the line's product/ and line/ are mounted
# read-only (the product is the line's, the program writes line/), and FIXER_LINE.md is added to
# the prompt.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/agent/review"
PILOT="$REPO/agent/pilot"
# shellcheck source=../pilot/gpu.sh
source "$PILOT/gpu.sh"
TOKEN_FILE="${TWINGEN_PILOT_TOKEN:-$HOME/.config/twingen-pilot/token.env}"
IMAGE=twingen-pilot
NAME=twingen-fix
LIMIT_SECONDS=$((47 * 60))

die() { echo "run-fix: $*" >&2; exit 1; }
[ $# -ge 5 ] || die "usage: agent/review/run-fix.sh <slug> <packet folder> <reviewer model> sonnet|opus <round> [report.json]"
SLUG="$1"; PACKET="$(cd "$2" && pwd)"; REVIEW="$PACKET/reviews/$3/review.json"; ROUND="$5"; CHECKS="${6:-}"
case "$4" in
  sonnet) MODEL=claude-sonnet-5-5 ;;
  opus) MODEL=claude-opus-5-5 ;;
  *) die "the model is sonnet or opus" ;;
esac
[[ "$SLUG" =~ ^[a-z0-9-]+$ ]] || die "bad slug"
[[ "$ROUND" =~ ^[0-9]+$ ]] || die "the round is a number"
FOLDER="${FIX_FOLDER:-$SLUG}"
LINE="${FIX_LINE:-}"
[[ "$FOLDER" =~ ^[a-z0-9-]+(/[a-z0-9-]+)?$ ]] || die "bad folder"
[ -z "$LINE" ] || [[ "$LINE" =~ ^[a-z0-9-]+$ && ( "$FOLDER" == "$LINE" || "$FOLDER" == "$LINE"/* ) ]] || die "the folder must be the line or one of its stations"
# A line's product/ and line/ are read-only for the fixer (mounted over the writable folder when
# the whole line is fixed).
LINE_MOUNTS=()
if [ -n "$LINE" ]; then
  for part in product line; do
    [ -d "$REPO/src/station/generated/$LINE/$part" ] || die "the line has no $part/"
    LINE_MOUNTS+=(-v "$REPO/src/station/generated/$LINE/$part:/work/src/station/generated/$LINE/$part:ro")
  done
fi
STATION="$REPO/src/station/generated/$FOLDER"
[ -d "$STATION" ] || die "no station at $STATION"
[ -f "$REVIEW" ] || die "no review at $REVIEW"
[ -z "$CHECKS" ] || [ -f "$CHECKS" ] || die "no check report at $CHECKS"
[ -r "$TOKEN_FILE" ] || die "no token file at $TOKEN_FILE (see agent/pilot/README.md)"
[ -z "$(docker ps -q --filter "ancestor=$IMAGE")" ] || die "another pilot or review container is running; one at a time"
# shellcheck source=../pilot/free-gb.sh
source "$PILOT/free-gb.sh"
[ "$FREE_GB" -ge 7 ] || die "only $FREE_GB GB of memory free; need 7 (stop other containers first)"

docker build -q -t "$IMAGE" -f "$PILOT/Dockerfile" "$REPO" >/dev/null

RUN="$PACKET/fix"
rm -rf "$RUN"
mkdir -p "$RUN/verify-out"
rsync -a --exclude-from="$PILOT/snapshot-exclude.txt" "$REPO/" "$RUN/snapshot/"
perl -ni -e 'print unless /fonts\.(googleapis|gstatic)\.com/' "$RUN/snapshot/index.html"
sed "s/{{ROUND}}/$ROUND/g" "$HERE/FIXER.md" >"$RUN/PROMPT.md"
[ -z "$LINE" ] || sed "s/{{ROUND}}/$ROUND/g" "$HERE/FIXER_LINE.md" >>"$RUN/PROMPT.md"

echo "run-fix: $SLUG, round $ROUND, on $MODEL, started $(date +%H:%M)…"
START=$(date +%s)
( sleep "$LIMIT_SECONDS"; docker stop -t 20 "$NAME" >/dev/null 2>&1 ) &
WATCHDOG=$!
STATUS=0
docker run --rm --name "$NAME" \
  --cpus 4 --memory 6g --memory-swap 6g --pids-limit 512 \
  --cap-add NET_ADMIN --cap-add NET_RAW --sysctl net.ipv6.conf.all.disable_ipv6=1 \
  --env-file "$TOKEN_FILE" -e PILOT_MODEL="$MODEL" -e PILOT_EFFORT="${PILOT_EFFORT:-}" -e PILOT_SLUG="$SLUG" \
  -e PILOT_FOLDER="$FOLDER" -e PILOT_LINE="$LINE" \
  ${GPU_ARGS[@]+"${GPU_ARGS[@]}"} \
  -v "$RUN/snapshot:/snapshot:ro" \
  -v "$RUN/PROMPT.md:/pilot/PROMPT.md:ro" \
  -v "$REVIEW:/review/review.json:ro" \
  -v "$PACKET/REVIEW.md:/review/REVIEW.md:ro" \
  -v "$PACKET/shots:/review/shots:ro" \
  ${CHECKS:+-v "$(cd "$(dirname "$CHECKS")" && pwd)/$(basename "$CHECKS"):/review/checks.json:ro"} \
  -v "$STATION:/work/src/station/generated/$FOLDER" \
  ${LINE_MOUNTS[@]+"${LINE_MOUNTS[@]}"} \
  -v "$RUN/verify-out:/work/verify-out" \
  "$IMAGE" >"$RUN/transcript.jsonl" 2>"$RUN/stderr.log" || STATUS=$?
# Stop the watchdog and its sleep: a leftover sleep keeps the output pipe open for the full limit.
kill $(pgrep -P "$WATCHDOG") "$WATCHDOG" 2>/dev/null || true
MINUTES=$(( ($(date +%s) - START + 30) / 60 ))
rm -rf "$RUN/snapshot"
node "$PILOT/summarize.cjs" "$RUN/transcript.jsonl" "$MODEL" "$MINUTES" "$STATUS" | grep -E '^(exit|minutes|cost)' | sed 's/^/run-fix: /'
