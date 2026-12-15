"""Run from the backend folder:  python -m pytest test_history.py -v"""
import history
from fastapi import FastAPI
from fastapi.testclient import TestClient

app = FastAPI()
app.include_router(history.router)
client = TestClient(app)


def make(user, valgus, left, risk, movement="squat"):
    return {
        "user_id": user, "movement": movement, "valgus_angle": valgus,
        "left_pct": left, "right_pct": 100 - left, "knee_flexion": 140,
        "risk_level": risk,
    }


def setup_function():
    history._db = None
    history.DATA_FILE = history.Path(__file__).parent / "data" / "test_sessions.json"
    if history.DATA_FILE.exists():
        history.DATA_FILE.unlink()


def teardown_function():
    # Leave no test data behind after each test
    if history.DATA_FILE.exists():
        history.DATA_FILE.unlink()


def test_first_test_has_no_trend():
    res = client.post("/sessions", json=make("asha", 19.0, 60, "HIGH RISK")).json()
    assert len(res["sessions"]) == 1
    assert res["trend"] is None


def test_retest_is_compared_with_first_test():
    client.post("/sessions", json=make("asha", 19.0, 60, "HIGH RISK"))
    client.post("/sessions", json=make("asha", 15.0, 56, "MODERATE RISK"))
    res = client.post("/sessions", json=make("asha", 11.5, 52, "MODERATE RISK")).json()
    assert res["trend"]["tests_taken"] == 3
    assert res["trend"]["valgus_change"] == -7.5
    assert res["trend"]["asymmetry_change"] == -16
    assert "down 7.5" in res["trend"]["summary"]


def test_movements_are_tracked_separately():
    client.post("/sessions", json=make("asha", 19.0, 60, "HIGH RISK", "squat"))
    res = client.post("/sessions", json=make("asha", 12.0, 52, "MODERATE RISK", "jump")).json()
    assert res["trend"] is None
    assert len(client.get("/sessions/asha").json()["sessions"]) == 2


def test_flagged_requires_admin_password(monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", "secret123")
    assert client.get("/physio/flagged").status_code == 403
    assert client.get("/physio/flagged", headers={"X-Admin-Password": "wrong"}).status_code == 403


def test_flagged_uses_latest_test_only(monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", "secret123")
    client.post("/sessions", json=make("asha", 19.0, 60, "HIGH RISK"))
    client.post("/sessions", json=make("asha", 9.0, 51, "LOW RISK"))   # improved
    client.post("/sessions", json=make("ravi", 22.0, 62, "HIGH RISK"))
    flagged = client.get("/physio/flagged", headers={"X-Admin-Password": "secret123"}).json()
    assert [f["user_id"] for f in flagged] == ["ravi"]


def test_user_can_delete_their_data():
    client.post("/sessions", json=make("asha", 19.0, 60, "HIGH RISK"))
    assert client.delete("/sessions/asha").json() == {"deleted": 1}
    assert client.get("/sessions/asha").json()["sessions"] == []
    assert client.delete("/sessions/asha").status_code == 404
