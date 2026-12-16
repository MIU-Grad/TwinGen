# The pilot's sandbox (D28 (5)): Claude Code plus everything it needs to check its own work
# (Node with the project's packages, Vite, Playwright's Chromium). Built from the repo root:
#   docker build -t twingen-pilot -f agent/pilot/Dockerfile .
# Dockerfile.dockerignore keeps the build context to the package files and these scripts.
# Based on Anthropic's reference dev container for Claude Code (firewall, non-root user).
FROM node:22-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends iptables ipset dnsutils curl rsync procps ca-certificates \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g @anthropic-ai/claude-code

WORKDIR /work
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright
RUN npx playwright install --with-deps chromium
# Mesa's Vulkan driver: lets verify draw on a lent graphics card (agent/pilot/gpu.sh). Headless
# Chromium without a display reaches the GPU only through ANGLE's native Vulkan back end.
RUN apt-get update \
  && apt-get install -y --no-install-recommends mesa-vulkan-drivers libvulkan1 \
  && rm -rf /var/lib/apt/lists/*
# Python and SimPy for the simulation models (D46): the Sim validator runs a model here, with no
# network (agent/sim/python.mjs). sim/ is mounted read-only at /sim when a model runs.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-venv \
  && rm -rf /var/lib/apt/lists/* \
  && python3 -m venv /opt/twinsim \
  && /opt/twinsim/bin/pip install --no-cache-dir simpy==4.1.2
# Vite's caches are the only writable places under node_modules.
RUN mkdir -p node_modules/.vite node_modules/.vite-temp && chown node:node node_modules/.vite node_modules/.vite-temp

COPY agent/pilot/init-firewall.sh agent/pilot/entrypoint.sh agent/pilot/grant-gpu.sh /usr/local/bin/
RUN chmod 755 /usr/local/bin/init-firewall.sh /usr/local/bin/entrypoint.sh /usr/local/bin/grant-gpu.sh

# The container is already capped (4 cores, 6 GB), so verify doesn't need systemd-run.
ENV TWINGEN_VERIFY_CAPPED=1 \
    DISABLE_AUTOUPDATER=1 \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
    DISABLE_TELEMETRY=1 \
    DISABLE_ERROR_REPORTING=1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
