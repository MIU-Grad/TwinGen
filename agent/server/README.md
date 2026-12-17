# The agent server

The local process behind the **Station Builder** page (`agent.html`, `src/agent-ui/`: the
four-step wizard from Yehia's `Agentic-Workflow` branch, D38). It runs the pipeline built so far (clarifier,
spec writer, builder, automatic checks, review loop) and keeps the crew settings (D17). The page
only shows the work and sends what you decide: it never holds a key or calls a model itself. See
`docs/STATION_BUILDER_AGENT.md`, sections 13 and 23, and D38.

```bash
npm run agent      # http://127.0.0.1:5175/agent-api; then npm run dev and open the Station Builder
```

The Vite dev server forwards `/agent-api` to it. Open http://localhost:5173/agent.html (or the
twin's **Station Builder** button): `#/crew`, `#/brief`, `#/documents`, `#/build` open one step.
The page keeps the build it is on in the browser; the builds themselves stay on the server.

## What runs where

| Role | Runs | How |
| --- | --- | --- |
| Clarifier | a chat container per build, `twingen-agent-<id>` (1 core, 1 GB) | `sandbox-worker.mjs` inside it, kept for 10 idle minutes; the Claude session is saved in `agent/builds/<id>/claude-home` so a conversation survives a restart |
| Spec writer | the same container, one call at a time | the spec writer's own checks and repairs run in the server |
| Builder | `agent/pilot/run-pilot.sh` (4 cores, 6 GB, 45 min) | needs 7 GB of free memory; the transcript is followed live |
| Fixer and visual reviewer | `agent/review/run-loop.sh` | at most 2 fix rounds (D32) |
| Automatic checks | inside the build (`npm run verify`) | local, free |

Only one live build or review runs at a time. Every container is the pilot's sandbox image:
offline except for api.anthropic.com, signed in with the subscription token in
`~/.config/twingen-pilot/token.env` (agent/pilot/README.md has the one-time setup).

The server brings that image up to date as it starts, in the background (`docker build`, from
Docker's cache in seconds). After a change to `package.json` or `package-lock.json` the build
reinstalls the packages and Chromium, which takes several minutes. The server keeps answering
meanwhile; a chat that arrives before the image is ready waits for the same build, and the page
says "Preparing the sandbox" until it is done.

## Mock mode (D18)

Any role can be put on **Mock** in Crew: it replays a saved run from `agent/mock/` instead of
calling Claude, for free, and the real checks still run on what it replays. Mock needs no Docker
and no token, so the whole flow can be tried (and demonstrated) on any machine. The saved runs are
listed and remade in `agent/mock/README.md`.

## Files

| Path | What it is | In git |
| --- | --- | --- |
| `agent/config/crew.json` | the crew settings, written by the Crew screen | no (per machine) |
| `agent/config/prices.json` | API prices used for every cost shown | yes |
| `agent/builds/<id>/build.json` | one build: conversation, spec revisions, build and review records, a ledger of every call with its model, effort and cost | no |
| `agent/builds/<id>/spec.approved.json` | the spec as approved, what the builder gets | no |

## The API

`server.mjs` lists every route at the top. In short: `GET /health`, `GET|PUT /crew`,
`GET /stations`, `GET|POST /builds`, `GET|DELETE /builds/:id`, `POST /builds/:id/<action>`
(clarifier, spec, build and review actions), `GET /events?build=<id>` (server-sent events) and
`GET /file?path=` (screenshots and notes from run records, image and text files in the run folders only).
An action that would collide with work already running answers 409.

## Under docker compose

With Docker Desktop (Windows, macOS) `docker compose up` and `npm run agent` are all that is needed,
once the app container knows where the server is. Put this in `docker-compose.override.yml` beside
`docker-compose.yml` (compose reads it by itself; the polling is for Windows, where file changes don't
reach the container):

```yaml
services:
  app:
    environment:
      TWINGEN_AGENT_URL: "http://host.docker.internal:5175"
      CHOKIDAR_USEPOLLING: "true"
      CHOKIDAR_INTERVAL: "1000"
```

On Linux the container can't reach a server that listens on the host's 127.0.0.1. Either run
`npm run dev` on the host, or start the server on the Docker bridge address and point the dev server
at it:

```bash
TWINGEN_AGENT_HOST=172.17.0.1 npm run agent
# docker-compose.yml, service app: environment TWINGEN_AGENT_URL=http://172.17.0.1:5175
```

Never set `TWINGEN_AGENT_HOST=0.0.0.0`: anyone on the network could then start runs on your
subscription.

## The part editor

*Edit line* in the 3D view (D46, section 27 of docs/STATION_BUILDER_AGENT.md) works on any generated
line through `/agent-api/lines/<line>` (`agent/editor/`). It doesn't use the sandbox: it runs Claude
Code of this computer, with your own sign-in and without any tools. It looks for `claude` on the PATH,
in `~/.local/bin` and in the VS Code extension; `TWINGEN_CLAUDE=<path>` names another. Versions being
edited are in `src/station/drafts/`, the list of them and the log of every edit with its cost in
`agent/edits/` (both git-ignored).

Hold Shift to choose several similar parts (all belts, say) and change them with one request (D48, section 29).

"Make this gripper a suction tool" is a replacement (D47, section 28): the agent designs the new part
itself on a workbench, which takes several minutes and costs more than a change of looks. To see its work it draws
pictures with Playwright's Chromium or, without that, the Edge or Chrome of this computer; when there is
none it works by measuring alone.

## Tests

`server.test.mjs` (in `npm test`): the crew rules, the record and transcript readers, the mock
replays through the real clarifier and spec checks, and the build stages.
