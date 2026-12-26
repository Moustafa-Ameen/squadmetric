"""The opponent rating must mean the same thing in training, refresh, and serving."""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd
import pytest

from squadmetric.artifact_contract import LIVE_CURRENT_HISTORY_PATH
from squadmetric.historical_data import build_historical_player_gameweeks
from squadmetric.live_model_training import LIVE_MODEL_METADATA_PATH, train_live_models
from squadmetric.multi_gw_projection import _fixtures_for_player
from squadmetric.opponent_strength import (
    PLAYER_VENUE,
    VENUE_COLUMN,
    opponent_rating_key,
    require_player_venue,
    use_player_venue,
)
from squadmetric.step4_models import load_historical_player_gameweeks

TEAMS = {
    "Hull": {"strength_overall_home": 1000, "strength_overall_away": 1040},
    "Leeds": {"strength_overall_home": 1100, "strength_overall_away": 1205},
    "Spurs": {"strength_overall_home": 1120, "strength_overall_away": 1120},
}


def _old_table() -> pd.DataFrame:
    """Rows as saved before the fix, with the opponent's rating for the other venue."""

    old_key = {"H": "strength_overall_away", "A": "strength_overall_home"}
    rows = [
        (name, venue, float(ratings[old_key[venue]]))
        for name, ratings in TEAMS.items()
        for venue in ("H", "A")
    ]
    rows.append(("Hull+Leeds", "A", (1000 + 1100) / 2))
    # Hull at home and Leeds away, which the stored row cannot tell apart.
    rows.append(("Hull+Leeds", "M", (1040 + 1100) / 2))
    return pd.DataFrame(
        rows, columns=["opponent_team", "home_or_away", "opponent_strength"]
    ).assign(season="2025-26")


def test_a_home_player_meets_the_opponents_home_rating():
    # Arsenal at home to Man City in 2026/27: FPL's difficulty is 4 for Arsenal, and
    # Man City are rated 4 at home and 5 away.
    assert opponent_rating_key(True) == "strength_overall_home"
    assert opponent_rating_key(False) == "strength_overall_away"


def test_old_tables_convert_exactly_including_double_gameweeks():
    converted = use_player_venue(_old_table())

    expected = [1000, 1040, 1100, 1205, 1120, 1120, (1040 + 1205) / 2, (1000 + 1205) / 2]
    assert converted["opponent_strength"].tolist() == expected
    assert converted[VENUE_COLUMN].eq(PLAYER_VENUE).all()
    # Converting twice would restore the bug.
    pd.testing.assert_frame_equal(use_player_venue(converted), converted)


def test_conversion_stops_when_a_team_was_seen_at_one_venue():
    old = _old_table()
    with pytest.raises(ValueError, match="not seen at both venues"):
        use_player_venue(old[~((old["opponent_team"] == "Leeds") & (old["home_or_away"] == "H"))])


def test_loading_an_old_table_converts_it(tmp_path):
    path = tmp_path / "historical_player_gw.csv"
    _old_table().to_csv(path, index=False)

    assert load_historical_player_gameweeks(path)["opponent_strength"].iloc[0] == 1000


def test_training_refuses_a_mix_of_meanings():
    mixed = pd.concat([use_player_venue(_old_table()), _old_table()], ignore_index=True)
    with pytest.raises(ValueError, match="not marked"):
        require_player_venue(mixed)
    with pytest.raises(ValueError, match="mix of venue rules"):
        use_player_venue(mixed)

    history = _old_table().assign(
        player_id=1,
        gameweek=1,
        minutes=90,
        next_gameweek_points=2.0,
        price_before_deadline=5.0,
        minutes_last_3=0,
        points_last_3=0,
        selected_by_percent_before_deadline=1.0,
        market_snapshot_available=1,
        position="MID",
    )
    with pytest.raises(ValueError, match="not marked"):
        train_live_models(history)


@pytest.mark.parametrize(("at_home", "expected"), [(True, 1100.0), (False, 1205.0)])
def test_history_and_live_forecasts_use_the_same_rating(at_home, expected):
    gameweek = {
        "season": "2025-26",
        "element": 1,
        "name": "Test Player",
        "GW": 1,
        "fixture": 1,
        "value": 50,
        "position": "MID",
        "team": "Hull",
        "opponent_team": 2,
        "was_home": at_home,
        "selected": 10,
        "minutes": 90,
        "total_points": 5,
    }
    teams = pd.DataFrame([{"season": "2025-26", "id": 2, "name": "Leeds", **TEAMS["Leeds"]}])
    built = build_historical_player_gameweeks(pd.DataFrame([gameweek]), teams)

    fixture = {"event": 1, "team_h": 1, "team_a": 2} if at_home else {
        "event": 1, "team_h": 2, "team_a": 1
    }
    served = _fixtures_for_player({"team_id": 1}, 1, [fixture], {2: {"id": 2, **TEAMS["Leeds"]}})

    assert built["opponent_strength"].iloc[0] == expected
    assert built[VENUE_COLUMN].iloc[0] == PLAYER_VENUE
    assert served[0]["opponent_strength"] == expected


def test_committed_live_bundle_follows_the_same_rule():
    metadata = json.loads(Path(LIVE_MODEL_METADATA_PATH).read_text(encoding="utf-8"))

    assert metadata.get("opponent_strength_venue") == PLAYER_VENUE
    require_player_venue(pd.read_csv(LIVE_CURRENT_HISTORY_PATH))
