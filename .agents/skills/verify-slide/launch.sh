#!/bin/sh
# Starts a local Worker (cf dev) for verification on its own port and state
# directory, so that several checkouts can run side by side. Stays in the
# foreground; stop it by killing this process. Other SLIDE_DEV_<NAME>
# variables set by the caller pass through to the Worker. A port in use makes
# it stop (--strictPort) instead of moving to the next one, so a script never
# talks to another session's server.
#
#   .agents/skills/verify-slide/launch.sh <port> <state directory>
set -eu
port=${1:?Name a port, such as 8811}
state=${2:?Name a directory for the local D1 and R2}
origin="http://localhost:$port"
node scripts/local-migrate.mjs "$state"
exec env SLIDE_PERSIST_TO="$state" \
  SLIDE_DEV_PUBLIC_ORIGIN="$origin" \
  SLIDE_DEV_CONTENT_ORIGIN="$origin" \
  SLIDE_DEV_BETTER_AUTH_SECRET="${SLIDE_DEV_BETTER_AUTH_SECRET:-local-demo-only-better-auth-secret-000000}" \
  SLIDE_DEV_MAIL_OUTBOX=on \
  pnpm exec cf dev -- -c vite.worker.config.ts --port "$port" --strictPort
