"""Environment configuration for DoctorFPL Optimizer & xP/xMins Pipeline."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

# Auto-load root `.env` (Next.js workspace) and optional service-local `.env`
_SERVICE_ROOT = Path(__file__).resolve().parent.parent
_REPO_ROOT = _SERVICE_ROOT.parent.parent
load_dotenv(_REPO_ROOT / ".env", override=False)
load_dotenv(_SERVICE_ROOT / ".env", override=True)


def _clean_db_url(raw: str) -> str:
    """Ensure Neon/Postgres URL works cleanly with psycopg3."""
    url = raw.strip()
    # Strip Prisma-specific query flags if present
    for bad in ("&pgbouncer=true", "?pgbouncer=true&", "?pgbouncer=true"):
        url = url.replace(bad, "?" if bad.endswith("&") else "")
    return url


@dataclass(frozen=True)
class Settings:
    database_url: str
    direct_database_url: str
    local_redis_url: str | None
    upstash_redis_rest_url: str | None
    upstash_redis_rest_token: str | None
    api_football_key: str | None
    api_football_base_url: str
    optimizer_internal_secret: str
    optimizer_reload_url: str | None
    horizon_gws: int
    pipeline_lock_ttl_sec: int


def get_settings() -> Settings:
    db_url = _clean_db_url(os.getenv("DATABASE_URL", ""))
    direct_url = _clean_db_url(os.getenv("DIRECT_URL", "") or db_url)
    return Settings(
        database_url=db_url,
        direct_database_url=direct_url,
        local_redis_url=os.getenv("LOCAL_REDIS_URL") or os.getenv("REDIS_URL") or None,
        upstash_redis_rest_url=os.getenv("UPSTASH_REDIS_REST_URL") or None,
        upstash_redis_rest_token=os.getenv("UPSTASH_REDIS_REST_TOKEN") or None,
        api_football_key=(
            os.getenv("API_FOOTBALL_KEY")
            or os.getenv("APIFOOTBALL_KEY")
            or os.getenv("RAPIDAPI_FOOTBALL_KEY")
            or None
        ),
        api_football_base_url=os.getenv(
            "API_FOOTBALL_BASE_URL", "https://v3.football.api-sports.io"
        ).rstrip("/"),
        optimizer_internal_secret=os.getenv(
            "OPTIMIZER_INTERNAL_SECRET",
            os.getenv("CRON_SECRET", "dev-local-optimizer-secret"),
        ),
        optimizer_reload_url=os.getenv("OPTIMIZER_RELOAD_URL") or None,
        horizon_gws=max(5, int(os.getenv("XPTS_HORIZON_GWS", "8"))),
        pipeline_lock_ttl_sec=int(os.getenv("XPTS_LOCK_TTL_SEC", "300")),
    )
