#!/bin/bash
# Runs as root only to set up: the firewall, then the workspace. Claude Code runs as `node`.
#   /snapshot  the repo without .git, .env, docs, agent/, sim/, the original ST2 (read-only)
#   /work      the workspace: a root-owned copy of /snapshot, plus the image's node_modules
#   writable by the agent: src/station/generated/$PILOT_SLUG/ and verify-out/ (both on the host)
set -euo pipefail
: "${PILOT_SLUG:?}" "${PILOT_MODEL:?}"

/usr/local/bin/init-firewall.sh
/usr/local/bin/grant-gpu.sh

rsync -a --delete --chown=root:root --chmod=Dgo-w,Fgo-w \
  --exclude /node_modules --exclude /verify-out --exclude /src/station/generated \
  /snapshot/ /work/
chown root:root /work /work/src/station/generated
chmod 755 /work /work/src/station/generated

prompt="$(sed "s/{{SLUG}}/${PILOT_SLUG}/g" /pilot/PROMPT.md)"
prompt="${prompt//\{\{NAME\}\}/${PILOT_NAME:-ST2 · Frame Assembly (${PILOT_SLUG})}}"

cd /work
exec setpriv --reuid=node --regid=node --init-groups --inh-caps=-all --bounding-set=-all \
  env HOME=/home/node \
  timeout --signal=TERM --kill-after=30s 45m \
  claude -p "$prompt" --model "$PILOT_MODEL" ${PILOT_EFFORT:+--effort "$PILOT_EFFORT"} --output-format stream-json --verbose \
    --dangerously-skip-permissions
