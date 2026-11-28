#!/usr/bin/env bash
# Generic SSH deployment helper for self-hosted Traceflow nodes.
# Usage:
#   TRACEFLOW_HOST="<server-ip-or-host>" ./deploy/push.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOST="${TRACEFLOW_HOST:-${1:-}}"
USER_NAME="${TRACEFLOW_USER:-root}"

if [ -z "$HOST" ]; then
  echo "Usage: TRACEFLOW_HOST=<host> [TRACEFLOW_USER=root] ./deploy/push.sh" >&2
  exit 1
fi

echo "[ssh] Verifying Docker Compose readiness on ${USER_NAME}@${HOST} ..."
ssh -o StrictHostKeyChecking=accept-new "${USER_NAME}@${HOST}" "docker compose version && mkdir -p /srv/traceflow/deploy && chmod 0750 /srv/traceflow"

echo "[rsync] Syncing source to ${USER_NAME}@${HOST}:/srv/traceflow/ ..."
rsync -az --delete --exclude '.git' --exclude '.env' "${REPO_ROOT}/" "${USER_NAME}@${HOST}:/srv/traceflow/"

echo "[deploy] Pulling pre-built GHCR image and starting stack (--no-build) ..."
ssh "${USER_NAME}@${HOST}" "umask 077 && touch /srv/traceflow/.env && chmod 0600 /srv/traceflow/.env && grep -q '^TRACEFLOW_ADMIN_TOKEN=' /srv/traceflow/.env || printf 'TRACEFLOW_ADMIN_TOKEN=%s\n' \"\$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')\" >> /srv/traceflow/.env && cd /srv/traceflow && docker compose pull && docker compose up -d --no-build --remove-orphans && sleep 2 && docker exec traceflow-caddy wget -qO- http://traceflowd:8090/healthz"
