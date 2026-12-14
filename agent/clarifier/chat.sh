#!/usr/bin/env bash
# Talk to the clarifier in the terminal (D33), inside the pilot's image: the network reaches
# only api.anthropic.com. Signed in like the pilot (agent/pilot/README.md).
#
#   agent/clarifier/chat.sh [sonnet|opus|haiku] [effort]
#
# The record and the final brief go to agent/clarifier/runs/chat-<time>/ (git-ignored).
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/agent/clarifier"
TOKEN_FILE="${TWINGEN_PILOT_TOKEN:-$HOME/.config/twingen-pilot/token.env}"
IMAGE=twingen-pilot
MODEL="${1:-sonnet}"
EFFORT=()
[ -n "${2:-}" ] && EFFORT=(--effort "$2")

[ -r "$TOKEN_FILE" ] || { echo "chat: no token file at $TOKEN_FILE (see agent/pilot/README.md)" >&2; exit 1; }
docker build -q -t "$IMAGE" -f "$REPO/agent/pilot/Dockerfile" "$REPO" >/dev/null

OUT="$HERE/runs/chat-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"
chmod 777 "$OUT"
docker run --rm -it \
  --cpus 1 --memory 1g --memory-swap 1g --pids-limit 128 \
  --cap-add NET_ADMIN --cap-add NET_RAW --sysctl net.ipv6.conf.all.disable_ipv6=1 \
  --env-file "$TOKEN_FILE" \
  -v "$HERE:/agent/clarifier:ro" \
  -v "$OUT:/out" \
  --entrypoint /agent/clarifier/clarifier-entrypoint.sh \
  "$IMAGE" node /agent/clarifier/chat.mjs --model "$MODEL" --out /out/ "${EFFORT[@]}"
