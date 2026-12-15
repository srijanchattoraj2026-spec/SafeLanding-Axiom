import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import auth

ADMIN_KEY = "test-admin-key"
ADMIN_PASSWORD = "test-admin-password"


@pytest.fixture
def client(tmp_path, monkeypatch):
    # Never touch the real safelanding_users.db
    monkeypatch.setattr(auth, "DB_PATH", str(tmp_path / "test_users.db"))
    monkeypatch.setenv("ADMIN_KEY", ADMIN_KEY)
    monkeypatch.setenv("ADMIN_PASSWORD", ADMIN_PASSWORD)
    app = FastAPI()
    app.include_router(auth.router)
    return TestClient(app)


def _register(client, email="Jane.Doe@Example.com", password="s3cret!"):
    return client.post(
        "/auth/register",
        json={"full_name": "Jane Doe", "email": email, "password": password, "sport": "Basketball"},
    )


def test_register(client):
    r = _register(client)
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "registered"
    assert body["email"] == "jane.doe@example.com"
    assert body["full_name"] == "Jane Doe"
    assert body["sport"] == "Basketball"
    assert body["user_id"].startswith("jane_doe_")


def test_password_is_salted_scrypt(client):
    _register(client)
    conn = auth.get_db()
    stored = conn.execute("SELECT password_hash FROM users").fetchone()["password_hash"]
    conn.close()
    assert stored.startswith("scrypt$")
    assert "s3cret!" not in stored
    # Same password hashed twice gives different results (random salt)
    assert auth.hash_password("s3cret!") != auth.hash_password("s3cret!")


def test_duplicate_email(client):
    assert _register(client).status_code == 200
    r = _register(client, email="  jane.doe@example.com ")
    assert r.status_code == 409


def test_login_success(client):
    _register(client)
    r = client.post("/auth/login", json={"email": "JANE.DOE@example.com", "password": "s3cret!"})
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "authenticated"
    assert body["email"] == "jane.doe@example.com"
    assert set(body) == {"status", "user_id", "full_name", "email", "sport"}


def test_login_wrong_password(client):
    _register(client)
    r = client.post("/auth/login", json={"email": "jane.doe@example.com", "password": "wrong"})
    assert r.status_code == 401


def test_login_unknown_email(client):
    r = client.post("/auth/login", json={"email": "nobody@example.com", "password": "x"})
    assert r.status_code == 401


def test_accounts_with_correct_key(client):
    _register(client)
    r = client.get("/auth/accounts", headers={"X-Admin-Key": ADMIN_KEY})
    assert r.status_code == 200
    body = r.json()
    assert body["total_accounts"] == 1
    acct = body["accounts"][0]
    assert acct["email"] == "jane.doe@example.com"
    assert "password_hash" not in acct


def test_accounts_with_wrong_key(client):
    r = client.get("/auth/accounts", headers={"X-Admin-Key": "nope"})
    assert r.status_code == 401


def test_accounts_without_key(client):
    r = client.get("/auth/accounts")
    assert r.status_code == 401


def test_accounts_admin_key_not_set(client, monkeypatch):
    monkeypatch.delenv("ADMIN_KEY", raising=False)
    r = client.get("/auth/accounts", headers={"X-Admin-Key": ADMIN_KEY})
    assert r.status_code == 503


# --- X-Admin-Password (what the frontend-ui admin portal sends) ---


def test_accounts_with_correct_admin_password(client):
    _register(client)
    r = client.get("/auth/accounts", headers={"X-Admin-Password": ADMIN_PASSWORD})
    assert r.status_code == 200
    body = r.json()
    assert body["total_accounts"] == 1
    acct = body["accounts"][0]
    # Fields the admin table reads
    assert set(acct) == {"id", "user_id", "full_name", "email", "sport", "created_at"}
    assert "T" in acct["created_at"]


def test_accounts_with_wrong_admin_password(client):
    r = client.get("/auth/accounts", headers={"X-Admin-Password": "nope"})
    assert r.status_code == 401
    assert "detail" in r.json()


def test_accounts_admin_password_not_set(client, monkeypatch):
    monkeypatch.delenv("ADMIN_PASSWORD", raising=False)
    r = client.get("/auth/accounts", headers={"X-Admin-Password": ADMIN_PASSWORD})
    assert r.status_code == 503


def test_accounts_nothing_configured(client, monkeypatch):
    monkeypatch.delenv("ADMIN_KEY", raising=False)
    monkeypatch.delenv("ADMIN_PASSWORD", raising=False)
    assert client.get("/auth/accounts").status_code == 503


def test_admin_password_has_no_default(client, monkeypatch):
    monkeypatch.delenv("ADMIN_PASSWORD", raising=False)
    monkeypatch.delenv("ADMIN_KEY", raising=False)
    r = client.get("/auth/accounts", headers={"X-Admin-Password": "AXIOM"})
    assert r.status_code == 503
    r = client.post("/auth/admin/verify", json={"password": "AXIOM"})
    assert r.status_code == 503


def test_admin_verify_success(client):
    r = client.post("/auth/admin/verify", json={"password": ADMIN_PASSWORD})
    assert r.status_code == 200
    assert r.json() == {"status": "authorized"}


def test_admin_verify_wrong_password(client):
    r = client.post("/auth/admin/verify", json={"password": "nope"})
    assert r.status_code == 403
    assert r.json()["detail"] == "Invalid admin password."


def test_admin_verify_not_set(client, monkeypatch):
    monkeypatch.delenv("ADMIN_PASSWORD", raising=False)
    r = client.post("/auth/admin/verify", json={"password": ADMIN_PASSWORD})
    assert r.status_code == 503


# --- exercises and followup, as the frontend-ui calls them ---


@pytest.fixture
def app_client(tmp_path, monkeypatch):
    monkeypatch.setattr(auth, "DB_PATH", str(tmp_path / "test_users.db"))
    import exercises
    import followup

    monkeypatch.setattr(followup, "GEMINI_API_KEY", "")
    app = FastAPI()
    app.include_router(exercises.router)
    app.include_router(followup.router)
    return TestClient(app)


FRONTEND_EXERCISE_IDS = [
    "glute-bridge", "side-lying-leg-raise", "slow-squat", "single-leg-balance",
    "step-down", "soft-landing-practice", "wall-sit", "calf-raise",
]


def test_exercises_library_shape(app_client):
    r = app_client.get("/exercises")
    assert r.status_code == 200
    library = r.json()
    for ex_id in FRONTEND_EXERCISE_IDS:
        ex = library[ex_id]
        assert isinstance(ex["name"], str)
        assert isinstance(ex["sets"], str)
        assert isinstance(ex["helps_with"], str)
        assert isinstance(ex["steps"], list) and ex["steps"]


def test_followup_shape(app_client):
    r = app_client.post(
        "/followup",
        json={"question": "Can I play?", "risk_level": "HIGH RISK", "movement": "squat", "language": "en-IN"},
    )
    assert r.status_code == 200
    body = r.json()
    assert isinstance(body["answer"], str) and body["answer"]
