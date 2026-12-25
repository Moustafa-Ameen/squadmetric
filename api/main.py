import asyncio
import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.live_projection_service import live_projection_rows
from api.readiness import live_decision_context
from api.routers import (
    backtest,
    chips,
    fixtures,
    fpl_live,
    operations,
    planner,
    player_catalog,
    players,
    predictions,
    review,
)


async def _warm_projections() -> None:
    """Project once after a deploy, so the first visitor doesn't have to wait for it."""

    portfolio = planner.ACTIVE_PORTFOLIO.projections
    try:
        for model_name, horizon in (
            (portfolio.transfer_model, 3),
            (portfolio.transfer_model, 8),
            (portfolio.chip_model, 8),
        ):
            await live_projection_rows(model_name=model_name, horizon=horizon)
    except Exception:
        logging.exception("Could not prepare projections at start-up")


@asynccontextmanager
async def _lifespan(_app: FastAPI) -> AsyncIterator[None]:
    warming = (
        asyncio.create_task(_warm_projections())
        if os.getenv("FPL_WARM_ON_START") == "1"
        else None
    )
    yield
    if warming is not None:
        warming.cancel()


app = FastAPI(title="SquadMetric API", lifespan=_lifespan)

allowed_origins = [
    origin.strip()
    for origin in os.getenv("FPL_ALLOWED_ORIGINS", "http://localhost:3000").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(players.router)
app.include_router(player_catalog.router)
app.include_router(fixtures.router)
app.include_router(predictions.router)
app.include_router(planner.router)
app.include_router(fpl_live.router)
app.include_router(backtest.router)
app.include_router(chips.router)
app.include_router(operations.router)
app.include_router(review.router)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/readiness")
async def readiness() -> dict[str, Any]:
    decision_readiness, _, _ = await live_decision_context(check_models=True)
    return decision_readiness.to_dict()
