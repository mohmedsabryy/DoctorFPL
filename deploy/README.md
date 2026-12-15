# DoctorFPL Hetzner VPS Production Deployment (`CAX11` ARM64)

Runs both the **Next.js 15 web application (`doctorfpl-web.service`)** and the **Standalone Live Rank Engine (`doctorfpl-engine.service`)** on the same Hetzner Cloud `CAX11` (`5.222.87.15`, ARM64, 2 vCPU, 4 GB RAM, 40 GB SSD, 20 TB traffic).

## Architecture
- **Reverse Proxy & Auto-HTTPS:** `Caddy` listening on ports `80` and `443`, proxying to `127.0.0.1:3000` with `X-Real-IP {remote_host}`, Zstd/Gzip compression, and immutable static caching.
- **Zero-Downtime Blue/Green Slots:** `/opt/doctorfpl-web-a` and `/opt/doctorfpl-web-b` switched atomically via `/opt/doctorfpl-web-current`, with automatic rollback if `http://127.0.0.1:3000/api/health` does not return `200`.
- **GitOps Auto-Deploy:** `doctorfpl-autodeploy.timer` checks `origin/main` every 60 seconds and deploys automatically whenever a new commit is pushed.
- **Local Zero-Cost Crons:** Root crontab invokes `/opt/doctorfpl/deploy/run-cron.sh` against `http://127.0.0.1:3000/api/cron/*` with `CRON_SECRET`.
- **Shared Production Secrets:** `/etc/doctorfpl/web.env` (`chmod 600`, owned by `doctorfpl`).
- **Persistent Uploads:** `/var/lib/doctorfpl-uploads` symlinked into both web slots as `.local-uploads` (backed by Neon `Media` fallback).

## Switching to `doctorfpl.com` Later
1. Point `A` records for `@` (`doctorfpl.com`) and `www` to `5.222.87.15` (with Cloudflare DNS proxy optional; if proxied, set Cloudflare SSL mode to **Full (strict)**).
2. Run on the VPS:
   ```bash
   sudo /opt/doctorfpl/deploy/switch-domain.sh doctorfpl.com
   ```
3. Add `https://doctorfpl.com/api/auth/callback/google` and `https://doctorfpl.com/api/auth/callback/facebook` in Google Cloud Console & Meta Developer Console.

## Useful Commands on VPS
- Manual instant deploy: `sudo /opt/doctorfpl/deploy/deploy-vps.sh`
- Web logs: `journalctl -u doctorfpl-web -f`
- Engine logs: `journalctl -u doctorfpl-engine -f`
- Auto-deploy logs: `journalctl -u doctorfpl-autodeploy -n 50`
- Service health: `curl -s http://127.0.0.1:3000/api/health`
