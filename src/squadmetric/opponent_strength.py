"""One definition of which FPL team rating describes a player's opponent.

FPL names its team ratings from the side of whoever faces that team:
``strength_overall_home`` is how hard the team is for opponents playing at home.
So a player at home meets the opponent's *home* rating. FPL's own fixture
difficulty follows this rule in all 380 fixtures of 2026/27.

Tables saved before December 2026 used the opposite rating. Every table now says
which rule it follows, so the two meanings can never be trained or served together.
"""

from __future__ import annotations

import pandas as pd

VENUE_COLUMN = "opponent_strength_venue"
PLAYER_VENUE = "player"


def opponent_rating_key(player_at_home: bool) -> str:
    """Name the opponent's rating that applies at the player's venue."""

    return "strength_overall_home" if player_at_home else "strength_overall_away"


def follows_player_venue(players: pd.DataFrame) -> bool:
    return VENUE_COLUMN in players and bool(players[VENUE_COLUMN].eq(PLAYER_VENUE).all())


def require_player_venue(players: pd.DataFrame) -> None:
    """Stop rather than train on rows that mix the two meanings."""

    if not follows_player_venue(players):
        raise ValueError(
            "Opponent strength in this table is not marked as using the player's venue. "
            "Run scripts/convert_opponent_strength.py for current-season rows, or "
            "python -m squadmetric.historical_data for completed seasons."
        )


def use_player_venue(players: pd.DataFrame) -> pd.DataFrame:
    """Convert a completed-season table saved with the opposite rating.

    A season's table shows each team from both venues. One rating of a team is
    therefore the sum of its two ratings minus the other, and the same holds for
    the average stored on a double Gameweek row.
    """

    if follows_player_venue(players):
        return players
    if VENUE_COLUMN in players:
        raise ValueError("Opponent strength follows a mix of venue rules in this table")
    output = players.copy()
    opponents = output["opponent_team"].astype(str)
    single = output[
        ~opponents.str.contains("+", regex=False) & output["home_or_away"].isin(["H", "A"])
    ]
    both_venues = (
        single.groupby(["season", "opponent_team", "home_or_away"])["opponent_strength"]
        .first()
        .unstack("home_or_away")
        .reindex(columns=["H", "A"])
        .sum(axis=1, min_count=2)
        .to_dict()
    )
    totals = [
        sum(both_venues.get((season, name), float("nan")) for name in names) / len(names)
        for season, names in zip(output["season"], opponents.str.split("+"), strict=True)
    ]
    converted = pd.Series(totals, index=output.index) - output["opponent_strength"]
    if (converted.isna() & output["opponent_strength"].notna()).any():
        raise ValueError(
            "Cannot convert opponent strength: some teams were not seen at both venues. "
            "Rebuild the table with python -m squadmetric.historical_data."
        )
    output["opponent_strength"] = converted
    output[VENUE_COLUMN] = PLAYER_VENUE
    return output
