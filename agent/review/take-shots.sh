#!/usr/bin/env bash
# The review screenshots (step 10, D32): runs `npm run verify -- <id> --review` on a snapshot of
# the repo inside the pilot image, with no network at all. Plain code, no AI: the station's code
# runs in the container, never on this machine.
#
#   agent/review/take-shots.sh <station-id> <out folder> [defect.json]
#
# <out folder>/<station-id>/ gets report.json and the PNGs. With a defect file
# (agent/review/defects/), its edits are made to the snapshot first: a planted-defect copy for the
# reviewer benchmark; the repo itself is never changed. Caps: 4 cores, 4 GB, 512 processes,
# 30 minutes. Refuses to start with less than 5 GB of free memory. REVIEW_VERIFY_ARGS (a line's
# reviews: --review-criteria <file in the repo> --review-views 2 --run <s>) is passed to verify.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/agent/review"
# shellcheck source=../pilot/gpu.sh
source "$REPO/agent/pilot/gpu.sh"
IMAGE=twingen-pilot

die() { echo "take-shots: $*" >&2; exit 1; }
[ $# -ge 2 ] || die "usage: agent/review/take-shots.sh <station-id> <out folder> [defect.json]"
ID="$1"
[[ "$ID" =~ ^[a-z0-9-]+$ ]] || die "station ids are lower-case letters, digits and dashes"
OUT="$(mkdir -p "$2" && cd "$2" && pwd)"
DEFECT="${3:-}"
# shellcheck source=../pilot/free-gb.sh
source "$REPO/agent/pilot/free-gb.sh"
[ "$FREE_GB" -ge 5 ] || die "only $FREE_GB GB of memory free; need 5"
[ -z "$(docker ps -q --filter "ancestor=$IMAGE")" ] || die "another pilot or review container is running; one at a time"

docker build -q -t "$IMAGE" -f "$REPO/agent/pilot/Dockerfile" "$REPO" >/dev/null

SNAP="$(mktemp -d "${TMPDIR:-/tmp}/twingen-shots.XXXXXX")"
trap 'rm -rf "$SNAP"' EXIT
rsync -a --exclude-from="$HERE/shots-exclude.txt" "$REPO/" "$SNAP/"
# No network in the container: drop the Google Fonts link, whose failed load is a console error.
perl -ni -e 'print unless /fonts\.(googleapis|gstatic)\.com/' "$SNAP/index.html"
[ -z "$DEFECT" ] || node "$HERE/apply-defect.mjs" "$SNAP" "$DEFECT"

mkdir -p "$OUT/$ID"
echo "take-shots: $ID${DEFECT:+ with $(basename "$DEFECT")}, started $(date +%H:%M), $GPU_NOTE…"
STATUS=0
docker run --rm --network none \
  --cpus 4 --memory 4g --memory-swap 4g --pids-limit 512 \
  ${GPU_ARGS[@]+"${GPU_ARGS[@]}"} \
  -v "$SNAP:/snapshot:ro" -v "$OUT:/work/verify-out" \
  --entrypoint /bin/bash "$IMAGE" -c '
    set -euo pipefail
    rsync -a --delete --chown=root:root --chmod=Dgo-w,Fgo-w \
      --exclude /node_modules --exclude /verify-out /snapshot/ /work/
    /usr/local/bin/grant-gpu.sh
    cd /work
    exec setpriv --reuid=node --regid=node --init-groups --inh-caps=-all --bounding-set=-all \
      env HOME=/home/node timeout --signal=TERM --kill-after=30s 30m \
      npm run verify --silent -- "$0" --review --no-cap --t 5 --cam iso "${@:1}"
  ' "$ID" ${REVIEW_VERIFY_ARGS:-} >"$OUT/$ID/verify.log" 2>&1 || STATUS=$?
tail -n 15 "$OUT/$ID/verify.log"
# verify exits 1 when a check fails; the screenshots are still there. Anything else is an error.
[ "$STATUS" -le 1 ] || die "verify stopped with status $STATUS (see $OUT/$ID/verify.log)"
[ -f "$OUT/$ID/report.json" ] || die "no report.json (see $OUT/$ID/verify.log)"
echo "take-shots: done, $OUT/$ID"
