# DoctorFPL Standalone Live Rank Engine (`Hetzner CX22`)

High-speed in-memory **Structure-of-Arrays (SoA)** + **`O(N)` Counting Histogram** + **`O(1)` Bitmask Auto-Sub** engine powering DoctorFPL's live rank ticks on **Cloudflare R2 + Free CDN**.

## Specs & Performance
- **Recommended VPS:** Hetzner Cloud `CX22` (Ubuntu 24.04 LTS · 2 vCPU · 4 GB RAM · Falkenstein/Nuremberg · ~€3.79/mo)
- **RAM Usage:** `~10.5 MB` for 250,000 squads (`~43 bytes/squad`), `< 150 MB` total Node process RSS
- **Eval Speed:** `~40–80ms` for 250,000 squads including exact Top 10k (`10,000 / 10,000`), 18 Near-Rank bands, DGW auto-subs, VC failover, and provisional BPS bonus
- **Zero-Downtime Failover:** If the engine stops for > 120s, browsers automatically fall back to `/api/live/tick` on Vercel while Telegram sends an instant admin alert.

## 5-Command Hetzner Deployment

1. **Install Node 22 & create service user:**
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs git
sudo useradd -m -s /bin/bash doctorfpl
```

2. **Clone repo & install dependencies:**
```bash
sudo mkdir -p /opt/doctorfpl /var/lib/doctorfpl-engine
sudo chown -R doctorfpl:doctorfpl /opt/doctorfpl /var/lib/doctorfpl-engine
sudo -u doctorfpl git clone <YOUR_REPO_URL> /opt/doctorfpl
cd /opt/doctorfpl && sudo -u doctorfpl npm ci
```

3. **Create `/opt/doctorfpl/.env.engine`:**
```env
R2_ACCOUNT_ID=your_cloudflare_account_id
R2_ACCESS_KEY_ID=your_r2_access_key_id
R2_SECRET_ACCESS_KEY=your_r2_secret_access_key
R2_BUCKET_NAME=doctorfpl-live
ENGINE_DATA_DIR=/var/lib/doctorfpl-engine
ENGINE_TARGET_SQUADS=100000
ENGINE_CONCURRENCY=20
ENGINE_TARGET_RPS=75
ENGINE_ACTIVE_TICK_MS=15000
ENGINE_IDLE_TICK_MS=180000
TELEGRAM_BOT_TOKEN=optional_bot_token
ENGINE_TELEGRAM_CHAT_ID=optional_admin_chat_id
# Enable Personal Bot Real-Time Matchday Alerts (zero-Postgres subscriber sync):
ENGINE_APP_URL=https://doctorfpl.com
CRON_SECRET=same_cron_secret_as_vercel
ENGINE_ALERT_DEBOUNCE_MS=40000
```

4. **Dry-run one tick to verify R2 upload:**
```bash
sudo -u doctorfpl env $(grep -v '^#' /opt/doctorfpl/.env.engine | xargs) npx tsx engine/src/live-loop.ts --once
```

5. **Install & start `systemd` service:**
```bash
sudo cp /opt/doctorfpl/engine/systemd/doctorfpl-engine.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now doctorfpl-engine
sudo journalctl -u doctorfpl-engine -f
```
