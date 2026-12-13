#!/bin/bash
# Run as root inside the sandbox, before dropping to `node`: when the host lent a render node
# (agent/pilot/gpu.sh), `node` joins the group that owns it, so headless Chromium can draw on it.
set -euo pipefail
[ -n "${TWINGEN_GPU_GID:-}" ] || exit 0
getent group "$TWINGEN_GPU_GID" >/dev/null || groupadd -g "$TWINGEN_GPU_GID" hostgpu
usermod -aG "$(getent group "$TWINGEN_GPU_GID" | cut -d: -f1)" node
