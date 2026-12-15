"""Run from the backend folder:  python -m pytest test_main.py -v"""
import re

import pytest
from fastapi.testclient import TestClient

import main

client = TestClient(main.app)

# Medical or gym words a non-gym-goer would not know
BANNED = [
    "acl", "patellar", "valgus", "bilateral", "eccentric", "isometric", "abductor",
    "glute", "flexion", "biomechanic", "tempo", "×",
]

FIELDS = {"risk_level", "knee_note", "balance_note", "stiffness_note", "advice", "exercises"}


@pytest.fixture(autouse=True)
def no_gemini(monkeypatch):
    monkeypatch.setattr(main, "GEMINI_API_KEY", "")


def _analyze(valgus, left, flexion, movement="squat"):
    r = client.post(
        "/analyze",
        json={"movement": movement, "valgus_angle": valgus, "left_pct": left,
              "right_pct": 100 - left, "knee_flexion": flexion},
    )
    assert r.status_code == 200
    return r.json()


CASES = [
    # (valgus, left_pct, knee_flexion, expected risk)
    (20.0, 50, 120, "HIGH RISK"),
    (5.0, 58, 120, "HIGH RISK"),  # 16 point split
    (12.0, 50, 120, "MODERATE RISK"),
    (5.0, 54, 120, "MODERATE RISK"),  # 8 point split
    (5.0, 50, 150, "MODERATE RISK"),  # stiff landing
    (5.0, 50, 147, "LOW RISK"),
    (5.0, 52, 120, "LOW RISK"),
]


@pytest.mark.parametrize("valgus,left,flexion,expected", CASES)
def test_risk_rules_unchanged(valgus, left, flexion, expected):
    assert _analyze(valgus, left, flexion)["risk_level"] == expected


@pytest.mark.parametrize("valgus,left,flexion,expected", CASES)
def test_plain_words_only(valgus, left, flexion, expected):
    body = _analyze(valgus, left, flexion)
    assert set(body) == FIELDS
    text = " ".join([body["knee_note"], body["balance_note"], body["stiffness_note"],
                     body["advice"], *body["exercises"]]).lower()
    for word in BANNED:
        assert not re.search(rf"\b{re.escape(word)}" if word.isalpha() else re.escape(word), text), word
    assert len(body["exercises"]) == 3


def test_knee_notes():
    assert "fell a lot inward" in _analyze(18.0, 50, 120)["knee_note"]
    assert "drifted a little inward" in _analyze(10.0, 50, 120)["knee_note"]
    assert "stayed nicely in line" in _analyze(9.9, 50, 120)["knee_note"]


def test_balance_note_describes_lean_not_weight():
    # left_pct above 50 means the left hip sat lower, i.e. a lean to the left
    assert _analyze(5.0, 60, 120)["balance_note"] == (
        "You leaned toward your left side as you moved, and your left hip dropped lower than the other."
    )
    assert "toward your right side" in _analyze(5.0, 40, 120)["balance_note"]
    assert _analyze(5.0, 53, 120)["balance_note"] == "You stayed level from side to side as you moved."


@pytest.mark.parametrize("valgus,left,flexion,expected", CASES)
def test_no_weight_wording_or_percent_split(valgus, left, flexion, expected):
    body = _analyze(valgus, left, flexion)
    text = " ".join([body["balance_note"], body["advice"]])
    assert "weight" not in text.lower()
    assert "%" not in text


def test_advice_matches_knee_and_lean_notes():
    # High risk from lean alone must not claim the knees fell inward
    body = _analyze(5.0, 58, 120)
    assert body["risk_level"] == "HIGH RISK"
    assert body["advice"].startswith("Your knees stayed well in line (5.0°) and you leaned toward your left side")
    body = _analyze(20.0, 50, 120)
    assert body["advice"].startswith("Your knees fell inward a lot (20.0°) and you stayed level from side to side.")


def test_gemini_prompt_says_lean_not_weight_and_has_timeout(monkeypatch):
    from google import genai

    calls, client_kwargs = [], []

    class FakeModels:
        def generate_content(self, **kwargs):
            calls.append(kwargs)
            return type("R", (), {"text": '{"advice": "Tip.", "exercises": ["a", "b", "c"]}'})()

    class FakeClient:
        def __init__(self, **kwargs):
            client_kwargs.append(kwargs)
            self.models = FakeModels()

    monkeypatch.setattr(main, "GEMINI_API_KEY", "fake-key")
    monkeypatch.setattr(genai, "Client", FakeClient)
    body = _analyze(5.0, 60, 120)
    assert body["advice"] == "Tip." and body["exercises"] == ["a", "b", "c"]

    prompt = calls[0]["contents"]
    assert "side-to-side lean" in prompt and "NOT body weight" in prompt
    assert calls[0]["config"].http_options.timeout == 10_000
    assert calls[0]["config"].response_mime_type == "application/json"
    assert client_kwargs[0]["http_options"].timeout == 10_000


def test_gemini_failure_falls_back(monkeypatch):
    from google import genai

    class BrokenClient:
        def __init__(self, **kwargs):
            raise TimeoutError("timed out")

    monkeypatch.setattr(main, "GEMINI_API_KEY", "fake-key")
    monkeypatch.setattr(genai, "Client", BrokenClient)
    assert "leaned toward your left side" in _analyze(5.0, 60, 120)["advice"]


def test_stiffness_note_threshold():
    assert "fairly straight legs" in _analyze(5.0, 50, 146)["stiffness_note"]
    assert "bent your hips and knees well" in _analyze(5.0, 50, 145)["stiffness_note"]


def test_high_risk_advice_mentions_physiotherapist():
    assert "physiotherapist" in _analyze(20.0, 50, 120)["advice"]
