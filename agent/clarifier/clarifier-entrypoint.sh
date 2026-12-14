#!/bin/bash
# The clarifier's container (D33). Runs as root only to set up the firewall (only
# api.anthropic.com is reachable), then runs the given command as `node`. The clarifier's own
# files are mounted read-only at /agent/clarifier; the only writable place is /out.
set -euo pipefail

/usr/local/bin/init-firewall.sh 2>/dev/null

cd /out
exec setpriv --reuid=node --regid=node --init-groups --inh-caps=-all --bounding-set=-all \
  env HOME=/home/node "$@"
