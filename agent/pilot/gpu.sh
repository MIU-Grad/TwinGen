# Sourced by the scripts that start the sandbox (run-pilot.sh, agent/review/run-fix.sh and
# take-shots.sh): lends the container the computer's graphics card, so verify draws its
# screenshots in well under a second instead of 6–60 s in software.
#
#   GPU_ARGS   extra `docker run` arguments: the render node, its group id and TWINGEN_VERIFY_GPU=1
#   GPU_NOTE   one line saying which, for the script's log
#
# Only a render node is passed (drawing only: no display, no other devices), and only for drivers
# the image's Mesa runs headless (Intel i915/xe, AMD amdgpu; not nouveau). The container's memory
# cap doesn't cover memory the graphics driver allocates, so keep stations within their budget.
# TWINGEN_GPU=0 turns it off: software drawing, as before.
GPU_ARGS=()
GPU_NOTE="drawing in software (no usable graphics card, or TWINGEN_GPU=0)"
if [ "${TWINGEN_GPU:-1}" != 0 ]; then
  for node in /sys/class/drm/renderD*; do
    [ -e "$node" ] || continue
    driver="$(basename "$(readlink -f "$node/device/driver")")"
    device="/dev/dri/$(basename "$node")"
    case "$driver" in
      i915|xe|amdgpu)
        [ -r "$device" ] && [ -w "$device" ] || continue
        GPU_ARGS=(--device "$device" -e "TWINGEN_GPU_GID=$(stat -c %g "$device")" -e TWINGEN_VERIFY_GPU=1)
        GPU_NOTE="drawing with the graphics card ($driver, $device)"
        break
        ;;
    esac
  done
fi
