#!/usr/bin/env bash
# Turn a clarifier brief into a spec and change it in the terminal (D35), inside the pilot's
# image: the network reaches only api.anthropic.com; the repo's agent/ and src/ are read-only.
# Signed in like the pilot (agent/pilot/README.md).
#
#   agent/spec-writer/write.sh <brief.json> [sonnet|opus|haiku] [effort]
#
# The brief is a clarifier brief.json (agent/clarifier/chat.sh writes one) or a test case.
# Every revision goes to agent/spec-writer/runs/write-<time>/ (git-ignored).
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/agent/spec-writer"
TOKEN_FILE="${TWINGEN_PILOT_TOKEN:-$HOME/.config/twingen-pilot/token.env}"
IMAGE=twingen-pilot

[ $# -ge 1 ] && [ -r "$1" ] || { echo "usage: agent/spec-writer/write.sh <brief.json> [model] [effort]" >&2; exit 1; }
BRIEF="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
MODEL="${2:-sonnet}"
EFFORT=()
[ -n "${3:-}" ] && EFFORT=(--effort "$3")
[ -r "$TOKEN_FILE" ] || { echo "write: no token file at $TOKEN_FILE (see agent/pilot/README.md)" >&2; exit 1; }
docker build -q -t "$IMAGE" -f "$REPO/agent/pilot/Dockerfile" "$REPO" >/dev/null

OUT="$HERE/runs/write-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"
chmod 777 "$OUT"
docker run --rm -it \
  --cpus 1 --memory 1g --memory-swap 1g --pids-limit 128 \
  --cap-add NET_ADMIN --cap-add NET_RAW --sysctl net.ipv6.conf.all.disable_ipv6=1 \
  --env-file "$TOKEN_FILE" \
  --env CLAUDE_CODE_MAX_OUTPUT_TOKENS=64000 \
  -v "$REPO/agent:/work/agent:ro" \
  -v "$REPO/src:/work/src:ro" \
  -v "$BRIEF:/in/brief.json:ro" \
  -v "$OUT:/out" \
  --entrypoint /work/agent/clarifier/clarifier-entrypoint.sh \
  "$IMAGE" node --no-warnings --import /work/agent/spec-writer/register-json.mjs \
  /work/agent/spec-writer/write.mjs --brief /in/brief.json --model "$MODEL" --out /out "${EFFORT[@]}"
