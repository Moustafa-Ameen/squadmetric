from api.chip_tracking import (
    build_chip_expiry,
    build_chip_status,
    filter_actionable_chip_alerts,
)


def _bootstrap():
    return {
        "chips": [
            {"id": 1, "name": "wildcard", "start_event": 2, "stop_event": 19},
            {"id": 2, "name": "wildcard", "start_event": 20, "stop_event": 38},
            {"id": 3, "name": "freehit", "start_event": 2, "stop_event": 19},
            {"id": 4, "name": "bboost", "start_event": 1, "stop_event": 19},
        ]
    }


def test_chip_status_assigns_used_available_and_not_yet_available_slots():
    result = build_chip_status(
        _bootstrap(),
        {"chips": [{"name": "freehit", "event": 3}]},
        current_gameweek=5,
    )

    statuses = {row["key"]: row for row in result["chips"]}
    assert statuses["freehit-1"]["status"] == "used"
    assert statuses["freehit-1"]["used_gameweek"] == 3
    assert statuses["bboost-1"]["status"] == "available"
    assert statuses["wildcard-1"]["status"] == "available"
    assert statuses["wildcard-2"]["status"] == "not_yet_available"
    assert statuses["wildcard-2"]["available_from"] == 20


def test_chip_status_resets_history_during_preseason_transition():
    result = build_chip_status(
        _bootstrap(),
        {"chips": [{"name": "bboost", "event": 14}]},
        current_gameweek=38,
        season_state="season_ended_preseason",
    )

    assert result["season_reset"] is True
    assert all(row["status"] != "used" for row in result["chips"])
    assert result["chips"][0]["status"] in {"available", "not_yet_available"}


def test_chip_alerts_skip_used_or_closed_chip_slots():
    status = build_chip_status(
        _bootstrap(),
        {"chips": [{"name": "bboost", "event": 14}]},
        current_gameweek=20,
    )
    alerts = filter_actionable_chip_alerts(
        [
            {"chip": "Bench Boost", "message": "Use it now"},
            {"chip": "Wildcard", "message": "Rebuild now"},
        ],
        status,
    )

    assert [alert["chip"] for alert in alerts] == ["Wildcard"]


def _expiry(played, gameweek, season_state="in_season"):
    bootstrap = {
        "chips": [
            {"id": 1, "name": "wildcard", "start_event": 2, "stop_event": 19},
            {"id": 2, "name": "wildcard", "start_event": 20, "stop_event": 38},
            {"id": 3, "name": "freehit", "start_event": 2, "stop_event": 19},
            {"id": 4, "name": "bboost", "start_event": 1, "stop_event": 19},
            {"id": 5, "name": "3xc", "start_event": 1, "stop_event": 19},
        ],
        "events": [{"id": 19, "deadline_time": "2027-01-01T18:30:00Z"}],
    }
    status = build_chip_status(
        bootstrap, {"chips": played}, gameweek, season_state=season_state
    )
    return build_chip_expiry(bootstrap, status)


def test_chip_expiry_lists_unused_chips_and_how_many_must_be_lost():
    expiry = _expiry([], 17)

    assert {chip["chip_type"] for chip in expiry["chips"]} == {
        "wildcard",
        "freehit",
        "bboost",
        "3xc",
    }
    assert expiry["last_gameweek"] == 19
    assert expiry["deadline"] == "2027-01-01T18:30:00Z"
    assert expiry["gameweeks_left"] == 3
    assert expiry["minimum_lost"] == 1


def test_chip_expiry_skips_used_chips_and_stays_quiet_until_it_matters():
    expiry = _expiry([{"name": "wildcard", "event": 8}, {"name": "3xc", "event": 9}], 19)
    assert [chip["chip_type"] for chip in expiry["chips"]] == ["bboost", "freehit"]
    assert expiry["gameweeks_left"] == 1
    assert expiry["minimum_lost"] == 1

    assert _expiry([], 15) is None
    assert _expiry([], 16) is not None
    # GW20 opens a new chip set that lasts to the end of the season.
    assert _expiry([], 20) is None
    assert _expiry([], 17, season_state="pre_season") is None
