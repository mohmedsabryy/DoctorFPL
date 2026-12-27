"""2-Tier Suggest Response Cache (L1 In-Memory LRU + L2 Redis) for Deadline Spikes.

Keyed deterministically by:
  `(snapshot_version, reload_token, gw, squad_signature, bank, free_transfers, chip_mode, locked, excluded)`

Guarantees:
- Repeat clicks return in `< 1ms` from L1 in-memory LRU (or `~2ms` from Local Redis across workers),
  completely bypassing the HiGHS solver and asyncio concurrency semaphore.
- Automatic instant invalidation on `POST /internal/reload`: both L1 clearing AND `reload_token`
  version rotation guarantee stale recommendations (e.g. newly blacklisted players) are NEVER served.
"""

from __future__ import annotations

import hashlib
import json
import threading
import time
from collections import OrderedDict
from typing import Any

from .redis_client import RedisCoordinator
from .schemas import ChipMode, SquadSlotIn, SuggestTransfersResponse

SUGGEST_CACHE_KEY_PREFIX = "opt:py:suggest:v1"


def build_squad_signature(squad_slots: list[SquadSlotIn]) -> str:
    """Order-independent canonical squad signature incorporating exact selling prices."""
    pairs = sorted((int(s.player_id), int(s.selling_price)) for s in squad_slots)
    return ",".join(f"{pid}:{sp}" for pid, sp in pairs)


def build_suggest_cache_key(
    *,
    snapshot_version: str,
    reload_token: str | None,
    gw: int,
    squad_slots: list[SquadSlotIn],
    bank: int,
    free_transfers: int,
    chip_mode: ChipMode,
    locked_player_ids: list[int] | None = None,
    excluded_player_ids: list[int] | None = None,
) -> str:
    """Builds a compact deterministic cache key for `/suggest-transfers`."""
    squad_sig = build_squad_signature(squad_slots)
    locked_sig = ",".join(str(x) for x in sorted(set(locked_player_ids or ())))
    excl_sig = ",".join(str(x) for x in sorted(set(excluded_player_ids or ())))
    ver_tag = reload_token or snapshot_version
    raw = (
        f"{ver_tag}|gw={gw}|sq={squad_sig}|b={bank}|ft={free_transfers}"
        f"|cm={chip_mode}|lk={locked_sig}|ex={excl_sig}"
    )
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]
    return f"{SUGGEST_CACHE_KEY_PREFIX}:{snapshot_version}:{digest}"


class SuggestResponseCache:
    """Bounded thread-safe L1 LRU + optional L2 Redis JSON cache."""

    def __init__(
        self,
        redis_coord: RedisCoordinator | None = None,
        *,
        ttl_sec: int = 1800,
        max_l1_entries: int = 1000,
    ) -> None:
        self._redis = redis_coord
        self._ttl_sec = max(15, int(ttl_sec))
        self._max_l1_entries = max(64, int(max_l1_entries))
        self._lock = threading.Lock()
        # key -> (expires_at_monotonic, payload_dict)
        self._l1: OrderedDict[str, tuple[float, dict[str, Any]]] = OrderedDict()
        self.hits_l1: int = 0
        self.hits_l2: int = 0
        self.misses: int = 0

    @property
    def l1_size(self) -> int:
        with self._lock:
            return len(self._l1)

    def get(self, key: str) -> SuggestTransfersResponse | None:
        now = time.monotonic()
        with self._lock:
            entry = self._l1.get(key)
            if entry is not None:
                exp, payload = entry
                if exp > now:
                    self._l1.move_to_end(key)
                    self.hits_l1 += 1
                    return SuggestTransfersResponse.model_validate(payload)
                del self._l1[key]

        # L2 Redis lookup (only use fast local Redis in hot path; avoid slow Upstash REST on miss spikes)
        if self._redis is not None and self._redis.has_local_redis:
            raw_obj = self._redis.get_json(key)
            if isinstance(raw_obj, dict):
                try:
                    resp = SuggestTransfersResponse.model_validate(raw_obj)
                    self._put_l1(key, raw_obj, min(self._ttl_sec, 600))
                    with self._lock:
                        self.hits_l2 += 1
                    return resp
                except Exception:
                    pass

        with self._lock:
            self.misses += 1
        return None

    def set(self, key: str, response: SuggestTransfersResponse) -> None:
        payload = response.model_dump(mode="json")
        self._put_l1(key, payload, self._ttl_sec)
        if self._redis is not None and self._redis.has_local_redis:
            try:
                self._redis.set_json(key, payload, ttl_sec=self._ttl_sec)
            except Exception:
                pass

    def _put_l1(self, key: str, payload: dict[str, Any], ttl_sec: int) -> None:
        exp = time.monotonic() + ttl_sec
        with self._lock:
            if key in self._l1:
                self._l1.move_to_end(key)
            self._l1[key] = (exp, payload)
            while len(self._l1) > self._max_l1_entries:
                self._l1.popitem(last=False)

    def clear_local(self) -> None:
        with self._lock:
            self._l1.clear()

    def stats(self) -> dict[str, int]:
        with self._lock:
            return {
                "l1_entries": len(self._l1),
                "hits_l1": self.hits_l1,
                "hits_l2": self.hits_l2,
                "misses": self.misses,
            }
