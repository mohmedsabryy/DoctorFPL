"""DoctorFPL Python FastAPI + HiGHS MILP Microservice (`127.0.0.1:8001`).

Endpoints:
- `GET  /health`            — liveness & active In-Memory snapshot metadata
- `POST /internal/reload`   — secret-protected hot reload + Redis Pub/Sub broadcast
- `POST /optimize-xi`       — exact legal Starting XI + Captain/VC + Bench Order
- `POST /suggest-transfers` — Single-Period HiGHS MILP (0..N FT, -4 hit, chip_mode)
- `POST /evaluate-chips`    — strict threshold Chip Strategy engine (defaults to SAVE)

Design guarantees for 4GB RAM Hetzner VPS:
- Sync `def` endpoints run inside FastAPI's worker threadpool (never freeze event loop).
- Per-worker `threading.Semaphore(4)` caps concurrent HiGHS solves cleanly under spike traffic.
- Zero Neon Postgres queries during user requests (all reads come from <2MB In-Memory Snapshot).
- Internal calls secured via constant-time `X-Internal-Secret` verification.
"""

from __future__ import annotations

import logging
import secrets
import threading
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import Depends, FastAPI, Header, HTTPException, status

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
from .solver.milp_transfers import suggest_transfers
from .solver.xi_optimizer import optimize_xi_response
from .store import SnapshotStore, is_gw_within_suggest_window

logger = logging.getLogger(__name__)

# Cap concurrent MILP solves per uvicorn worker so 2 workers = max 8 parallel HiGHS threads
_SOLVER_SEMAPHORE = threading.Semaphore(4)
_STORE = SnapshotStore()


def get_store() -> SnapshotStore:
    return _STORE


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
    try:
        _STORE.load_initial()
    except Exception as exc:
        logger.warning("Initial snapshot load deferred (%s)", exc)
    yield
    _STORE.stop()


app = FastAPI(
    title="DoctorFPL Optimizer Microservice",
    version="2.0.0",
    docs_url=None,
    redoc_url=None,
    lifespan=lifespan,
)


@app.get("/health", response_model=HealthResponse)
def health_check(store: SnapshotStore = Depends(get_store)) -> HealthResponse:
    snap = store._snapshot
    if snap is None:
        return HealthResponse(
            status="degraded",
            data_version=None,
            base_gw=None,
            horizon_gws=[],
            players_loaded=0,
            local_redis_connected=store.redis_coord.has_local_redis,
        )
    return HealthResponse(
        status="ok",
        data_version=snap.data_version,
        base_gw=snap.base_gw,
        horizon_gws=list(snap.horizon_gws),
        players_loaded=len(snap.players_by_id),
        local_redis_connected=store.redis_coord.has_local_redis,
    )


@app.post("/internal/reload", dependencies=[Depends(verify_internal_secret)])
def internal_reload(
    body: ReloadRequest | None = None,
    store: SnapshotStore = Depends(get_store),
) -> dict[str, object]:
    req_ver = body.data_version if body else None
    try:
        snap = store.reload(req_ver, broadcast=True)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"reload_failed: {exc}") from exc
    return {
        "ok": True,
        "data_version": snap.data_version,
        "base_gw": snap.base_gw,
        "players_loaded": len(snap.players_by_id),
    }


@app.post(
    "/optimize-xi",
    response_model=OptimizeXiResponse,
    dependencies=[Depends(verify_internal_secret)],
)
def api_optimize_xi(
    req: OptimizeXiRequest,
    store: SnapshotStore = Depends(get_store),
) -> OptimizeXiResponse:
    try:
        snap = store.get()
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


@app.post(
    "/suggest-transfers",
    response_model=SuggestTransfersResponse,
    dependencies=[Depends(verify_internal_secret)],
)
def api_suggest_transfers(
    req: SuggestTransfersRequest,
    store: SnapshotStore = Depends(get_store),
) -> SuggestTransfersResponse:
    acquired = _SOLVER_SEMAPHORE.acquire(timeout=2.0)
    if not acquired:
        raise HTTPException(status_code=503, detail="optimizer_busy_retry")
    try:
        snap = store.get()
        target_gw = req.gw if req.gw is not None else snap.base_gw
        if not is_gw_within_suggest_window(snap, target_gw):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="gw_outside_suggest_window",
            )
        return suggest_transfers(
            snapshot=snap,
            squad_slots=req.squad,
            bank=req.bank,
            free_transfers=req.free_transfers,
            gw=target_gw,
            chip_mode=req.chip_mode,
            locked_player_ids=req.locked_player_ids,
            excluded_player_ids=req.excluded_player_ids,
        )
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    finally:
        _SOLVER_SEMAPHORE.release()


@app.post(
    "/evaluate-chips",
    response_model=EvaluateChipsResponse,
    dependencies=[Depends(verify_internal_secret)],
)
def api_evaluate_chips(
    req: EvaluateChipsRequest,
    store: SnapshotStore = Depends(get_store),
) -> EvaluateChipsResponse:
    acquired = _SOLVER_SEMAPHORE.acquire(timeout=2.0)
    if not acquired:
        raise HTTPException(status_code=503, detail="optimizer_busy_retry")
    try:
        snap = store.get()
        target_gw = req.gw if req.gw is not None else snap.base_gw
        if not is_gw_within_suggest_window(snap, target_gw):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="gw_outside_suggest_window",
            )
        return evaluate_chips(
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
        _SOLVER_SEMAPHORE.release()
