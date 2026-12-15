#!/usr/bin/env bash
# The pilot (step 9 of docs/STATION_BUILDER_AGENT.md): Claude Code builds a station from its
# approved spec and the kit handbook, in a capped, offline container (D28), signed in with the
# user's Claude Code subscription (a token from `claude setup-token`, never the login files).
#
#   agent/pilot/run-pilot.sh sonnet|opus [run tag] [--spec <approved spec.json>]
#
# Without --spec it rebuilds ST2 (the original pilot). With --spec it builds that station: the
# end-to-end test of a spec from the spec writer (D35).
# Output: the station in src/station/generated/<slug>/, where the slug is st2-pilot-<model>[-<tag>]
# (e.g. `sonnet 2` gives st2-pilot-sonnet-2) or, with --spec, <spec id>-<model>[-<tag>]; the
# run's record in agent/pilot/runs/<slug>-<time>/ (transcript.jsonl, stderr.log, verify-out/,
# summary.txt).
# One run at a time; refuses to start with less than 7 GB of free memory.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
PILOT="$REPO/agent/pilot"
# shellcheck source=gpu.sh
source "$PILOT/gpu.sh"
TOKEN_FILE="${TWINGEN_PILOT_TOKEN:-$HOME/.config/twingen-pilot/token.env}"
NAME=twingen-pilot
LIMIT_SECONDS=$((47 * 60))   # the container stops itself at 45 min; this is the backstop

die() { echo "run-pilot: $*" >&2; exit 1; }

USAGE="usage: agent/pilot/run-pilot.sh sonnet|opus [run tag] [--spec <approved spec.json>]"
case "${1:-}" in
  sonnet) MODEL=claude-sonnet-5-5 ;;
  opus) MODEL=claude-opus-5-5 ;;
  *) die "$USAGE" ;;
esac
MODEL_NAME="$1"; shift
TAG=""
if [ $# -ge 1 ] && [ "$1" != "--spec" ]; then TAG="$1"; shift; fi
[[ "$TAG" =~ ^[a-z0-9]*$ ]] || die "the run tag may only hold lower-case letters and digits"
SPEC="$REPO/src/station/printer-line/st2-frame/spec.json"
CUSTOM_SPEC=0
if [ "${1:-}" = "--spec" ]; then
  [ -r "${2:-}" ] || die "$USAGE"
  SPEC="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
  CUSTOM_SPEC=1
  shift 2
fi
[ $# -eq 0 ] || die "$USAGE"
if [ "$CUSTOM_SPEC" = 1 ]; then
  read -r SPEC_ID SPEC_STATUS < <(node -e 'const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); console.log(s.meta.id, s.meta.status)' "$SPEC")
  [ "$SPEC_STATUS" = approved ] || die "the spec is '$SPEC_STATUS'; only an approved spec is built"
  SLUG="$SPEC_ID-$MODEL_NAME${TAG:+-$TAG}"
else
  SLUG="st2-pilot-$MODEL_NAME${TAG:+-$TAG}"
fi
OUT="$REPO/src/station/generated/$SLUG"
RUN="$PILOT/runs/$SLUG-$(date +%Y%m%d-%H%M)"

[ -r "$TOKEN_FILE" ] || die "no token file at $TOKEN_FILE (see agent/pilot/README.md)"
grep -q '^CLAUDE_CODE_OAUTH_TOKEN=.' "$TOKEN_FILE" || die "$TOKEN_FILE has no CLAUDE_CODE_OAUTH_TOKEN= line"
[ -z "$(docker ps -q --filter "name=^${NAME}$")" ] || die "a pilot is already running"
[ ! -e "$OUT" ] || die "$OUT already exists; move it away first"
# shellcheck source=free-gb.sh
source "$PILOT/free-gb.sh"
[ "$FREE_GB" -ge 7 ] || die "only $FREE_GB GB of memory free; need 7 (stop other containers first)"

echo "run-pilot: building the image (cached after the first time)…"
docker build -q -t "$NAME" -f "$PILOT/Dockerfile" "$REPO" >/dev/null

mkdir -p "$RUN/verify-out" "$OUT"
echo "run-pilot: snapshot of the repo without the hidden files…"
rsync -a --exclude-from="$PILOT/snapshot-exclude.txt" "$REPO/" "$RUN/snapshot/"
# The sandbox is offline: drop the Google Fonts link, whose failed load would fail every verify
# run (a console error). Only the snapshot changes; the page falls back to the system font.
perl -ni -e 'print unless /fonts\.(googleapis|gstatic)\.com/' "$RUN/snapshot/index.html"

# The spec, renamed to the pilot station's id so verify finds it and nothing clashes with the
# original; the manifest's display name comes from it.
STATION_NAME=$(node -e '
  const fs = require("fs");
  const [from, to, slug] = process.argv.slice(1);
  const spec = JSON.parse(fs.readFileSync(from, "utf8"));
  spec.meta.id = slug;
  delete spec.meta.line;
  spec.meta.notes = [...(spec.meta.notes ?? []), `Pilot copy: meta.id set to ${slug}, meta.line removed.`];
  fs.writeFileSync(to, JSON.stringify(spec, null, 2) + "\n");
  console.log(`${spec.meta.code} · ${spec.meta.name} (${slug})`);
' "$SPEC" "$OUT/spec.json" "$SLUG")

echo "run-pilot: $SLUG on $MODEL, started $(date +%H:%M), $GPU_NOTE. Record: $RUN"
START=$(date +%s)
( sleep "$LIMIT_SECONDS"; docker stop -t 20 "$NAME" >/dev/null 2>&1 ) &
WATCHDOG=$!
STATUS=0
docker run --rm --name "$NAME" \
  --cpus 4 --memory 6g --memory-swap 6g --pids-limit 512 \
  --cap-add NET_ADMIN --cap-add NET_RAW --sysctl net.ipv6.conf.all.disable_ipv6=1 \
  --env-file "$TOKEN_FILE" -e PILOT_MODEL="$MODEL" -e PILOT_EFFORT="${PILOT_EFFORT:-}" -e PILOT_SLUG="$SLUG" -e PILOT_NAME="$STATION_NAME" \
  ${GPU_ARGS[@]+"${GPU_ARGS[@]}"} \
  -v "$RUN/snapshot:/snapshot:ro" \
  -v "$PILOT/PROMPT.md:/pilot/PROMPT.md:ro" \
  -v "$OUT:/work/src/station/generated/$SLUG" \
  -v "$RUN/verify-out:/work/verify-out" \
  "$NAME" >"$RUN/transcript.jsonl" 2>"$RUN/stderr.log" || STATUS=$?
# Stop the watchdog and its sleep: a leftover sleep keeps the output pipe open for the full limit.
kill $(pgrep -P "$WATCHDOG") "$WATCHDOG" 2>/dev/null || true
MINUTES=$(( ($(date +%s) - START + 30) / 60 ))
rm -rf "$RUN/snapshot"

node "$PILOT/summarize.cjs" "$RUN/transcript.jsonl" "$MODEL" "$MINUTES" "$STATUS"
echo "run-pilot: done. Station: $OUT"
