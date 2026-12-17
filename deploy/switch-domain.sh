#!/usr/bin/env bash
set -euo pipefail

# One-command domain switcher for DoctorFPL (e.g. when doctorfpl.com is ready).
# Usage: sudo /opt/doctorfpl/deploy/switch-domain.sh doctorfpl.com

DOMAIN="${1:-}"
if [[ -z "$DOMAIN" ]]; then
  echo "Usage: sudo $0 <domain>   (example: sudo $0 doctorfpl.com)" >&2
  exit 1
fi

DOMAIN="${DOMAIN#https://}"
DOMAIN="${DOMAIN#http://}"
DOMAIN="${DOMAIN%/}"
URL="https://${DOMAIN}"

WEB_ENV="/etc/doctorfpl/web.env"
ENGINE_ENV="/opt/doctorfpl/.env.engine"

update_env_key() {
  local file="$1"
  local key="$2"
  local val="$3"
  if grep -qE "^${key}=" "$file"; then
    sed -i "s|^${key}=.*|${key}=${val}|" "$file"
  else
    printf "\n%s=%s\n" "$key" "$val" >> "$file"
  fi
}

echo "[domain] Updating $WEB_ENV -> $URL"
update_env_key "$WEB_ENV" "NEXT_PUBLIC_APP_URL" "$URL"
update_env_key "$WEB_ENV" "BETTER_AUTH_URL" "$URL"
update_env_key "$WEB_ENV" "TRUSTED_ORIGINS" "https://www.${DOMAIN},https://doctorfpl.5-222-87-15.sslip.io"
chmod 600 "$WEB_ENV"
chown doctorfpl:doctorfpl "$WEB_ENV"

if [[ -f "$ENGINE_ENV" ]]; then
  echo "[domain] Updating $ENGINE_ENV -> $URL"
  update_env_key "$ENGINE_ENV" "ENGINE_APP_URL" "$URL"
  chmod 600 "$ENGINE_ENV"
  chown doctorfpl:doctorfpl "$ENGINE_ENV"
fi

echo "[domain] Writing /etc/caddy/Caddyfile for $DOMAIN + www.$DOMAIN..."
cat > /etc/caddy/Caddyfile <<EOF
www.${DOMAIN} {
	redir https://${DOMAIN}{uri} permanent
}

${DOMAIN} {
	encode zstd gzip

	header {
		Strict-Transport-Security "max-age=31536000; includeSubDomains"
		X-Content-Type-Options "nosniff"
		Referrer-Policy "strict-origin-when-cross-origin"
		-Server
	}

	@static path /_next/static/* /images/* /fonts/* /favicon.ico /icon.svg /logo.svg /logo-icon.svg
	header @static Cache-Control "public, max-age=31536000, immutable"

	reverse_proxy 127.0.0.1:3000 {
		header_up X-Real-IP {remote_host}
		# Strip client-spoofed CF-Connecting-IP when serving directly without Cloudflare proxy.
		# If Cloudflare orange-cloud proxy is enabled later, remove this line and set TRUST_CLOUDFLARE_PROXY=true.
		header_up -CF-Connecting-IP
	}
}
EOF

caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy

echo "[domain] Rebuilding web app with new NEXT_PUBLIC_APP_URL..."
/opt/doctorfpl/deploy/deploy-vps.sh

echo "[domain] Restarting doctorfpl-engine..."
systemctl restart doctorfpl-engine.service

# Update Telegram Bot Webhook if configured
TG_TOKEN="$(grep -E '^TELEGRAM_BOT_TOKEN=' "$WEB_ENV" | head -n1 | cut -d= -f2- | tr -d '\r"' | xargs || true)"
TG_SECRET="$(grep -E '^TELEGRAM_WEBHOOK_SECRET=' "$WEB_ENV" | head -n1 | cut -d= -f2- | tr -d '\r"' | xargs || true)"
if [[ -n "$TG_TOKEN" ]]; then
  echo "[domain] Updating Telegram webhook -> ${URL}/api/telegram/webhook"
  if [[ -n "$TG_SECRET" ]]; then
    curl -sS -X POST "https://api.telegram.org/bot${TG_TOKEN}/setWebhook" \
      -d "url=${URL}/api/telegram/webhook" \
      -d "secret_token=${TG_SECRET}"
  else
    curl -sS -X POST "https://api.telegram.org/bot${TG_TOKEN}/setWebhook" \
      -d "url=${URL}/api/telegram/webhook"
  fi
  echo ""
fi

echo "[domain] Done! Site is live at ${URL}"
echo "[domain] Remember to add these OAuth redirect URIs in Google & Facebook Consoles:"
echo "  Google:   ${URL}/api/auth/callback/google"
echo "  Facebook: ${URL}/api/auth/callback/facebook"
