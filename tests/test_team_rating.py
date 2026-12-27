import pandas as pd
import pytest
from api.routers.planner import _squad_after_advice
from api.team_rating import build_team_rating, grade_for_gap

POSITIONS = {"GK": 2, "DEF": 5, "MID": 5, "FWD": 3}


def _players(first_id: int, points: float) -> pd.DataFrame:
    """Fifteen players from five clubs who each project the same points."""

    positions = [position for position, count in POSITIONS.items() for _ in range(count)]
    return pd.DataFrame(
        {
            "player_id": range(first_id, first_id + 15),
            "player_name": [f"Player {first_id + index}" for index in range(15)],
            "position": positions,
            "team": [f"Team {index % 5}" for index in range(15)],
            "price": 5.0,
            "expected_points_adjusted": points,
            "probability_60_plus_minutes": 0.95,
        }
    )


def _rate(current_points: float, best_points: float, **after: object) -> dict:
    squad, best = _players(1, current_points), _players(101, best_points)
    frame = pd.concat([squad, best], ignore_index=True)
    frames = {gameweek: frame.copy() for gameweek in range(17, 25)}
    return build_team_rating(squad=squad, frames=frames, bank=0.0, **after)


@pytest.mark.parametrize(
    ("percent_behind", "grade"),
    [
        (0, "A+"), (2, "A+"), (2.1, "A"), (5, "A-"), (7.5, "B+"), (9.7, "B"), (12, "B-"),
        (14, "C+"), (16, "C"), (18, "C-"), (22, "D"), (28, "E"), (28.1, "F"), (100, "F"),
    ],
)
def test_each_grade_covers_its_own_gap_to_the_best_squad(percent_behind, grade) -> None:
    assert grade_for_gap(percent_behind) == grade


def test_grade_compares_both_squads_over_the_same_weeks_without_transfers_or_chips() -> None:
    rating = _rate(4.5, 5.0)

    # Eleven starters plus the captain again, for three gameweeks.
    assert rating["projected_points"] == pytest.approx(4.5 * 12 * 3)
    assert rating["benchmark_points"] == pytest.approx(5.0 * 12 * 3)
    assert rating["gap_to_best"] == pytest.approx(18)
    assert (rating["grade"], rating["score"]) == ("B", 90.0)
    assert (rating["after_grade"], rating["after_score"]) == ("B", 90.0)


def test_grade_after_the_plan_counts_this_weeks_squad_and_its_hit() -> None:
    better = _players(1, 4.5)
    better.loc[better.index[-3:], "player_id"] = [113, 114, 115]

    free, paid = (_rate(4.5, 5.0, squad_after=better, hit_cost=hit) for hit in (0, 4))

    # Three better forwards, one of them captain, add half a point four times a week.
    assert free["recommended_projected_points"] == pytest.approx(162 + 6)
    assert paid["recommended_projected_points"] == pytest.approx(162 + 6 - 4)
    assert (free["grade"], free["after_grade"]) == ("B", "B+")
    assert paid["after_grade"] == "B"


def test_a_weak_squad_is_not_marked_as_strong() -> None:
    weak, strong = _rate(3.0, 5.0), _rate(4.9, 5.0)

    assert (weak["grade"], weak["factors"][0]["status"]) == ("F", "improvable")
    assert (strong["grade"], strong["factors"][0]["status"]) == ("A+", "strong")


def test_a_free_hit_squad_does_not_change_the_grade() -> None:
    players = [
        {"element_id": index, "name": f"Player {index}", "position": "MID", "price": 5.0}
        for index in range(1, 16)
    ]
    decision = {
        "chip": None,
        "starting_ids": list(range(1, 12)),
        "bench_order": [12, 13, 14, 15],
    }

    assert list(_squad_after_advice(decision, players)["player_id"]) == list(range(1, 16))
    assert _squad_after_advice({**decision, "chip": "freehit"}, players) is None
    assert _squad_after_advice(None, players) is None
