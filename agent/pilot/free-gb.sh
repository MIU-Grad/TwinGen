# Sourced by the scripts that start the sandbox (run-pilot.sh, agent/review/run-fix.sh and
# take-shots.sh): sets FREE_GB, the whole gigabytes of memory the sandbox can use.
#
# Linux: the memory available on this computer (/proc/meminfo), where the containers run.
# macOS and Windows: Docker Desktop runs the containers in its own virtual machine, so the figure
# that counts is that machine's memory (Docker Desktop → Settings → Resources), not the host's.
if [ -r /proc/meminfo ]; then
  FREE_GB=$(awk '/MemAvailable/ { print int($2 / 1048576) }' /proc/meminfo)
else
  FREE_GB=$(docker info --format '{{.MemTotal}}' 2>/dev/null | awk '{ print int($1 / 1073741824) }')
fi
FREE_GB=${FREE_GB:-0}
