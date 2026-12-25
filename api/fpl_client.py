import asyncio
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from time import monotonic
from typing import Any

import httpx
from fastapi import HTTPException

BASE_URL = "https://fantasy.premierleague.com/api/"
TIMEOUT_SECONDS = 10.0
UNAVAILABLE_MESSAGE = "FPL data is temporarily unavailable. Try again shortly."
BOOTSTRAP_CACHE_SECONDS = 300.0
FIXTURES_CACHE_SECONDS = 60.0
TEAM_CACHE_SECONDS = 60.0
PICKS_CACHE_SECONDS = 60.0
HISTORY_CACHE_SECONDS = 300.0
TRANSFERS_CACHE_SECONDS = 60.0
LIVE_GAMEWEEK_CACHE_SECONDS = 15.0
RESOURCE_CACHE_MAX_ENTRIES = 500
SAVED_COPY_MAX_AGE_SECONDS = 6 * 3600.0
SAVED_COPY_RETRY_SECONDS = 30.0
BOOTSTRAP_PATH = "bootstrap-static/"
FIXTURES_PATH = "fixtures/"
ARTIFACT_MANIFEST_PATH = (
    Path(__file__).resolve().parents[1]
    / "data"
    / "processed"
    / "current_artifact_manifest.json"
)


@dataclass
class _SavedCopy:
    payload: Any
    version: int | None
    saved_at: float
    fetched_at: datetime
    # Set while FPL is not answering: the copy is served until this time.
    retry_at: float = 0.0


_RESOURCE_CACHE: dict[str, _SavedCopy] = {}
_RESOURCE_REQUESTS: dict[str, asyncio.Task[Any]] = {}


def _artifact_manifest_mtime_ns() -> int | None:
    """Return the serving-manifest version used to invalidate live API caches."""

    try:
        return ARTIFACT_MANIFEST_PATH.stat().st_mtime_ns
    except OSError:
        return None


async def _get(path: str) -> Any:
    try:
        async with httpx.AsyncClient(base_url=BASE_URL, timeout=TIMEOUT_SECONDS) as client:
            response = await client.get(path)
            response.raise_for_status()
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 404:
            raise HTTPException(
                status_code=404,
                detail={
                    "code": "fpl_resource_not_found",
                    "message": "The requested FPL team or gameweek data was not found.",
                },
            ) from exc
        raise HTTPException(
            status_code=503,
            detail={"code": "fpl_api_unavailable", "message": UNAVAILABLE_MESSAGE},
        ) from exc
    except (httpx.TimeoutException, httpx.RequestError) as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "fpl_api_unavailable", "message": UNAVAILABLE_MESSAGE},
        ) from exc

    try:
        payload = response.json()
        if not isinstance(payload, dict | list):
            raise ValueError("FPL returned a message instead of data")
    except ValueError as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "fpl_api_unavailable", "message": UNAVAILABLE_MESSAGE},
        ) from exc
    return payload


async def _cached_get(path: str, *, ttl_seconds: float, version: int | None = None) -> Any:
    saved = _RESOURCE_CACHE.get(path)
    now = monotonic()
    if saved is not None and (
        now < saved.retry_at
        or (saved.version == version and now - saved.saved_at < ttl_seconds)
    ):
        return saved.payload

    request = _RESOURCE_REQUESTS.get(path)
    if request is None:
        request = asyncio.create_task(_get(path))
        _RESOURCE_REQUESTS[path] = request

    try:
        payload = await request
    except HTTPException as exc:
        # A short FPL outage should not take every page down with it.
        if (
            exc.status_code != 503
            or saved is None
            or now - saved.saved_at > SAVED_COPY_MAX_AGE_SECONDS
        ):
            raise
        saved.retry_at = monotonic() + SAVED_COPY_RETRY_SECONDS
        return saved.payload
    finally:
        if _RESOURCE_REQUESTS.get(path) is request:
            _RESOURCE_REQUESTS.pop(path, None)

    # Re-adding moves the entry to the end, so the first one is always the oldest.
    _RESOURCE_CACHE.pop(path, None)
    _RESOURCE_CACHE[path] = _SavedCopy(payload, version, monotonic(), datetime.now(UTC))
    while len(_RESOURCE_CACHE) > RESOURCE_CACHE_MAX_ENTRIES:
        _RESOURCE_CACHE.pop(next(iter(_RESOURCE_CACHE)))
    return payload


def saved_copy_since() -> datetime | None:
    """When the shared FPL data was fetched, if FPL has stopped answering since."""

    return min(
        (
            saved.fetched_at
            for path in (BOOTSTRAP_PATH, FIXTURES_PATH)
            if (saved := _RESOURCE_CACHE.get(path)) is not None and saved.retry_at
        ),
        default=None,
    )


async def get_bootstrap() -> dict[str, Any]:
    return await _cached_get(
        BOOTSTRAP_PATH,
        ttl_seconds=BOOTSTRAP_CACHE_SECONDS,
        version=_artifact_manifest_mtime_ns(),
    )


async def get_fixtures() -> list[dict[str, Any]]:
    return await _cached_get(
        FIXTURES_PATH,
        ttl_seconds=FIXTURES_CACHE_SECONDS,
        version=_artifact_manifest_mtime_ns(),
    )


async def get_team(team_id: int) -> dict[str, Any]:
    return await _cached_get(f"entry/{team_id}/", ttl_seconds=TEAM_CACHE_SECONDS)


async def get_team_picks(team_id: int, gw: int) -> dict[str, Any]:
    return await _cached_get(
        f"entry/{team_id}/event/{gw}/picks/",
        ttl_seconds=PICKS_CACHE_SECONDS,
    )


async def get_team_history(team_id: int) -> dict[str, Any]:
    return await _cached_get(
        f"entry/{team_id}/history/",
        ttl_seconds=HISTORY_CACHE_SECONDS,
    )


async def get_team_transfers(team_id: int) -> list[dict[str, Any]]:
    return await _cached_get(
        f"entry/{team_id}/transfers/",
        ttl_seconds=TRANSFERS_CACHE_SECONDS,
    )


async def get_live_gw(gw: int) -> dict[str, Any]:
    return await _cached_get(
        f"event/{gw}/live/",
        ttl_seconds=LIVE_GAMEWEEK_CACHE_SECONDS,
    )


def clear_resource_cache() -> None:
    _RESOURCE_CACHE.clear()
