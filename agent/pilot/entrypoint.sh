#!/bin/bash
# Runs as root only to set up: the firewall, then the workspace. Claude Code runs as `node`.
#   /snapshot  the repo without .git, .env, docs, agent/, sim/, the original ST2 (read-only)
#   /work      the workspace: a root-owned copy of /snapshot, plus the image's node_modules
#   writable by the agent: src/station/generated/$PILOT_FOLDER/ and verify-out/ (both on the host)
#   a line (step 1.4): src/station/generated/$PILOT_LINE/line/ (the line spec) and, for a station
#   of the line, .../product/ are mounted read-only beside the folder being written
# PILOT_CHECK_ONLY=product: no agent; checks the line's product (npm run check:product) as `node`
# and writes verify-out/product/report.json (run-pilot.sh runs it after the product step).
set -euo pipefail
: "${PILOT_SLUG:?}" "${PILOT_MODEL:?}"
PILOT_FOLDER="${PILOT_FOLDER:-$PILOT_SLUG}"

/usr/local/bin/init-firewall.sh
/usr/local/bin/grant-gpu.sh

rsync -a --delete --chown=root:root --chmod=Dgo-w,Fgo-w \
  --exclude /node_modules --exclude /verify-out --exclude /src/station/generated \
  /snapshot/ /work/
chown root:root /work /work/src/station/generated
chmod 755 /work /work/src/station/generated

cd /work
if [ "${PILOT_CHECK_ONLY:-}" = product ]; then
  exec setpriv --reuid=node --regid=node --init-groups --inh-caps=-all --bounding-set=-all \
    env HOME=/home/node timeout 300 \
    node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/check-product.mjs "src/station/generated/${PILOT_LINE:?}" --out verify-out/product/report.json
fi

prompt="$(sed "s/{{SLUG}}/${PILOT_SLUG}/g" /pilot/PROMPT.md)"
prompt="${prompt//\{\{NAME\}\}/${PILOT_NAME:-ST2 · Frame Assembly (${PILOT_SLUG})}}"
prompt="${prompt//\{\{FOLDER\}\}/${PILOT_FOLDER}}"
prompt="${prompt//\{\{LINE\}\}/${PILOT_LINE:-}}"

exec setpriv --reuid=node --regid=node --init-groups --inh-caps=-all --bounding-set=-all \
  env HOME=/home/node \
  timeout --signal=TERM --kill-after=30s 45m \
  claude -p "$prompt" --model "$PILOT_MODEL" ${PILOT_EFFORT:+--effort "$PILOT_EFFORT"} --output-format stream-json --verbose \
    --dangerously-skip-permissions
