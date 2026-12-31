#!/usr/bin/env bash
set -euo pipefail

# Zero-downtime Blue/Green deployer for DoctorFPL Web on Hetzner CAX11 (ARM64).
#
# Layout:
#   /opt/doctorfpl              -> Engine checkout (runs doctorfpl-engine.service)
#   /opt/doctorfpl-web-a        -> Web slot A
#   /opt/doctorfpl-web-b        -> Web slot B
#   /opt/doctorfpl-web-current  -> Symlink to active web slot
#   /etc/doctorfpl/web.env      -> Shared production env (chmod 600, doctorfpl)
#   /var/lib/doctorfpl-uploads  -> Persistent local editorial uploads directory

LOCK_FILE="/run/doctorfpl-deploy.lock"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "[deploy] Another deploy is already running. Exiting."
  exit 0
fi

BRANCH="${DEPLOY_BRANCH:-main}"
ENV_FILE="/etc/doctorfpl/web.env"
UPLOADS_DIR="/var/lib/doctorfpl-uploads"
STATIC_CHUNK_ARCHIVE="/var/lib/doctorfpl-static-chunks"
STATIC_MIRROR_DIR="/var/lib/doctorfpl-static-mirror"
ENGINE_DIR="/opt/doctorfpl"
SLOT_A="/opt/doctorfpl-web-a"
SLOT_B="/opt/doctorfpl-web-b"
CURRENT_LINK="/opt/doctorfpl-web-current"
STATE_FILE="/var/lib/doctorfpl-web-deployed.sha"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "[deploy] ERROR: Missing $ENV_FILE" >&2
  exit 1
fi

REPO_URL="$(sudo -u doctorfpl git -C "$ENGINE_DIR" remote get-url origin)"
mkdir -p "$UPLOADS_DIR"
chown doctorfpl:doctorfpl "$UPLOADS_DIR"

# Determine active and target (inactive) slots
PREV_SLOT=""
if [[ -L "$CURRENT_LINK" ]]; then
  PREV_SLOT="$(readlink -f "$CURRENT_LINK" || true)"
fi

if [[ "$PREV_SLOT" == "$SLOT_A" ]]; then
  TARGET_SLOT="$SLOT_B"
else
  TARGET_SLOT="$SLOT_A"
fi

echo "[deploy] Active slot: ${PREV_SLOT:-none} -> Building in: $TARGET_SLOT (branch: $BRANCH)"

# Ensure target slot exists as a git clone
if [[ ! -d "$TARGET_SLOT/.git" ]]; then
  rm -rf "$TARGET_SLOT"
  mkdir -p "$TARGET_SLOT"
  chown doctorfpl:doctorfpl "$TARGET_SLOT"
  sudo -u doctorfpl git clone --branch "$BRANCH" --single-branch --reference-if-able "$ENGINE_DIR" "$REPO_URL" "$TARGET_SLOT"
fi

# Fetch and reset cleanly to origin/$BRANCH
PREV_LOCK_HASH=""
if [[ -f "$TARGET_SLOT/package-lock.json" ]]; then
  PREV_LOCK_HASH="$(sha256sum "$TARGET_SLOT/package-lock.json" | awk '{print $1}')"
fi

sudo -u doctorfpl git -C "$TARGET_SLOT" remote set-url origin "$REPO_URL"
sudo -u doctorfpl git -C "$TARGET_SLOT" fetch origin "$BRANCH" --prune
sudo -u doctorfpl git -C "$TARGET_SLOT" reset --hard "origin/$BRANCH"

NEW_SHA="$(sudo -u doctorfpl git -C "$TARGET_SLOT" rev-parse HEAD)"
NEW_LOCK_HASH="$(sha256sum "$TARGET_SLOT/package-lock.json" | awk '{print $1}')"

# Wire shared env and persistent uploads before build (NEXT_PUBLIC_* baked at build time)
ln -sfn "$ENV_FILE" "$TARGET_SLOT/.env"
rm -rf "$TARGET_SLOT/.local-uploads"
ln -sfn "$UPLOADS_DIR" "$TARGET_SLOT/.local-uploads"
chown -h doctorfpl:doctorfpl "$TARGET_SLOT/.env" "$TARGET_SLOT/.local-uploads"

# Install deps only if node_modules missing or package-lock.json changed
if [[ ! -d "$TARGET_SLOT/node_modules" || "$PREV_LOCK_HASH" != "$NEW_LOCK_HASH" ]]; then
  echo "[deploy] Installing npm dependencies in $TARGET_SLOT..."
  sudo -u doctorfpl bash -lc "cd '$TARGET_SLOT' && npm ci --prefer-offline --no-audit --no-fund"
else
  echo "[deploy] package-lock.json unchanged — skipping npm ci."
fi

echo "[deploy] Running prisma generate..."
sudo -u doctorfpl bash -lc "cd '$TARGET_SLOT' && npx prisma generate"

if [[ -d "$TARGET_SLOT/.next" ]]; then
  chown -R doctorfpl:doctorfpl "$TARGET_SLOT/.next"
fi

echo "[deploy] Running next build for commit $NEW_SHA..."
sudo -u doctorfpl bash -lc "cd '$TARGET_SLOT' && NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS='--max-old-space-size=2560' npm run build"

# Preserve content-hashed .next/static/{chunks,css,media} for 48 hours across deploys AND
# mirror the new build into STATIC_MIRROR_DIR BEFORE restarting worker 3000 so Caddy serves
# every new & recent chunk directly from disk with 200 OK (zero 404/502 Cloudflare poisoning!).
mkdir -p \
  "$STATIC_CHUNK_ARCHIVE/chunks" "$STATIC_CHUNK_ARCHIVE/css" "$STATIC_CHUNK_ARCHIVE/media" \
  "$STATIC_MIRROR_DIR/chunks" "$STATIC_MIRROR_DIR/css" "$STATIC_MIRROR_DIR/media"

if [[ -n "$PREV_SLOT" && -d "$PREV_SLOT/.next/static" ]]; then
  cp -rn "$PREV_SLOT/.next/static/chunks/." "$STATIC_CHUNK_ARCHIVE/chunks/" 2>/dev/null || true
  cp -rn "$PREV_SLOT/.next/static/css/." "$STATIC_CHUNK_ARCHIVE/css/" 2>/dev/null || true
  cp -rn "$PREV_SLOT/.next/static/media/." "$STATIC_CHUNK_ARCHIVE/media/" 2>/dev/null || true
fi
# Prune archived hashed assets older than 48 hours so disk usage stays bounded
find "$STATIC_CHUNK_ARCHIVE" -type f -mmin +2880 -delete 2>/dev/null || true
# Merge archived hashed files into the new build WITHOUT overwriting fresh files
if [[ -d "$TARGET_SLOT/.next/static" ]]; then
  cp -rn "$STATIC_CHUNK_ARCHIVE/chunks/." "$TARGET_SLOT/.next/static/chunks/" 2>/dev/null || true
  cp -rn "$STATIC_CHUNK_ARCHIVE/css/." "$TARGET_SLOT/.next/static/css/" 2>/dev/null || true
  cp -rn "$STATIC_CHUNK_ARCHIVE/media/." "$TARGET_SLOT/.next/static/media/" 2>/dev/null || true
  # Save current build's hashed assets into the archive for the NEXT deploy
  cp -rn "$TARGET_SLOT/.next/static/chunks/." "$STATIC_CHUNK_ARCHIVE/chunks/" 2>/dev/null || true
  cp -rn "$TARGET_SLOT/.next/static/css/." "$STATIC_CHUNK_ARCHIVE/css/" 2>/dev/null || true
  cp -rn "$TARGET_SLOT/.next/static/media/." "$STATIC_CHUNK_ARCHIVE/media/" 2>/dev/null || true
  # Belt-and-suspenders: also copy new chunks into PREV_SLOT before worker 3000 restarts
  if [[ -n "$PREV_SLOT" && -d "$PREV_SLOT/.next/static" ]]; then
    cp -rn "$TARGET_SLOT/.next/static/chunks/." "$PREV_SLOT/.next/static/chunks/" 2>/dev/null || true
    cp -rn "$TARGET_SLOT/.next/static/css/." "$PREV_SLOT/.next/static/css/" 2>/dev/null || true
    cp -rn "$TARGET_SLOT/.next/static/media/." "$PREV_SLOT/.next/static/media/" 2>/dev/null || true
  fi
  # Publish complete static tree to Caddy's direct disk mirror BEFORE touching any worker
  cp -r "$TARGET_SLOT/.next/static/." "$STATIC_MIRROR_DIR/"
  find "$STATIC_MIRROR_DIR" -type f -mmin +2880 -delete 2>/dev/null || true
  # Re-copy fresh build files after prune to guarantee 100% current-build coverage
  cp -r "$TARGET_SLOT/.next/static/." "$STATIC_MIRROR_DIR/"
fi
chown -R doctorfpl:doctorfpl "$STATIC_CHUNK_ARCHIVE" "$STATIC_MIRROR_DIR" "$TARGET_SLOT/.next/static"
if [[ -n "$PREV_SLOT" && -d "$PREV_SLOT/.next/static" ]]; then
  chown -R doctorfpl:doctorfpl "$PREV_SLOT/.next/static"
fi
chmod -R a+rX "$STATIC_MIRROR_DIR"

# Sync /opt/doctorfpl & restart Python optimizer BEFORE restarting web so Next.js never caches pre-restart solver responses!
ENGINE_OLD_SHA="$(sudo -u doctorfpl git -C "$ENGINE_DIR" rev-parse HEAD)"
if [[ "$ENGINE_OLD_SHA" != "$NEW_SHA" ]]; then
  ENGINE_PREV_LOCK="$(sha256sum "$ENGINE_DIR/package-lock.json" | awk '{print $1}')"
  sudo -u doctorfpl git -C "$ENGINE_DIR" fetch origin "$BRANCH" --prune
  CHANGED_FILES="$(sudo -u doctorfpl git -C "$ENGINE_DIR" diff --name-only "$ENGINE_OLD_SHA" "origin/$BRANCH" || true)"
  sudo -u doctorfpl git -C "$ENGINE_DIR" reset --hard "origin/$BRANCH"
  chmod +x "$ENGINE_DIR"/deploy/*.sh 2>/dev/null || true
  ENGINE_NEW_LOCK="$(sha256sum "$ENGINE_DIR/package-lock.json" | awk '{print $1}')"
  if [[ "$ENGINE_PREV_LOCK" != "$ENGINE_NEW_LOCK" ]]; then
    sudo -u doctorfpl bash -lc "cd '$ENGINE_DIR' && npm ci --prefer-offline --no-audit --no-fund"
  fi
  if echo "$CHANGED_FILES" | grep -qE '^(engine/|src/lib/|src/server/services/live-alert|package-lock\.json)'; then
    echo "[deploy] Engine-related files changed — restarting doctorfpl-engine.service..."
    systemctl restart doctorfpl-engine.service
  fi
  if echo "$CHANGED_FILES" | grep -qE '^services/fpl-optimizer/'; then
    OPT_DIR="$ENGINE_DIR/services/fpl-optimizer"
    if [[ -d "$OPT_DIR/.venv" ]]; then
      if echo "$CHANGED_FILES" | grep -qE '^services/fpl-optimizer/requirements\.txt'; then
        echo "[deploy] Python optimizer requirements changed — updating .venv..."
        sudo -u doctorfpl "$OPT_DIR/.venv/bin/pip" install --no-cache-dir -r "$OPT_DIR/requirements.txt"
      fi
      if echo "$CHANGED_FILES" | grep -qE '^services/fpl-optimizer/systemd/'; then
        echo "[deploy] Python optimizer systemd units changed — syncing & reloading daemon..."
        cp "$OPT_DIR"/systemd/doctorfpl-*.service /etc/systemd/system/
        cp "$OPT_DIR"/systemd/doctorfpl-*.timer /etc/systemd/system/
        systemctl daemon-reload
        systemctl restart doctorfpl-top1k-cron.timer doctorfpl-xpts-cron.timer 2>/dev/null || true
      fi
      if systemctl is-enabled --quiet doctorfpl-optimizer.service 2>/dev/null; then
        echo "[deploy] Python optimizer files changed — restarting doctorfpl-optimizer.service..."
        systemctl restart doctorfpl-optimizer.service
      fi
    fi
  fi
fi

# Atomically switch symlink and perform rolling restart (multi-instance) or single restart
ln -sfn "$TARGET_SLOT" "$CURRENT_LINK"
chown -h doctorfpl:doctorfpl "$CURRENT_LINK"

wait_for_port() {
  local port="$1"
  for i in $(seq 1 30); do
    local code
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:${port}/api/health" || echo 000)"
    if [[ "$code" == "200" ]]; then
      return 0
    fi
    sleep 1
  done
  return 1
}

MULTI_PORTS=()
for p in 3000 3001 3002 3003; do
  if systemctl is-enabled --quiet "doctorfpl-web@${p}.service" 2>/dev/null; then
    MULTI_PORTS+=("$p")
  fi
done

HEALTH_OK=1
if [[ "${#MULTI_PORTS[@]}" -gt 0 ]]; then
  echo "[deploy] Rolling restart across multi-instance web workers: ${MULTI_PORTS[*]}..."
  LAST_IDX=$((${#MULTI_PORTS[@]} - 1))
  for idx in "${!MULTI_PORTS[@]}"; do
    p="${MULTI_PORTS[$idx]}"
    echo "[deploy] Restarting doctorfpl-web@${p}.service..."
    systemctl restart "doctorfpl-web@${p}.service"
    if ! wait_for_port "$p"; then
      echo "[deploy] ERROR: Health check failed on port ${p}!" >&2
      HEALTH_OK=0
      break
    fi
    # Give Caddy (health_interval=3s, fail_duration=4s) time to mark this worker UP
    # before touching the next worker so >=3/4 upstreams stay healthy at every millisecond.
    if [[ "$idx" -lt "$LAST_IDX" ]]; then
      sleep 5
    fi
  done
else
  echo "[deploy] Restarting doctorfpl-web.service..."
  systemctl restart doctorfpl-web.service
  if ! wait_for_port 3000; then
    HEALTH_OK=0
  fi
fi

if [[ "$HEALTH_OK" != "1" ]]; then
  echo "[deploy] ERROR: Health check failed after restart!" >&2
  if [[ -n "$PREV_SLOT" && -d "$PREV_SLOT/.next" ]]; then
    echo "[deploy] Rolling back symlink to $PREV_SLOT..." >&2
    ln -sfn "$PREV_SLOT" "$CURRENT_LINK"
    chown -h doctorfpl:doctorfpl "$CURRENT_LINK"
    if [[ "${#MULTI_PORTS[@]}" -gt 0 ]]; then
      for p in "${MULTI_PORTS[@]}"; do
        systemctl restart "doctorfpl-web@${p}.service" || true
      done
    else
      systemctl restart doctorfpl-web.service
    fi
  fi
  exit 1
fi

echo "$NEW_SHA" > "$STATE_FILE"
echo "[deploy] Web deploy healthy! Active commit: $NEW_SHA ($TARGET_SLOT)"

echo "[deploy] Complete."
