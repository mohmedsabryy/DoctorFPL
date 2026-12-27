"""Lightweight Lock-Protected Rolling In-Memory Telemetry (`GET /internal/telemetry`).

Zero DB writes, zero Redis writes, `< 0.02ms` overhead per request:
Tracks request volume, cache hit rate, errors, hard FPL rule violations (must stay 0),
Top 15 BUYS, Top 15 SELLS, Top 5 Safe Captains, and Top 5 Differential Captains.
"""

from __future__ import annotations

import threading
import time
from collections import Counter
from typing import Any

from .schemas import SuggestTransfersResponse


class OptimizerTelemetry:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._started_at = time.time()
        self.total_requests: int = 0
        self.cache_hits: int = 0
        self.cache_misses: int = 0
        self.errors: int = 0
        self.rule_violations: int = 0
        self._buys: Counter[int] = Counter()
        self._sells: Counter[int] = Counter()
        self._safe_caps: Counter[int] = Counter()
        self._diff_caps: Counter[int] = Counter()
        self._names: dict[int, tuple[str, str]] = {}  # pid -> (web_name, team_short)

    def record_suggest(
        self,
        response: SuggestTransfersResponse,
        *,
        cache_hit: bool,
    ) -> None:
        with self._lock:
            self.total_requests += 1
            if cache_hit:
                self.cache_hits += 1
            else:
                self.cache_misses += 1

            for leg in response.transfers:
                in_p = leg.in_player
                out_p = leg.out_player
                self._names[in_p.player_id] = (in_p.web_name, in_p.team_short)
                self._names[out_p.player_id] = (out_p.web_name, out_p.team_short)
                self._buys[in_p.player_id] += 1
                self._sells[out_p.player_id] += 1

            cap_scope = response.post_transfer_captain or response.current_squad_captain
            if cap_scope is not None:
                sc = cap_scope.safe_captain
                self._names[sc.player_id] = (sc.web_name, sc.team_short)
                self._safe_caps[sc.player_id] += 1
                dc = cap_scope.differential_captain
                if dc is not None:
                    self._names[dc.player_id] = (dc.web_name, dc.team_short)
                    self._diff_caps[dc.player_id] += 1

    def record_error(self, *, is_rule_violation: bool = False) -> None:
        with self._lock:
            self.total_requests += 1
            self.errors += 1
            if is_rule_violation:
                self.rule_violations += 1

    def _top_list(self, counter: Counter[int], limit: int) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for pid, cnt in counter.most_common(limit):
            name, team = self._names.get(pid, (f"#{pid}", "UNK"))
            out.append(
                {
                    "player_id": pid,
                    "web_name": name,
                    "team_short": team,
                    "count": cnt,
                }
            )
        return out

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            hit_rate = (
                round(self.cache_hits / max(1, self.cache_hits + self.cache_misses), 4)
                if (self.cache_hits + self.cache_misses) > 0
                else 0.0
            )
            return {
                "uptime_sec": round(time.time() - self._started_at, 1),
                "total_requests": self.total_requests,
                "cache_hits": self.cache_hits,
                "cache_misses": self.cache_misses,
                "cache_hit_rate": hit_rate,
                "errors": self.errors,
                "rule_violations": self.rule_violations,
                "top_15_buys": self._top_list(self._buys, 15),
                "top_15_sells": self._top_list(self._sells, 15),
                "top_5_safe_captains": self._top_list(self._safe_caps, 5),
                "top_5_differential_captains": self._top_list(self._diff_caps, 5),
            }

    def reset(self) -> None:
        with self._lock:
            self.total_requests = 0
            self.cache_hits = 0
            self.cache_misses = 0
            self.errors = 0
            self.rule_violations = 0
            self._buys.clear()
            self._sells.clear()
            self._safe_caps.clear()
            self._diff_caps.clear()
            self._names.clear()
