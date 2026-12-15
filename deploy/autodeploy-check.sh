#!/usr/bin/env bash
set -euo pipefail

# Pull-based GitOps watcher: checks origin/main every minute via `git ls-remote`
# and triggers zero-downtime deploy only when a new commit appears.

ENGINE_DIR="/opt/doctorfpl"
STATE_FILE="/var/lib/doctorfpl-web-deployed.sha"
BRANCH="${DEPLOY_BRANCH:-main}"

REMOTE_SHA="$(sudo -u doctorfpl git -C "$ENGINE_DIR" ls-remote origin "refs/heads/$BRANCH" | awk '{print $1}')"
if [[ -z "$REMOTE_SHA" ]]; then
  echo "[autodeploy] Could not resolve origin/$BRANCH — skipping."
  exit 0
fi

DEPLOYED_SHA=""
if [[ -f "$STATE_FILE" ]]; then
  DEPLOYED_SHA="$(tr -d '[:space:]' < "$STATE_FILE")"
fi

if [[ "$REMOTE_SHA" == "$DEPLOYED_SHA" ]]; then
  exit 0
fi

echo "[autodeploy] Detected new commit on origin/$BRANCH: ${DEPLOYED_SHA:-none} -> $REMOTE_SHA"
exec /opt/doctorfpl/deploy/deploy-vps.sh
