"""Canonical 20-club mapping across FPL API, The Odds API, ClubElo, and API-Football."""

from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Any

_DATA_DIR = Path(__file__).resolve().parent / "data"


def normalize_club_name(raw: str) -> str:
    text = unicodedata.normalize("NFKD", raw.lower())
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = re.sub(r"['’.&-]", " ", text)
    text = re.sub(r"\b(?:fc|afc)\b", " ", text)
    text = re.sub(r"[^a-z0-9\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


@dataclass(frozen=True)
class TeamEntry:
    fpl_id: int
    fpl_code: int
    short_name: str
    name: str
    api_football_id: int | None
    baseline_elo: float
    odds_aliases: tuple[str, ...]
    elo_aliases: tuple[str, ...]


class TeamMapper:
    """Bidirectional resolver anchored on DB `teams` + `team_mapping.json`."""

    def __init__(self, db_teams: list[dict[str, Any]]) -> None:
        raw_cfg = json.loads((_DATA_DIR / "team_mapping.json").read_text(encoding="utf-8"))
        by_code_cfg: dict[int, dict[str, Any]] = {
            int(item["fpl_code"]): item for item in raw_cfg.get("teams", [])
        }
        by_short_cfg: dict[str, dict[str, Any]] = {
            str(item["short_name"]).upper(): item for item in raw_cfg.get("teams", [])
        }

        self.by_fpl_id: dict[int, TeamEntry] = {}
        self.by_fpl_code: dict[int, TeamEntry] = {}
        self.by_short: dict[str, TeamEntry] = {}
        self.by_api_football_id: dict[int, TeamEntry] = {}
        self._by_norm_alias: dict[str, TeamEntry] = {}

        for row in db_teams:
            tid = int(row["id"])
            code = int(row["code"])
            short = str(row["shortName"]).upper()
            name = str(row["name"])
            cfg = by_code_cfg.get(code) or by_short_cfg.get(short) or {}

            api_fb_id = int(cfg["api_football_id"]) if cfg.get("api_football_id") else None
            baseline_elo = float(cfg.get("baseline_elo") or 1720.0)
            odds_aliases = tuple(
                normalize_club_name(a) for a in cfg.get("odds_aliases", [name])
            )
            elo_aliases = tuple(
                normalize_club_name(a) for a in cfg.get("elo_aliases", [name])
            )

            entry = TeamEntry(
                fpl_id=tid,
                fpl_code=code,
                short_name=short,
                name=name,
                api_football_id=api_fb_id,
                baseline_elo=baseline_elo,
                odds_aliases=odds_aliases,
                elo_aliases=elo_aliases,
            )
            self.by_fpl_id[tid] = entry
            self.by_fpl_code[code] = entry
            self.by_short[short] = entry
            if api_fb_id is not None:
                self.by_api_football_id[api_fb_id] = entry

            for alias in {
                normalize_club_name(name),
                normalize_club_name(short),
                *odds_aliases,
                *elo_aliases,
            }:
                if alias:
                    self._by_norm_alias[alias] = entry

    def resolve_by_name(self, raw_name: str) -> int | None:
        norm = normalize_club_name(raw_name)
        if not norm:
            return None
        hit = self._by_norm_alias.get(norm)
        if hit:
            return hit.fpl_id
        # Substring fallback for minor provider variations (length >= 5 avoids false hits)
        if len(norm) >= 5:
            for alias, entry in self._by_norm_alias.items():
                if len(alias) >= 5 and (norm in alias or alias in norm):
                    return entry.fpl_id
        return None

    def resolve_api_football_id(self, api_fb_team_id: int | None, fallback_name: str = "") -> int | None:
        if api_fb_team_id is not None and api_fb_team_id in self.by_api_football_id:
            return self.by_api_football_id[api_fb_team_id].fpl_id
        if fallback_name:
            return self.resolve_by_name(fallback_name)
        return None


def load_pl_loans(mapper: TeamMapper) -> dict[int, int]:
    """Returns `{player_id: parent_fpl_team_id}` from `pl_loans.json`."""
    path = _DATA_DIR / "pl_loans.json"
    if not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}
    out: dict[int, int] = {}
    for item in raw.get("loans", []):
        pid = item.get("player_id")
        parent_code = item.get("parent_fpl_code")
        parent_short = item.get("parent_short_name")
        parent_team: TeamEntry | None = None
        if isinstance(parent_code, int):
            parent_team = mapper.by_fpl_code.get(parent_code)
        elif isinstance(parent_short, str):
            parent_team = mapper.by_short.get(parent_short.upper())
        if isinstance(pid, int) and parent_team is not None:
            out[pid] = parent_team.fpl_id
    return out
