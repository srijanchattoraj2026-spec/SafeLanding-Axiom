"""Run from the backend folder:  python -m pytest test_exercises.py -v"""
import re

from fastapi import FastAPI
from fastapi.testclient import TestClient

import exercises
from exercises import EXERCISES

app = FastAPI()
app.include_router(exercises.router)
client = TestClient(app)


def _text(ex):
    return " ".join([ex["name"], ex["helps_with"], ex["sets"], ex["safety"], *ex["steps"]]).lower()


def test_every_exercise_has_safety():
    library = client.get("/exercises").json()
    assert set(library) == set(EXERCISES)
    for ex_id, ex in library.items():
        assert isinstance(ex.get("safety"), str) and ex["safety"].strip(), ex_id


def test_no_gym_word_glutes():
    for ex_id, ex in EXERCISES.items():
        assert not re.search(r"\bglute", _text(ex)), ex_id


def test_soft_landing_is_small_hop_starting_slow():
    ex = EXERCISES["soft-landing-practice"]
    text = _text(ex)
    assert "small hop" in text
    assert ex["steps"][1].lower().startswith("start slow")
    # The slow start keeps feet on the floor before any hop
    assert "without leaving the floor" in ex["steps"][1]
    assert "drop quickly" not in text


def test_step_down_uses_bottom_stair_and_railing_never_a_book():
    ex = EXERCISES["step-down"]
    steps = " ".join(ex["steps"]).lower()
    assert "bottom stair" in steps
    assert "railing" in steps
    assert "book" not in steps
    assert "never" in ex["safety"].lower() and "book" in ex["safety"].lower()
    # Says which foot stays on the step, for both sides
    assert "keep your right foot on the step" in steps
    assert "keep your left foot on the step" in steps


def test_wall_sit_foot_distance_and_depth():
    ex = EXERCISES["wall-sit"]
    steps = " ".join(ex["steps"]).lower()
    assert "two of your own foot-lengths from the wall" in steps
    assert "thighs are level with the floor or higher" in steps
    assert "never go lower" in steps
    assert "thighs level" in ex["safety"].lower()


def test_get_single_exercise_and_404():
    assert client.get("/exercises/wall-sit").json()["name"] == "Wall Sit"
    assert client.get("/exercises/nope").status_code == 404
