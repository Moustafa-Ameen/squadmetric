import asyncio

import httpx
import pytest
from api import fpl_client
from fastapi import HTTPException


@pytest.fixture(autouse=True)
def _empty_cache(monkeypatch):
    monkeypatch.setattr(fpl_client, "_RESOURCE_CACHE", {})


@pytest.mark.parametrize(
    ("load", "path"),
    [
        (fpl_client.get_bootstrap, "bootstrap-static/"),
        (fpl_client.get_fixtures, "fixtures/"),
    ],
)
def test_shared_data_refreshes_after_artifact_manifest_changes(monkeypatch, load, path):
    answers = iter([{"version": 1}, {"version": 2}])
    manifest = {"mtime": 1}

    async def fake_get(requested: str):
        assert requested == path
        return next(answers)

    monkeypatch.setattr(fpl_client, "_artifact_manifest_mtime_ns", lambda: manifest["mtime"])
    monkeypatch.setattr(fpl_client, "_get", fake_get)

    assert asyncio.run(load()) == {"version": 1}
    assert asyncio.run(load()) == {"version": 1}
    manifest["mtime"] = 2
    assert asyncio.run(load()) == {"version": 2}


def test_team_cache_drops_the_oldest_entry_when_full(monkeypatch):
    async def fresh_get(path: str):
        return {"path": path}

    monkeypatch.setattr(fpl_client, "_get", fresh_get)
    monkeypatch.setattr(fpl_client, "RESOURCE_CACHE_MAX_ENTRIES", 2)

    async def load_three_teams():
        for team_id in (1, 2, 3):
            await fpl_client.get_team(team_id)

    asyncio.run(load_three_teams())

    assert list(fpl_client._RESOURCE_CACHE) == ["entry/2/", "entry/3/"]


def test_a_short_fpl_outage_is_covered_by_the_saved_copy(monkeypatch):
    clock = {"now": 1_000.0}
    calls = 0
    fpl_is_up = True

    async def fake_get(path: str):
        nonlocal calls
        calls += 1
        if not fpl_is_up:
            raise HTTPException(status_code=503)
        return [{"id": calls}]

    monkeypatch.setattr(fpl_client, "monotonic", lambda: clock["now"])
    monkeypatch.setattr(fpl_client, "_get", fake_get)

    assert asyncio.run(fpl_client.get_fixtures()) == [{"id": 1}]
    assert fpl_client.saved_copy_since() is None

    fpl_is_up = False
    clock["now"] += 120
    assert asyncio.run(fpl_client.get_fixtures()) == [{"id": 1}]
    assert asyncio.run(fpl_client.get_fixtures()) == [{"id": 1}]
    assert calls == 2, "a failing service is not asked again on every visit"
    assert fpl_client.saved_copy_since() is not None

    fpl_is_up = True
    clock["now"] += fpl_client.SAVED_COPY_RETRY_SECONDS + 1
    assert asyncio.run(fpl_client.get_fixtures()) == [{"id": 3}]
    assert fpl_client.saved_copy_since() is None


@pytest.mark.parametrize(("status", "age"), [(404, 120), (503, 7 * 3600)])
def test_a_missing_team_or_an_old_copy_still_fails(monkeypatch, status, age):
    clock = {"now": 1_000.0}
    answers = iter([{"id": 1}, HTTPException(status_code=status)])

    async def fake_get(path: str):
        answer = next(answers)
        if isinstance(answer, HTTPException):
            raise answer
        return answer

    monkeypatch.setattr(fpl_client, "monotonic", lambda: clock["now"])
    monkeypatch.setattr(fpl_client, "_get", fake_get)
    asyncio.run(fpl_client.get_team(1))
    clock["now"] += age

    with pytest.raises(HTTPException) as error:
        asyncio.run(fpl_client.get_team(1))
    assert error.value.status_code == status


def test_a_text_message_from_fpl_is_not_treated_as_data(monkeypatch):
    transport = httpx.MockTransport(
        lambda request: httpx.Response(200, json="The game is being updated.")
    )
    client = httpx.AsyncClient
    monkeypatch.setattr(
        fpl_client.httpx,
        "AsyncClient",
        lambda **kwargs: client(transport=transport, **kwargs),
    )

    with pytest.raises(HTTPException) as error:
        asyncio.run(fpl_client.get_bootstrap())
    assert error.value.status_code == 503
