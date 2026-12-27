# Hetzner VPS Production Deployment Guide (4GB RAM Safe)

> **Architecture on a single 4GB RAM Hetzner VPS:**
> - **Next.js (`doctorfpl.com`)**: `~1.0–1.4 GB`
> - **Python FastAPI + `highspy` (`127.0.0.1:8001`, 2 workers)**: `~90–140 MB` (`MemoryMax=512M`)
> - **Local Redis (`127.0.0.1:6379`)**: capped strictly at `256 MB` (`allkeys-lru`)
> - **Live Rank Engine + OS**: `~400–600 MB`
> - **Headroom**: `> 1.5 GB` free RAM even during GW deadline spikes.

---

## 1. Install & Cap Local Redis (`256 MB`, loopback-only)

```bash
sudo apt update && sudo apt install -y redis-server python3-venv python3-pip
```

Add these lines to `/etc/redis/redis.conf` (verify `bind 127.0.0.1 ::1` is active so Redis is never exposed publicly):

```conf
bind 127.0.0.1 ::1
protected-mode yes
maxmemory 256mb
maxmemory-policy allkeys-lru
save ""
appendonly no
```

Restart and verify:
```bash
sudo systemctl enable --now redis-server
redis-cli ping   # Expected: PONG
```

---

## 2. Configure `/etc/doctorfpl/web.env` (Hetzner Production)

Add these variables to `/etc/doctorfpl/web.env` (`chmod 600`, owned by `doctorfpl:doctorfpl`):

```env
# Internal Python FastAPI <-> Next.js bridge (loopback only!)
OPTIMIZER_SERVICE_URL="http://127.0.0.1:8001"
OPTIMIZER_RELOAD_URL="http://127.0.0.1:8001/internal/reload"
OPTIMIZER_INTERNAL_SECRET="<generate-with: openssl rand -hex 32>"
OPTIMIZER_PYTHON_BIN="/opt/doctorfpl/services/fpl-optimizer/.venv/bin/python"

# 6-GW Projection Horizon (default: 6)
XPTS_HORIZON_GWS="8"

# Optional: Enable later when switching from Upstash to local Redis on Hetzner
# LOCAL_REDIS_URL="redis://127.0.0.1:6379/0"

# Optional: Free API-Football key (100 req/day; pipeline uses <=5 req/day via 20h tournament cache)
API_FOOTBALL_KEY=""
```

---

## 3. Build the Lean Python Virtualenv (`/opt/doctorfpl/services/fpl-optimizer`)

```bash
cd /opt/doctorfpl/services/fpl-optimizer
sudo -u doctorfpl python3 -m venv .venv
sudo -u doctorfpl .venv/bin/pip install --upgrade pip
sudo -u doctorfpl .venv/bin/pip install -r requirements.txt

# Verify unit tests pass (20/20)
sudo -u doctorfpl .venv/bin/python -m pytest -q
```

---

## 4. Install & Enable `systemd` Service + Timers

```bash
sudo cp /opt/doctorfpl/services/fpl-optimizer/systemd/doctorfpl-*.service /etc/systemd/system/
sudo cp /opt/doctorfpl/services/fpl-optimizer/systemd/doctorfpl-*.timer /etc/systemd/system/
sudo systemctl daemon-reload

# Start FastAPI Optimizer Service (127.0.0.1:8001)
sudo systemctl enable --now doctorfpl-optimizer.service

# Enable automated 3x-daily xP pipeline & post-deadline Top 1,000 consensus crons
sudo systemctl enable --now doctorfpl-xpts-cron.timer
sudo systemctl enable --now doctorfpl-top1k-cron.timer
```

---

## 5. Health Check & Live Logs

```bash
# 1. Verify FastAPI Optimizer is healthy & loaded
curl -s http://127.0.0.1:8001/health | jq .

# 2. Verify active timers
systemctl list-timers 'doctorfpl-*'

# 3. Inspect live logs
journalctl -u doctorfpl-optimizer.service -n 50 --no-pager
journalctl -u doctorfpl-xpts-cron.service -n 50 --no-pager
```

---

## 6. Future Migration from Neon to Local PostgreSQL on Hetzner

When ready to move PostgreSQL onto Hetzner:
1. `pg_dump` from Neon `DIRECT_URL` → `pg_restore` into local PostgreSQL (`127.0.0.1:5432`).
2. Update `DATABASE_URL` and `DIRECT_URL` in `.env`.
3. `sudo systemctl restart doctorfpl-optimizer.service` + restart Next.js — **zero code changes required** in Python or Next.js.
