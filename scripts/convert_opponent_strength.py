"""Move the live bundle to the corrected opponent-strength venue and retrain it.

Current-season rows saved before the December 2026 fix hold the opponent's rating
for the wrong venue. Run this once after merging that fix, and again if later rows
arrive from a branch without it. For each unconverted Gameweek it finds the ratings
that reproduce every stored value exactly, then recomputes the feature from them.

    python scripts/convert_opponent_strength.py --output-dir <folder>   # try it first
    python scripts/convert_opponent_strength.py --publish
"""

from __future__ import annotations

import argparse
import json
import subprocess
import tempfile
from collections.abc import Iterator
from dataclasses import asdict
from functools import lru_cache
from pathlib import Path
from typing import Any

import pandas as pd

from squadmetric.artifact_contract import (
    CURRENT_ARTIFACT_MANIFEST_PATH,
    LIVE_CURRENT_HISTORY_PATH,
    PROJECT_ROOT,
    file_sha256,
    validate_current_artifacts,
)
from squadmetric.live_model_training import (
    LIVE_MODEL_METADATA_PATH,
    MODELS_DIR,
    train_live_models,
)
from squadmetric.opponent_strength import PLAYER_VENUE, VENUE_COLUMN, opponent_rating_key
from squadmetric.post_gameweek_refresh import publish_transactionally
from squadmetric.season_rules import payload_hash
from squadmetric.step4_models import load_historical_player_gameweeks

SNAPSHOTS = PROJECT_ROOT / "data" / "raw" / "snapshots" / "2026-27"
FIXTURES = PROJECT_ROOT / "data" / "raw" / "fixtures.json"
TRACKED_BOOTSTRAP = "data/raw/bootstrap-static.json"


def _bootstraps(expected_hash: str) -> Iterator[dict[str, Any]]:
    """The exact pre-deadline snapshot if it is here, then every committed one."""

    for path in SNAPSHOTS.glob(f"bootstrap-*-{expected_hash[:16]}.json"):
        payload = json.loads(path.read_text(encoding="utf-8"))
        if payload_hash(payload) == expected_hash:
            yield payload
    yield from _committed_bootstraps()


@lru_cache(maxsize=1)
def _committed_bootstraps() -> tuple[dict[str, Any], ...]:
    commits = _git("log", "--format=%h", "--since=2026-08-01", "--", TRACKED_BOOTSTRAP)
    return tuple(
        json.loads(_git("show", f"{commit}:{TRACKED_BOOTSTRAP}")) for commit in commits.split()
    )


def _git(*arguments: str) -> str:
    return subprocess.run(
        ["git", *arguments], cwd=PROJECT_ROOT, capture_output=True, check=True
    ).stdout.decode("utf-8")


def _strengths(
    bootstrap: dict[str, Any], fixtures: list[dict[str, Any]], *, corrected: bool
) -> dict[int, float]:
    """Each player's average opponent rating, by the corrected or the old rule."""

    ratings = {int(team["id"]): team for team in bootstrap["teams"]}
    met: dict[int, list[float]] = {}
    for fixture in fixtures:
        home, away = int(fixture["team_h"]), int(fixture["team_a"])
        for team, opponent, at_home in ((home, away, True), (away, home, False)):
            key = opponent_rating_key(at_home if corrected else not at_home)
            met.setdefault(team, []).append(float(ratings[opponent][key]))
    return {
        int(player["id"]): sum(values) / len(values)
        for player in bootstrap["elements"]
        if (values := met.get(int(player["team"])))
    }


def convert_live_rows(live: pd.DataFrame, fixtures: list[dict[str, Any]]) -> pd.DataFrame:
    output = live.copy()
    if VENUE_COLUMN not in output:
        output.insert(output.columns.get_loc("opponent_strength") + 1, VENUE_COLUMN, None)
    for gameweek, rows in output[output[VENUE_COLUMN].ne(PLAYER_VENUE)].groupby("gameweek"):
        played = [fixture for fixture in fixtures if fixture["event"] == gameweek]
        for bootstrap in _bootstraps(str(rows["predeadline_bootstrap_hash"].iloc[0])):
            stored = rows["player_id"].map(_strengths(bootstrap, played, corrected=False))
            if stored.eq(rows["opponent_strength"]).all():
                output.loc[rows.index, "opponent_strength"] = rows["player_id"].map(
                    _strengths(bootstrap, played, corrected=True)
                )
                output.loc[rows.index, VENUE_COLUMN] = PLAYER_VENUE
                break
        else:
            raise SystemExit(f"No saved ratings reproduce GW{gameweek}; nothing was changed")
        print(f"GW{gameweek}: converted {len(rows)} rows")
    return output


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--output-dir", type=Path, help="Write here; leave the live bundle alone.")
    target.add_argument("--publish", action="store_true", help="Replace the live bundle.")
    arguments = parser.parse_args()

    manifest = json.loads(CURRENT_ARTIFACT_MANIFEST_PATH.read_text(encoding="utf-8"))
    fixtures = json.loads(FIXTURES.read_text(encoding="utf-8"))
    with tempfile.TemporaryDirectory(prefix="fpl-opponent-strength-") as temporary:
        folder = arguments.output_dir or Path(temporary)
        folder.mkdir(parents=True, exist_ok=True)
        history = folder / LIVE_CURRENT_HISTORY_PATH.name
        convert_live_rows(pd.read_csv(LIVE_CURRENT_HISTORY_PATH), fixtures).to_csv(
            history, index=False, lineterminator="\n"
        )
        metadata = train_live_models(
            load_historical_player_gameweeks(),
            output_dir=folder,
            # Same data cutoff as before, so keep the refresh's own timestamp.
            generated_at=manifest["generated_at"],
            finalized_current_season=pd.read_csv(history),
            finalized_current_season_file_hash=file_sha256(history),
        )
        # The refresh job runs on Linux, so keep its line endings and a readable diff.
        saved_metadata = folder / LIVE_MODEL_METADATA_PATH.name
        saved_metadata.write_bytes(saved_metadata.read_bytes().replace(b"\r\n", b"\n"))
        manifest["live_history_hash"] = file_sha256(history)
        manifest["model_metadata_hash"] = file_sha256(saved_metadata)
        staged_manifest = folder / CURRENT_ARTIFACT_MANIFEST_PATH.name
        staged_manifest.write_text(
            json.dumps(manifest, indent=2, sort_keys=True) + "\n",
            encoding="utf-8",
            newline="\n",
        )
        print(json.dumps(asdict(metadata)["artifacts"], indent=2))
        if not arguments.publish:
            print(f"Wrote the converted bundle to {folder}; the live bundle is unchanged")
            return
        staged = {
            history: LIVE_CURRENT_HISTORY_PATH,
            staged_manifest: CURRENT_ARTIFACT_MANIFEST_PATH,
            **{path: MODELS_DIR / path.name for path in folder.glob("live_2026_27_*.joblib")},
            saved_metadata: LIVE_MODEL_METADATA_PATH,
        }

        def check() -> None:
            readiness = validate_current_artifacts(check_models=True)
            if not readiness.ready:
                raise RuntimeError("; ".join(readiness.errors))

        publish_transactionally(staged, protected_paths=(), finalize=check)
        print("Published the converted live bundle")


if __name__ == "__main__":
    main()
