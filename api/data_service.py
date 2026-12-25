import json
import logging
from functools import lru_cache
from pathlib import Path
from typing import Any

import pandas as pd

from squadmetric.artifact_contract import resolve_artifact_path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"
RAW_DIR = PROJECT_ROOT / "data" / "raw"
REFERENCE_DIR = PROJECT_ROOT / "data" / "reference" / "model_evaluation"

PLAYERS_RANKED_REQUIRED_COLUMNS = [
    "player_name",
    "team_name",
    "position",
    "price",
    "points_per_game",
    "form",
    "minutes_security",
    "value_score",
    "captain_score",
    "transfer_score",
    "defensive_contribution_per_90",
]

PLAYERS_RANKED_NUMERIC_COLUMNS = [
    "price",
    "total_points",
    "points_per_game",
    "form",
    "minutes",
    "selected_by_percent",
    "value_score",
    "minutes_security",
    "ownership_risk",
    "captain_score",
    "transfer_score",
    "defensive_contribution",
    "defensive_contribution_per_90",
    "defensive_contribution_per_90_norm",
]

DATA_FILES = {
    "players": "players_ranked.csv",
    "raw_accuracy": "step7_raw_accuracy.csv",
    "adjusted_accuracy": "step7_adjusted_accuracy.csv",
    "captaincy_backtest": "step7_captaincy_backtest.csv",
    "top10_metrics": "step7_top10_metrics.csv",
    "historical_player_gw": "historical_player_gw.csv",
}

REFERENCE_FALLBACK_KEYS = {
    "raw_accuracy",
    "adjusted_accuracy",
    "captaincy_backtest",
    "top10_metrics",
}


def _dataset_path(key: str) -> Path | None:
    filename = DATA_FILES.get(key)
    if filename is None:
        return None
    processed_path = PROCESSED_DIR / filename
    if processed_path.exists() or key not in REFERENCE_FALLBACK_KEYS:
        return processed_path
    reference_path = REFERENCE_DIR / filename
    return reference_path if reference_path.exists() else processed_path


@lru_cache(maxsize=len(DATA_FILES) * 4)
def _load_dataset_versioned(key: str, modified_ns: int) -> pd.DataFrame:
    del modified_ns
    path = _dataset_path(key)
    if path is None:
        logging.warning("Unknown data key requested: %s", key)
        return pd.DataFrame()
    if not path.exists():
        logging.warning("Data file is missing: %s", path)
        return pd.DataFrame()

    return pd.read_csv(path)


def load_dataset(key: str) -> pd.DataFrame:
    path = _dataset_path(key)
    if path is None:
        logging.warning("Unknown data key requested: %s", key)
        return pd.DataFrame()
    modified_ns = path.stat().st_mtime_ns if path.exists() else 0
    return _load_dataset_versioned(key, modified_ns)


def to_records(dataframe: pd.DataFrame) -> list[dict[str, Any]]:
    if dataframe.empty:
        return []

    clean = dataframe.astype(object).where(pd.notna(dataframe), None)
    return clean.to_dict(orient="records")


def players() -> pd.DataFrame:
    return load_dataset("players").copy()


def raw_accuracy() -> pd.DataFrame:
    return load_dataset("raw_accuracy").copy()


def adjusted_accuracy() -> pd.DataFrame:
    return load_dataset("adjusted_accuracy").copy()


def captaincy_backtest() -> pd.DataFrame:
    return load_dataset("captaincy_backtest").copy()


def top10_metrics() -> pd.DataFrame:
    return load_dataset("top10_metrics").copy()


def historical_player_gw() -> pd.DataFrame:
    return load_dataset("historical_player_gw").copy()


def _live_history_path() -> Path:
    manifest_path = PROCESSED_DIR / "current_artifact_manifest.json"
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError, OSError, TypeError):
        manifest = {}
    return resolve_artifact_path(
        manifest.get("live_history_path")
        or (PROCESSED_DIR / "live_2026_27_player_gw.csv")
    )


def live_current_player_gw() -> pd.DataFrame:
    """Return finalized rows captured for the active live season."""

    path = _live_history_path()
    if not path.is_file():
        logging.warning("Live current-season history is missing: %s", path)
        return pd.DataFrame()
    return _load_csv_path_versioned(str(path), path.stat().st_mtime_ns).copy()


def serving_history_version() -> tuple[int, ...]:
    """Change whenever a file behind ``serving_player_gw`` changes."""

    paths = (_dataset_path("historical_player_gw"), _live_history_path())
    return tuple(
        path.stat().st_mtime_ns if path is not None and path.is_file() else 0
        for path in paths
    )


@lru_cache(maxsize=8)
def _load_csv_path_versioned(path: str, modified_ns: int) -> pd.DataFrame:
    del modified_ns
    return pd.read_csv(Path(path))


def serving_player_gw() -> pd.DataFrame:
    """Combine training history with finalized current-season observations.

    The live file intentionally remains separate from the immutable historical
    training table.  Recommendation serving, however, needs both: the model was
    trained on history while rolling minutes and form must come from the current
    season.  Current ingestion names the observed points target
    ``next_gameweek_points``; projection baselines use the clearer
    ``total_points`` alias.
    """

    historical = historical_player_gw()
    live = live_current_player_gw()
    if live.empty:
        return historical

    live = live.copy()
    if "total_points" not in live.columns and "next_gameweek_points" in live.columns:
        live["total_points"] = live["next_gameweek_points"]
    if historical.empty:
        return live
    return pd.concat([historical, live], ignore_index=True, sort=False)


@lru_cache(maxsize=4)
def _bootstrap_static_versioned(modified_ns: int) -> dict[str, Any]:
    del modified_ns
    path = RAW_DIR / "bootstrap-static.json"
    if not path.exists():
        logging.warning("Bootstrap data file is missing: %s", path)
        return {}

    with path.open(encoding="utf-8") as file:
        return json.load(file)


def bootstrap_static() -> dict[str, Any]:
    path = RAW_DIR / "bootstrap-static.json"
    modified_ns = path.stat().st_mtime_ns if path.exists() else 0
    return _bootstrap_static_versioned(modified_ns)
