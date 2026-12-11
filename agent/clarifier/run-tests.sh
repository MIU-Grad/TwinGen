#!/usr/bin/env bash
# The clarifier's fixed test conversations (D33), in the pilot's image: the network reaches only
# api.anthropic.com, the clarifier's files are read-only, 1 core and 2 GB. Signed in like the
# pilot (agent/pilot/README.md).
#
#   agent/clarifier/run-tests.sh sonnet|opus|haiku [run tag] [-- extra run-tests.mjs options]
#
# Output in agent/clarifier/runs/tests-<model>[-<tag>]-<time>/ (git-ignored): one JSON file per
# case and results.json.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/agent/clarifier"
TOKEN_FILE="${TWINGEN_PILOT_TOKEN:-$HOME/.config/twingen-pilot/token.env}"
IMAGE=twingen-pilot

die() { echo "run-tests: $*" >&2; exit 1; }
[ $# -ge 1 ] || die "usage: agent/clarifier/run-tests.sh sonnet|opus|haiku [run tag] [-- options]"
MODEL="$1"; shift
case "$MODEL" in sonnet|opus|haiku) ;; *) die "the model is sonnet, opus or haiku" ;; esac
TAG=""
if [ $# -ge 1 ] && [ "$1" != "--" ]; then TAG="-$1"; shift; fi
[ "${1:-}" = "--" ] && shift
[ -r "$TOKEN_FILE" ] || die "no token file at $TOKEN_FILE (see agent/pilot/README.md)"

docker build -q -t "$IMAGE" -f "$REPO/agent/pilot/Dockerfile" "$REPO" >/dev/null

OUT="$HERE/runs/tests-$MODEL$TAG-$(date +%Y%m%d-%H%M)"
mkdir -p "$OUT"
chmod 777 "$OUT"
echo "run-tests: $MODEL, started $(date +%H:%M); record in ${OUT#"$REPO"/}"
docker run --rm \
  --cpus 1 --memory 2g --memory-swap 2g --pids-limit 256 \
  --cap-add NET_ADMIN --cap-add NET_RAW --sysctl net.ipv6.conf.all.disable_ipv6=1 \
  --env-file "$TOKEN_FILE" \
  -v "$HERE:/agent/clarifier:ro" \
  -v "$OUT:/out" \
  --entrypoint /agent/clarifier/clarifier-entrypoint.sh \
  "$IMAGE" node /agent/clarifier/run-tests.mjs --model "$MODEL" --out /out "$@" 2> >(tee "$OUT/stderr.log" >&2)
