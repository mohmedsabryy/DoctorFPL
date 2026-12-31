#!/usr/bin/env bash
set -euo pipefail

# Invokes a local DoctorFPL `/api/cron/*` endpoint with CRON_SECRET over 127.0.0.1.
# Usage: run-cron.sh /api/cron/bootstrap

ROUTE="${1:-}"
if [[ -z "$ROUTE" ]]; then
  echo "Usage: $0 /api/cron/<route>" >&2
  exit 1
fi

ENV_FILE="/etc/doctorfpl/web.env"
CRON_SECRET="$(grep -E '^CRON_SECRET=' "$ENV_FILE" | head -n1 | cut -d= -f2- | tr -d '\r"' | xargs)"
if [[ -z "$CRON_SECRET" ]]; then
  echo "[cron] Missing CRON_SECRET in $ENV_FILE" >&2
  exit 1
fi

HTTP_CODE="000"
for PORT in 3000 3001 3002 3003; do
  HTTP_CODE="$(curl -sS -o /tmp/doctorfpl-cron-last.out -w '%{http_code}' \
    --connect-timeout 3 \
    --max-time 120 \
    -H "Authorization: Bearer ${CRON_SECRET}" \
    "http://127.0.0.1:${PORT}${ROUTE}" 2>/dev/null || echo 000)"
  if [[ "$HTTP_CODE" != "000" ]]; then
    break
  fi
done

if [[ "$HTTP_CODE" -lt 200 || "$HTTP_CODE" -ge 300 ]]; then
  echo "[cron] $ROUTE failed with HTTP $HTTP_CODE: $(head -c 300 /tmp/doctorfpl-cron-last.out 2>/dev/null || true)" >&2
  exit 1
fi
