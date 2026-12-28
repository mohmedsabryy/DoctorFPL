"""Environment configuration for DoctorFPL Optimizer & xP/xMins Pipeline."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from dotenv import load_dotenv

# Auto-load root `.env` (Next.js workspace) and optional service-local `.env`
_SERVICE_ROOT = Path(__file__).resolve().parent.parent
_REPO_ROOT = _SERVICE_ROOT.parent.parent
load_dotenv(_REPO_ROOT / ".env", override=False)
load_dotenv(_SERVICE_ROOT / ".env", override=True)

_PRISMA_ONLY_DB_PARAMS = frozenset(
    {"pgbouncer", "connection_limit", "pool_timeout", "schema"}
)


def _clean_db_url(raw: str) -> str:
    """Ensure Neon/Postgres URL works cleanly with psycopg3 (strip Prisma-only query params)."""
    url = raw.strip()
    if not url or "?" not in url:
        return url
    parts = urlsplit(url)
    filtered = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if k.lower() not in _PRISMA_ONLY_DB_PARAMS
    ]
    return urlunsplit(
        (parts.scheme, parts.netloc, parts.path, urlencode(filtered), parts.fragment)
    )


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
    max_concurrent_solves: int
    suggest_cache_ttl_sec: int
    suggest_cache_max_entries: int
    admin_overrides_path: str


def _default_max_concurrent_solves() -> int:
    raw = os.getenv("OPTIMIZER_MAX_CONCURRENT_SOLVES", "").strip()
    if raw:
        try:
            return max(1, min(16, int(raw)))
        except ValueError:
            pass
    vcpus = os.cpu_count() or 2
    workers = max(1, int(os.getenv("OPTIMIZER_WORKERS", "2") or "2"))
    # Match server vCPUs per worker cleanly so deadline spikes never thrash CPU or starve FastAPI
    return max(1, min(4, max(1, vcpus // workers)))


def get_settings() -> Settings:
    db_url = _clean_db_url(os.getenv("DATABASE_URL", ""))
    direct_url = _clean_db_url(os.getenv("DIRECT_URL", "") or db_url)
    default_overrides_path = str(
        Path(__file__).resolve().parent / "data" / "admin_overrides.json"
    )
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
        max_concurrent_solves=_default_max_concurrent_solves(),
        suggest_cache_ttl_sec=max(30, int(os.getenv("SUGGEST_CACHE_TTL_SEC", "1800"))),
        suggest_cache_max_entries=max(64, int(os.getenv("SUGGEST_CACHE_MAX_ENTRIES", "1000"))),
        admin_overrides_path=os.getenv("ADMIN_OVERRIDES_PATH", "").strip() or default_overrides_path,
    )
