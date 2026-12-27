"""DoctorFPL Python FastAPI + HiGHS MILP Microservice (`127.0.0.1:8001`).

Endpoints:
- `GET  /health`            — liveness, active snapshot metadata, concurrency & cache stats
- `POST /internal/reload`   — secret-protected hot reload (`player_xpts` + `admin_overrides`) + cache flush
- `POST /optimize-xi`       — exact legal Starting XI + Captain/VC + Bench Order
- `POST /suggest-transfers` — Single-Period HiGHS MILP (0..N FT, -4 hit, chip_mode) + 2-tier cache
- `POST /suggest`           — concise alias for `/suggest-transfers`
- `POST /evaluate-chips`    — strict threshold Chip Strategy engine (defaults to SAVE)

Design guarantees for high-traffic deadline spikes on 4GB RAM Hetzner VPS:
- 2-tier `/suggest` cache (L1 In-Memory LRU + L2 Local Redis) keyed by
  `(snapshot_version, reload_token, gw, squad_signature, bank, free_transfers, chip_mode, locked, excluded)`
  returns repeat clicks in `< 1-3ms` BEFORE acquiring any solver slot.
- Loop-bound `asyncio.Semaphore(max_concurrent_solves)` calibrated to server vCPUs prevents
  HiGHS CPU thrashing while `asyncio.to_thread(...)` keeps FastAPI's event loop 100% responsive
  for `/health`, `/internal/reload`, and cached hits during deadline spikes.
- Zero Neon Postgres queries during user requests (all reads come from <2MB In-Memory Snapshot).
- Internal calls secured via constant-time `X-Internal-Secret` verification.
"""

from __future__ import annotations

import asyncio
import logging
import secrets
import time
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import Depends, FastAPI, Header, HTTPException, Response, status

from .cache import SuggestResponseCache, build_suggest_cache_key
from .config import Settings, get_settings
from .schemas import (
    EvaluateChipsRequest,
    EvaluateChipsResponse,
    HealthResponse,
    OptimizeXiRequest,
    OptimizeXiResponse,
    ReloadRequest,
    SuggestTransfersRequest,
    SuggestTransfersResponse,
)
from .solver.chip_strategy import evaluate_chips
from .solver.milp_transfers import FplRuleViolationError, suggest_transfers
from .solver.xi_optimizer import optimize_xi_response
from .store import SnapshotStore, is_gw_within_suggest_window
from .telemetry import OptimizerTelemetry

logger = logging.getLogger(__name__)

_SETTINGS = get_settings()
_STORE = SnapshotStore(_SETTINGS)
_TELEMETRY = OptimizerTelemetry()
_SUGGEST_CACHE = SuggestResponseCache(
    _STORE.redis_coord,
    ttl_sec=_SETTINGS.suggest_cache_ttl_sec,
    max_l1_entries=_SETTINGS.suggest_cache_max_entries,
)
# Automatically flush L1 suggest cache whenever snapshot or admin_overrides hot-reloads!
_STORE.register_on_reload(lambda _snap: _SUGGEST_CACHE.clear_local())

# Event-loop-safe asyncio semaphore capping concurrent HiGHS solves to server vCPUs
_SEMAPHORE_BY_LOOP: dict[int, asyncio.Semaphore] = {}
_SEMAPHORE_ACQUIRE_TIMEOUT_SEC = 2.5


def get_store() -> SnapshotStore:
    return _STORE


def get_suggest_cache() -> SuggestResponseCache:
    return _SUGGEST_CACHE


def get_telemetry() -> OptimizerTelemetry:
    return _TELEMETRY


def _get_solver_semaphore() -> asyncio.Semaphore:
    loop = asyncio.get_running_loop()
    loop_id = id(loop)
    sem = _SEMAPHORE_BY_LOOP.get(loop_id)
    if sem is None:
        limit = get_settings().max_concurrent_solves
        sem = asyncio.Semaphore(limit)
        # Keep map tiny across test event-loop recreations
        if len(_SEMAPHORE_BY_LOOP) > 8:
            _SEMAPHORE_BY_LOOP.clear()
        _SEMAPHORE_BY_LOOP[loop_id] = sem
    return sem


async def _acquire_solver_slot() -> asyncio.Semaphore:
    sem = _get_solver_semaphore()
    try:
        await asyncio.wait_for(sem.acquire(), timeout=_SEMAPHORE_ACQUIRE_TIMEOUT_SEC)
    except asyncio.TimeoutError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="optimizer_busy_retry",
        ) from exc
    return sem


def verify_internal_secret(
    x_internal_secret: str | None = Header(default=None, alias="X-Internal-Secret"),
    settings: Settings = Depends(get_settings),
) -> None:
    expected = settings.optimizer_internal_secret
    if not x_internal_secret or not secrets.compare_digest(x_internal_secret, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="invalid_internal_secret",
        )


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    # Pre-bind the asyncio semaphore for this uvicorn worker's event loop
    _get_solver_semaphore()
    try:
        await asyncio.to_thread(_STORE.load_initial)
    except Exception as exc:
        logger.warning("Initial snapshot load deferred (%s)", exc)
    yield
    _STORE.stop()


app = FastAPI(
    title="DoctorFPL Optimizer Microservice",
    version="2.1.0",
    docs_url=None,
    redoc_url=None,
    lifespan=lifespan,
)


@app.get("/health", response_model=HealthResponse)
async def health_check(
    store: SnapshotStore = Depends(get_store),
    cache: SuggestResponseCache = Depends(get_suggest_cache),
    settings: Settings = Depends(get_settings),
) -> HealthResponse:
    snap = store._snapshot
    if snap is None:
        return HealthResponse(
            status="degraded",
            data_version=None,
            base_gw=None,
            horizon_gws=[],
            players_loaded=0,
            local_redis_connected=store.redis_coord.has_local_redis,
            max_concurrent_solves=settings.max_concurrent_solves,
            blacklisted_count=0,
            whitelisted_count=0,
            xmins_overrides_count=0,
            xp_boosts_count=0,
            cache_entries=cache.l1_size,
        )
    return HealthResponse(
        status="ok",
        data_version=snap.data_version,
        base_gw=snap.base_gw,
        horizon_gws=list(snap.horizon_gws),
        players_loaded=len(snap.players_by_id),
        local_redis_connected=store.redis_coord.has_local_redis,
        max_concurrent_solves=settings.max_concurrent_solves,
        blacklisted_count=len(snap.blacklisted_player_ids),
        whitelisted_count=len(snap.whitelisted_player_ids),
        xmins_overrides_count=snap.xmins_overrides_count,
        xp_boosts_count=snap.xp_boosts_count,
        cache_entries=cache.l1_size,
    )


@app.get("/internal/telemetry", dependencies=[Depends(verify_internal_secret)])
async def internal_telemetry(
    telemetry: OptimizerTelemetry = Depends(get_telemetry),
) -> dict[str, object]:
    """Rolling lightweight telemetry: Top 15 BUYS/SELLS, Top 5 Safe/Diff Captains, errors & violations."""
    return telemetry.snapshot()


@app.post("/internal/reload", dependencies=[Depends(verify_internal_secret)])
async def internal_reload(
    body: ReloadRequest | None = None,
    store: SnapshotStore = Depends(get_store),
    cache: SuggestResponseCache = Depends(get_suggest_cache),
) -> dict[str, object]:
    req_ver = body.data_version if body else None
    try:
        snap = await asyncio.to_thread(store.reload, req_ver, broadcast=True)
        cache.clear_local()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"reload_failed: {exc}") from exc
    return {
        "ok": True,
        "data_version": snap.data_version,
        "reload_token": store.reload_token,
        "base_gw": snap.base_gw,
        "players_loaded": len(snap.players_by_id),
        "blacklisted_count": len(snap.blacklisted_player_ids),
        "whitelisted_count": len(snap.whitelisted_player_ids),
        "xmins_overrides_count": snap.xmins_overrides_count,
        "xp_boosts_count": snap.xp_boosts_count,
    }


@app.post(
    "/optimize-xi",
    response_model=OptimizeXiResponse,
    dependencies=[Depends(verify_internal_secret)],
)
async def api_optimize_xi(
    req: OptimizeXiRequest,
    store: SnapshotStore = Depends(get_store),
) -> OptimizeXiResponse:
    try:
        snap = await asyncio.to_thread(store.get)
        target_gw = req.gw if req.gw is not None else snap.base_gw
        if target_gw not in snap.horizon_gws:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="gw_outside_horizon",
            )
        return optimize_xi_response(
            snapshot=snap,
            squad_player_ids=req.squad_player_ids,
            gw=target_gw,
            chip_mode=req.chip_mode,
        )
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


async def _handle_suggest_transfers(
    req: SuggestTransfersRequest,
    response: Response,
    store: SnapshotStore,
    cache: SuggestResponseCache,
) -> SuggestTransfersResponse:
    t0 = time.perf_counter()
    try:
        snap = await asyncio.to_thread(store.get)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    target_gw = req.gw if req.gw is not None else snap.base_gw
    if not is_gw_within_suggest_window(snap, target_gw):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="gw_outside_suggest_window",
        )

    cache_key = build_suggest_cache_key(
        snapshot_version=snap.data_version,
        reload_token=store.reload_token,
        gw=target_gw,
        squad_slots=req.squad,
        bank=req.bank,
        free_transfers=req.free_transfers,
        chip_mode=req.chip_mode,
        locked_player_ids=req.locked_player_ids,
        excluded_player_ids=req.excluded_player_ids,
    )

    # Fast-path cache lookup BEFORE acquiring the asyncio HiGHS semaphore (<1ms L1 hit!)
    cached = cache.get(cache_key)
    if cached is not None:
        response.headers["X-Suggest-Cache"] = "HIT"
        hit_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        _TELEMETRY.record_suggest(cached, cache_hit=True)
        return cached.model_copy(update={"solve_ms": hit_ms})

    sem = await _acquire_solver_slot()
    try:
        # Re-check cache after waiting on semaphore (coalesces simultaneous deadline clicks!)
        cached_after = cache.get(cache_key)
        if cached_after is not None:
            response.headers["X-Suggest-Cache"] = "HIT"
            hit_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            _TELEMETRY.record_suggest(cached_after, cache_hit=True)
            return cached_after.model_copy(update={"solve_ms": hit_ms})

        result = await asyncio.to_thread(
            suggest_transfers,
            snapshot=snap,
            squad_slots=req.squad,
            bank=req.bank,
            free_transfers=req.free_transfers,
            gw=target_gw,
            chip_mode=req.chip_mode,
            locked_player_ids=req.locked_player_ids,
            excluded_player_ids=req.excluded_player_ids,
        )
        cache.set(cache_key, result)
        _TELEMETRY.record_suggest(result, cache_hit=False)
        response.headers["X-Suggest-Cache"] = "MISS"
        return result
    except HTTPException:
        _TELEMETRY.record_error()
        raise
    except FplRuleViolationError as exc:
        _TELEMETRY.record_error(is_rule_violation=True)
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except ValueError as exc:
        _TELEMETRY.record_error()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        _TELEMETRY.record_error()
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    finally:
        sem.release()


@app.post(
    "/suggest-transfers",
    response_model=SuggestTransfersResponse,
    dependencies=[Depends(verify_internal_secret)],
)
async def api_suggest_transfers(
    req: SuggestTransfersRequest,
    response: Response,
    store: SnapshotStore = Depends(get_store),
    cache: SuggestResponseCache = Depends(get_suggest_cache),
) -> SuggestTransfersResponse:
    return await _handle_suggest_transfers(req, response, store, cache)


@app.post(
    "/suggest",
    response_model=SuggestTransfersResponse,
    dependencies=[Depends(verify_internal_secret)],
)
async def api_suggest_alias(
    req: SuggestTransfersRequest,
    response: Response,
    store: SnapshotStore = Depends(get_store),
    cache: SuggestResponseCache = Depends(get_suggest_cache),
) -> SuggestTransfersResponse:
    return await _handle_suggest_transfers(req, response, store, cache)


@app.post(
    "/evaluate-chips",
    response_model=EvaluateChipsResponse,
    dependencies=[Depends(verify_internal_secret)],
)
async def api_evaluate_chips(
    req: EvaluateChipsRequest,
    store: SnapshotStore = Depends(get_store),
) -> EvaluateChipsResponse:
    sem = await _acquire_solver_slot()
    try:
        snap = await asyncio.to_thread(store.get)
        target_gw = req.gw if req.gw is not None else snap.base_gw
        if not is_gw_within_suggest_window(snap, target_gw):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="gw_outside_suggest_window",
            )
        return await asyncio.to_thread(
            evaluate_chips,
            snapshot=snap,
            squad_slots=req.squad,
            bank=req.bank,
            free_transfers=req.free_transfers,
            available_chips=req.available_chips,
            gw=target_gw,
        )
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    finally:
        sem.release()
