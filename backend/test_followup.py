"""Run from the backend folder:  python -m pytest test_followup.py -v"""
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import followup
from followup import PAIN_ADVICE


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(followup.router)
    return TestClient(app)


def _ask(client, question, risk="HIGH RISK", language="en-IN"):
    return client.post(
        "/followup",
        json={"question": question, "risk_level": risk, "movement": "squat", "language": language},
    )


# --- fake Gemini, so no network is used ---


class _FakeModels:
    def __init__(self, calls, reply):
        self.calls, self.reply = calls, reply

    def generate_content(self, **kwargs):
        self.calls.append(kwargs)
        if isinstance(self.reply, Exception):
            raise self.reply
        return type("R", (), {"text": self.reply})()


@pytest.fixture
def fake_gemini(monkeypatch):
    from google import genai

    state = {"calls": [], "client_kwargs": [], "reply": "Keep your knees over your toes."}

    class FakeClient:
        def __init__(self, **kwargs):
            state["client_kwargs"].append(kwargs)
            self.models = _FakeModels(state["calls"], state["reply"])

    monkeypatch.setattr(followup, "GEMINI_API_KEY", "fake-key")
    monkeypatch.setattr(genai, "Client", FakeClient)
    return state


@pytest.fixture
def offline(monkeypatch):
    monkeypatch.setattr(followup, "GEMINI_API_KEY", "")


# --- question length ---


def test_question_over_500_chars_rejected(client, offline):
    assert _ask(client, "a" * 501).status_code == 422


def test_question_of_500_chars_allowed(client, offline):
    assert _ask(client, "a" * 500).status_code == 200


def test_empty_question_rejected(client, offline):
    assert _ask(client, "").status_code == 422


# --- pain check, offline path ---


# Each language's offline pain reply already says stop and see a physiotherapist.
PHYSIO_WORD = {"en-IN": "physiotherapist", "hi-IN": "फिजियोथेरेपिस्ट", "ta-IN": "பிசியோதெரபிஸ்ட"}


@pytest.mark.parametrize(
    "question",
    ["My knee hurts when I squat", "Is some PAIN normal?", "my ankle is sore", "knee feels swollen",
     "It's painful", "sharp feeling in my knee", "मेरे घुटने में दर्द है", "முழங்காலில் வலி"],
)
def test_offline_pain_says_stop_and_see_physio(client, offline, question):
    body = _ask(client, question).json()
    assert body["fallback"] is True
    assert body["answer"] == followup._offline_coach_reply(
        followup.FollowUpRequest(question="pain", risk_level="HIGH RISK", movement="squat")
    )
    assert "stop" in body["answer"].lower() and "physiotherapist" in body["answer"]


@pytest.mark.parametrize("language", ["en-IN", "hi-IN", "ta-IN"])
def test_offline_pain_reply_in_users_language(client, offline, language):
    body = _ask(client, "pain in my knee / दर्द / வலி", language=language).json()
    assert PHYSIO_WORD[language] in body["answer"]


@pytest.mark.parametrize("question", ["Can I play football?", "Why do my knees cave in?", "I live in Spain"])
def test_offline_no_pain_no_advice(client, offline, question):
    answer = _ask(client, question).json()["answer"]
    assert PAIN_ADVICE not in answer
    assert "Stop the exercise right away" not in answer


def test_offline_sport_reply_respects_high_risk(client, offline):
    assert "HIGH risk pattern" in _ask(client, "Can I play football?", risk="HIGH RISK").json()["answer"]
    low = _ask(client, "Can I play football?", risk="LOW RISK").json()["answer"]
    assert "HIGH risk pattern" not in low and "light, controlled training" in low


def test_offline_knee_keywords(client, offline):
    for q in ("Why do my knees cave in?", "my knee wobbles", "knees collapse"):
        assert "Inward knee cave-in" in _ask(client, q).json()["answer"], q


def test_placeholder_key_uses_offline(client, monkeypatch):
    monkeypatch.setattr(followup, "GEMINI_API_KEY", "your_gemini_api_key_here")
    assert _ask(client, "Can I play?").json()["fallback"] is True


# --- Gemini path ---


def test_gemini_rules_in_system_instruction_and_timeout(client, fake_gemini):
    r = _ask(client, "Can I play football?")
    body = r.json()
    assert body == {"answer": "Keep your knees over your toes.", "fallback": False}

    call = fake_gemini["calls"][0]
    # Question is the user content; rules live in the system instruction, not the content
    assert call["contents"] == "Can I play football?"
    rules = call["config"].system_instruction
    assert "Strict rules" in rules and "physiotherapist" in rules and "NEVER" in rules
    assert "Strict rules" not in call["contents"]
    # 10 second timeout (google-genai uses milliseconds)
    assert call["config"].http_options.timeout == 10_000
    assert fake_gemini["client_kwargs"][0]["http_options"].timeout == 10_000


def test_gemini_pain_appends_physio_advice_even_if_model_omits_it(client, fake_gemini):
    fake_gemini["reply"] = "Try a lighter version of the exercise."
    body = _ask(client, "My knee hurts a bit").json()
    assert body["fallback"] is False
    assert body["answer"] == f"Try a lighter version of the exercise. {PAIN_ADVICE}"


def test_gemini_no_pain_no_advice(client, fake_gemini):
    assert PAIN_ADVICE not in _ask(client, "How often should I train?").json()["answer"]


def test_gemini_error_or_timeout_falls_back_with_pain_advice(client, fake_gemini):
    fake_gemini["reply"] = TimeoutError("timed out")
    body = _ask(client, "There is pain in my knee").json()
    assert body["fallback"] is True
    assert "Stop the exercise right away" in body["answer"] and "physiotherapist" in body["answer"]


def test_gemini_pain_advice_not_duplicated(client, fake_gemini):
    fake_gemini["reply"] = f"Rest today. {PAIN_ADVICE}"
    assert _ask(client, "it hurts").json()["answer"].count(PAIN_ADVICE) == 1


def test_gemini_empty_reply_falls_back(client, fake_gemini):
    fake_gemini["reply"] = ""
    body = _ask(client, "Can I play?").json()
    assert body["fallback"] is True and body["answer"]
