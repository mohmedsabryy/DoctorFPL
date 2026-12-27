"""Lightweight PostgreSQL (psycopg3) helper for Neon & local Postgres on Hetzner."""

from __future__ import annotations

from contextlib import contextmanager
from typing import Iterator

import psycopg
from psycopg.rows import dict_row

from .config import get_settings


@contextmanager
def get_db_conn(*, direct: bool = False) -> Iterator[psycopg.Connection]:
    """Opens a short-lived psycopg3 dict_row connection."""
    settings = get_settings()
    dsn = settings.direct_database_url if direct else settings.database_url
    if not dsn:
        raise RuntimeError("DATABASE_URL is not configured in environment.")
    conn = psycopg.connect(dsn, row_factory=dict_row, connect_timeout=15)
    try:
        yield conn
    finally:
        conn.close()
