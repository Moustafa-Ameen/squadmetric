from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import joblib
import pandas as pd
import pytest
from api.routers.fpl_live import _detect_season_state

from squadmetric.artifact_contract import (
    CURRENT_ARTIFACT_MANIFEST_PATH,
    PROJECT_ROOT,
    portable_artifact_path,
    resolve_artifact_path,
    validate_current_artifacts,
)
from squadmetric.launch_intelligence import LaunchPlayerEvidence
from squadmetric.live_model_training import LIVE_MINUTES_BAND_MODEL_PATH
from squadmetric.rank_players import (
    add_preseason_priors,
    add_rule_based_scores,
    restore_official_season_stats,
)
from squadmetric.season_rules import (
    build_season_rules,
    rules_contract_hash,
    save_rules_manifest,
)


@pytest.mark.requires_local_artifacts
def test_current_2026_27_artifacts_pass_real_readiness():
    readiness = validate_current_artifacts(
        expected_season="2026-27",
        check_models=True,
    )

    assert readiness.ready, readiness.errors
    assert readiness.manifest is not None
    assert readiness.manifest["player_count"] > 500
    assert readiness.manifest["team_count"] == 20


@pytest.mark.requires_local_artifacts
def test_current_teams_are_promoted_and_relegated_correctly():
    manifest = json.loads(
        CURRENT_ARTIFACT_MANIFEST_PATH.read_text(encoding="utf-8")
    )
    bootstrap = json.loads(
        Path(manifest["bootstrap_path"]).read_text(encoding="utf-8")
    )
    teams = {team["name"] for team in bootstrap["teams"]}

    assert {"Coventry City", "Hull City", "Ipswich Town"} <= teams
    assert not {"Burnley", "West Ham United", "Wolverhampton Wanderers"} & teams

    rules = json.loads(
        Path(manifest["rules_manifest_path"]).read_text(encoding="utf-8")
    )
    chips = rules["chips"]
    assert len(chips) == 8
    assert not any(chip["name"] == "assistant_manager" for chip in chips)
    assert rules["chip_reset_gameweek"] == 19
    assert rules["bps_rule_version"] == "bps_v2_2026_27"
    assert rules["dc_rule_version"] == "dc_v1"


@pytest.mark.requires_local_artifacts
def test_live_minutes_artifact_uses_importable_class():
    model = joblib.load(LIVE_MINUTES_BAND_MODEL_PATH)

    assert model.__class__.__module__ == "squadmetric.minutes_model"
    assert model.__class__.__name__ == "MinutesBandConditionalModel"


def test_unstarted_live_bootstrap_is_preseason():
    bootstrap = {
        "events": [
            {
                "id": 1,
                "deadline_time": "2026-08-21T17:30:00Z",
                "is_next": True,
                "finished": False,
            }
        ]
    }
    state = _detect_season_state(
        bootstrap,
        {"season": "2026-27"},
        now=datetime(2026, 7, 26, tzinfo=UTC),
    )

    assert state == "pre_season"


def test_artifact_paths_survive_windows_to_linux_deployment():
    assert resolve_artifact_path(
        r"C:\Users\builder\squadmetric\data\processed\players_current.csv"
    ) == (
        PROJECT_ROOT / "data" / "processed" / "players_current.csv"
    )
    assert resolve_artifact_path(
        r"D:\build\squadmetric\models\live_2026_27_models.json"
    ) == (PROJECT_ROOT / "models" / "live_2026_27_models.json")
    assert portable_artifact_path(
        PROJECT_ROOT / "models" / "live_2026_27_models.json"
    ) == "models/live_2026_27_models.json"


def test_preseason_priors_match_names_not_season_local_ids():
    players = pd.DataFrame(
        [
            {
                "element_id": 1,
                "player_name": "Returning Player",
                "position": "Midfielder",
                "status": "a",
                "minutes": 0,
                "total_points": 0,
                "points_per_game": 0.0,
                "form": 0.0,
            },
            {
                "element_id": 9,
                "player_name": "Different New Player",
                "position": "Midfielder",
                "status": "a",
                "minutes": 0,
                "total_points": 0,
                "points_per_game": 0.0,
                "form": 0.0,
            },
        ]
    )
    history = pd.DataFrame(
        [
            {
                "season": "2025-26",
                "player_id": 9,
                "player_name": "Returning Player",
                "position": "MID",
                "gameweek": gameweek,
                "minutes": 90,
                "total_points": points,
            }
            for gameweek, points in ((36, 5), (37, 7), (38, 9))
        ]
    )

    output = add_preseason_priors(players, history).set_index("player_name")

    assert output.loc["Returning Player", "form"] == 7.0
    assert output.loc["Returning Player", "prior_source"] == "returning_player_2025-26"
    assert (
        output.loc["Different New Player", "prior_source"]
        == "new_player_position_prior"
    )
    assert output.loc["Different New Player", "form"] == 3.4


def test_season_stats_stay_official_once_the_season_has_started():
    players = pd.DataFrame(
        {
            "element_id": [1, 2],
            "player_name": ["Returning Regular", "Returning Reserve"],
            "position": ["Midfielder", "Goalkeeper"],
            "status": ["a", "a"],
            "minutes": [1300, 0],
            "total_points": [80, 0],
            "points_per_game": [5.3, 0.0],
            "form": [7.0, 0.0],
            "value_score": [9.4, 0.0],
        }
    )
    history = pd.DataFrame(
        {
            "season": "2025-26",
            "player_name": ["Returning Regular", "Returning Reserve"],
            "position": ["MID", "GKP"],
            "gameweek": [38, 38],
            "minutes": [90, 90],
            "total_points": [2, 6],
        }
    )

    with_priors = add_preseason_priors(players, history)
    output = restore_official_season_stats(with_priors, players).set_index("element_id")

    assert with_priors.set_index("element_id").loc[1, "form"] == 2.0
    for column in ("form", "points_per_game", "value_score"):
        assert output[column].tolist() == players[column].tolist()
    # Forecasts still use the minutes prior for a player who has not featured.
    assert output.loc[2, "preseason_minutes_prior"] > 0


def test_launch_evidence_is_canonical_and_official_availability_caps_minutes():
    players = pd.DataFrame(
        [
            {
                "element_id": 1,
                "player_name": "Returning Player",
                "team_name": "Established FC",
                "season": "2026-27",
                "position": "Midfielder",
                "price": 6.0,
                "selected_by_percent": 5.0,
                "status": "a",
                "chance_of_playing_next_round": None,
                "minutes": 0,
                "total_points": 0,
                "points_per_game": 0.0,
                "form": 0.0,
                "value_score": 0.0,
            },
            {
                "element_id": 2,
                "player_name": "Evidence Defender",
                "team_name": "Hull City",
                "season": "2026-27",
                "position": "Defender",
                "price": 4.0,
                "selected_by_percent": 1.0,
                "status": "i",
                "chance_of_playing_next_round": 0,
                "minutes": 0,
                "total_points": 0,
                "points_per_game": 0.0,
                "form": 0.0,
                "value_score": 0.0,
                "defensive_contribution_per_90": 0.0,
            },
        ]
    )
    history = pd.DataFrame(
        [
            {
                "season": "2025-26",
                "player_name": "Returning Player",
                "position": "MID",
                "gameweek": gameweek,
                "minutes": 90,
                "total_points": 5,
            }
            for gameweek in range(1, 39)
        ]
    )
    evidence = [
        LaunchPlayerEvidence(
            season="2026-27",
            player_name="Evidence Defender",
            team_name="Hull City",
            inferred_start_probability=0.9,
            confidence=0.8,
            source_url="https://example.test/evidence",
            published_at=datetime(2026, 7, 1, tzinfo=UTC),
            observed_at=datetime(2026, 7, 2, tzinfo=UTC),
            evidence_type="official_test",
            notes="Test evidence",
            defensive_actions_per_90=11.0,
        )
    ]

    priors = add_preseason_priors(players, history, launch_evidence=evidence)
    ranked = add_rule_based_scores(priors).set_index("player_name")

    assert not any(column.endswith(("_x", "_y")) for column in priors.columns)
    assert ranked.loc["Returning Player", "preseason_minutes_prior"] == 1.0
    assert ranked.loc["Returning Player", "minutes_security"] == 1.0
    assert ranked.loc["Evidence Defender", "availability_probability"] == 0.0
    assert ranked.loc["Evidence Defender", "minutes_security"] == 0.0
    assert ranked.loc["Evidence Defender", "defensive_contribution_per_90"] == 11.0


def test_rules_manifest_reuses_identical_payload_across_retrievals(tmp_path: Path):
    bootstrap = {
        "events": [{"id": 1}, {"id": 38}],
        "chips": [],
        "element_types": [],
        "game_settings": {},
        "game_config": {"scoring": {}},
    }
    first = build_season_rules(
        bootstrap,
        season="2025-26",
        source_url="https://example.test",
        retrieved_at="2026-01-01T00:00:00Z",
    )
    second = build_season_rules(
        bootstrap,
        season="2025-26",
        source_url="https://example.test",
        retrieved_at="2026-01-02T00:00:00Z",
    )

    first_path = save_rules_manifest(first, root=tmp_path)
    second_path = save_rules_manifest(second, root=tmp_path)

    assert first_path == second_path
    assert rules_contract_hash(first) == rules_contract_hash(second)

    changed = build_season_rules(
        {
            **bootstrap,
            "game_config": {"scoring": {"transfer_cost": 8}},
        },
        season="2025-26",
        source_url="https://example.test",
    )
    assert rules_contract_hash(first) != rules_contract_hash(changed)
