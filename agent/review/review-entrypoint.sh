#!/bin/bash
# The visual reviewer's container (step 10, D32). Runs as root only to set up the firewall
# (only api.anthropic.com is reachable); Claude Code runs as `node` in /review, which holds the
# packet and nothing else: REVIEW.md, spec.json, shots/ (all read-only). Its only tools read files.
set -euo pipefail
: "${REVIEW_MODEL:?}"

/usr/local/bin/init-firewall.sh

cd /review
exec setpriv --reuid=node --regid=node --init-groups --inh-caps=-all --bounding-set=-all \
  env HOME=/home/node \
  timeout --signal=TERM --kill-after=30s 20m \
  claude -p "$(cat /agent/REVIEWER.md)" --model "$REVIEW_MODEL" ${REVIEW_EFFORT:+--effort "$REVIEW_EFFORT"} \
    --tools Read,Glob --permission-mode dontAsk \
    --json-schema "$(cat /agent/review.schema.json)" \
    --max-budget-usd 3 --no-session-persistence \
    --output-format stream-json --verbose
