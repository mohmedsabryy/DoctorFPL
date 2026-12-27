"""Redis coordination helper: Local Redis (primary on Hetzner) + Upstash REST fallback.

Handles:
- Distributed pipeline lock (`SET NX EX` with token-safe Lua/compare release)
- Active `data_version` pointer + `PUBLISH xpts:reload` for multi-worker uvicorn sync
- General JSON get/set caching (e.g. tournament-level API-Football daily cache)
"""

from __future__ import annotations

import json
import logging
import secrets
from typing import Any

import httpx
import redis

from .config import Settings, get_settings

logger = logging.getLogger(__name__)

XPTS_ACTIVE_VERSION_KEY = "xpts:active_version:v1"
XPTS_RELOAD_CHANNEL = "xpts:reload"
XPTS_PIPELINE_LOCK_KEY = "lock:xpts:pipeline:v1"


class RedisCoordinator:
    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self._local: redis.Redis | None = None
        self._init_local()

    def _init_local(self) -> None:
        if not self.settings.local_redis_url:
            return
        try:
            client = redis.from_url(
                self.settings.local_redis_url,
                decode_responses=True,
                socket_connect_timeout=1.5,
                socket_timeout=2.0,
            )
            client.ping()
            self._local = client
        except Exception as exc:
            logger.warning("Local Redis unavailable (%s); using fallback.", exc)
            self._local = None

    @property
    def has_local_redis(self) -> bool:
        return self._local is not None

    @property
    def has_upstash(self) -> bool:
        return bool(
            self.settings.upstash_redis_rest_url
            and self.settings.upstash_redis_rest_token
        )

    def _upstash_cmd(self, command: list[Any]) -> Any:
        if not self.has_upstash:
            return None
        try:
            resp = httpx.post(
                self.settings.upstash_redis_rest_url,  # type: ignore[arg-type]
                headers={
                    "Authorization": f"Bearer {self.settings.upstash_redis_rest_token}",
                    "Content-Type": "application/json",
                },
                json=command,
                timeout=4.0,
            )
            if resp.status_code == 200:
                return resp.json().get("result")
        except Exception as exc:
            logger.warning("Upstash REST command failed: %s", exc)
        return None

    def get_json(self, key: str) -> Any | None:
        raw: str | None = None
        if self._local is not None:
            try:
                raw = self._local.get(key)  # type: ignore[assignment]
            except Exception:
                raw = None
        elif self.has_upstash:
            res = self._upstash_cmd(["GET", key])
            raw = res if isinstance(res, str) else None
        if not raw:
            return None
        try:
            return json.loads(raw)
        except Exception:
            return None

    def set_json(self, key: str, value: Any, ttl_sec: int | None = None) -> bool:
        payload = json.dumps(value, separators=(",", ":"), ensure_ascii=False)
        if self._local is not None:
            try:
                if ttl_sec:
                    self._local.setex(key, ttl_sec, payload)
                else:
                    self._local.set(key, payload)
                return True
            except Exception:
                return False
        if self.has_upstash:
            cmd: list[Any] = ["SET", key, payload]
            if ttl_sec:
                cmd.extend(["EX", ttl_sec])
            return self._upstash_cmd(cmd) == "OK"
        return False

    def acquire_lock(self, key: str, ttl_sec: int = 300) -> str | None:
        """Acquires a distributed lock and returns an owner token (or None if held)."""
        token = secrets.token_hex(12)
        if self._local is not None:
            try:
                acquired = self._local.set(key, token, nx=True, ex=ttl_sec)
                return token if acquired else None
            except Exception:
                # Fail open if Redis is down so pipeline never silently hangs
                return token
        if self.has_upstash:
            res = self._upstash_cmd(["SET", key, token, "NX", "EX", ttl_sec])
            return token if res == "OK" else None
        return token

    def release_lock(self, key: str, token: str) -> None:
        """Releases lock strictly if token still matches."""
        if self._local is not None:
            lua = (
                "if redis.call('get', KEYS[1]) == ARGV[1] then "
                "return redis.call('del', KEYS[1]) else return 0 end"
            )
            try:
                self._local.eval(lua, 1, key, token)
            except Exception:
                pass
            return
        if self.has_upstash:
            cur = self._upstash_cmd(["GET", key])
            if cur == token:
                self._upstash_cmd(["DEL", key])

    def publish_active_version(self, data_version: str, meta: dict[str, Any]) -> None:
        """Stores active version in Redis and broadcasts reload to ALL uvicorn workers."""
        reload_token = str(meta.get("reloadToken") or data_version)
        self.set_json(XPTS_ACTIVE_VERSION_KEY, {"data_version": data_version, **meta})
        if self._local is not None:
            try:
                self._local.publish(XPTS_RELOAD_CHANNEL, f"{data_version}|{reload_token}")
            except Exception as exc:
                logger.warning("Failed to publish xpts reload event: %s", exc)
