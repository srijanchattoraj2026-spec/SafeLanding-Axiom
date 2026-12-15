"""
SafeLanding - test history and weekly trend.

Saves each screening result per user, compares it with that user's FIRST test,
lets a user delete their data, and lists high-risk users for the physio view.

Storage:
  - Firestore, if FIREBASE_CREDENTIALS in .env points to a service-account JSON file
  - otherwise a local file (backend/data/sessions.json), so it works with no setup

Only angles and scores are stored. No video ever reaches this file.
"""
import json
import os
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(tags=["history"])

DATA_FILE = Path(__file__).parent / "data" / "sessions.json"
_lock = threading.Lock()
_db = None  # Firestore client, or None when using the local file


def _init_firestore():
    """Connect to Firestore if credentials are configured; otherwise stay local."""
    global _db
    cred_path = os.getenv("FIREBASE_CREDENTIALS", "").strip()
    if not cred_path or not Path(cred_path).exists():
        return
    try:
        import firebase_admin
        from firebase_admin import credentials, firestore

        if not firebase_admin._apps:
            firebase_admin.initialize_app(credentials.Certificate(cred_path))
        _db = firestore.client()
        print("History: using Firestore")
    except Exception as e:
        print("History: Firestore unavailable, using local file:", e)


_init_firestore()


# ---------- request / response shapes ----------

class SessionIn(BaseModel):
    user_id: str = Field(min_length=1, max_length=64)
    movement: str  # "squat", "jump", or "single-leg"
    valgus_angle: float
    left_pct: int
    right_pct: int
    knee_flexion: int
    risk_level: str  # exactly what /analyze returned


class Session(SessionIn):
    id: str
    created_at: str  # ISO time, UTC


class Trend(BaseModel):
    tests_taken: int
    first_test_at: str
    latest_test_at: str
    valgus_change: float      # negative = knee cave-in got smaller (better)
    asymmetry_change: int     # negative = left/right balance got closer (better)
    flexion_change: int       # negative = bending deeper on landing (softer)
    summary: str


class HistoryResponse(BaseModel):
    sessions: List[Session]
    trend: Optional[Trend] = None


class FlaggedUser(BaseModel):
    user_id: str
    movement: str
    valgus_angle: float
    asymmetry: int
    last_tested_at: str


# ---------- storage (Firestore or local file) ----------

def _read_file() -> List[dict]:
    if not DATA_FILE.exists():
        return []
    return json.loads(DATA_FILE.read_text(encoding="utf-8"))


def _write_file(rows: List[dict]) -> None:
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    DATA_FILE.write_text(json.dumps(rows, indent=2), encoding="utf-8")


def _save(row: dict) -> None:
    if _db:
        _db.collection("sessions").document(row["id"]).set(row)
        return
    with _lock:
        rows = _read_file()
        rows.append(row)
        _write_file(rows)


def _load(user_id: Optional[str] = None) -> List[dict]:
    """All sessions (or one user's), oldest first."""
    if _db:
        query = _db.collection("sessions")
        if user_id:
            from google.cloud.firestore_v1.base_query import FieldFilter
            query = query.where(filter=FieldFilter("user_id", "==", user_id))
        rows = [doc.to_dict() for doc in query.stream()]
    else:
        with _lock:
            rows = _read_file()
        if user_id:
            rows = [r for r in rows if r["user_id"] == user_id]
    return sorted(rows, key=lambda r: r["created_at"])


def _delete(user_id: str) -> int:
    if _db:
        from google.cloud.firestore_v1.base_query import FieldFilter
        docs = list(
            _db.collection("sessions")
            .where(filter=FieldFilter("user_id", "==", user_id))
            .stream()
        )
        for doc in docs:
            doc.reference.delete()
        return len(docs)
    with _lock:
        rows = _read_file()
        kept = [r for r in rows if r["user_id"] != user_id]
        _write_file(kept)
        return len(rows) - len(kept)


# ---------- trend against the user's own first test ----------

def _asymmetry(row: dict) -> int:
    return abs(row["left_pct"] - row["right_pct"])


def _build_trend(rows: List[dict]) -> Optional[Trend]:
    """Compare the latest test with the first. Needs 2+ tests of one movement."""
    if len(rows) < 2:
        return None
    first, latest = rows[0], rows[-1]
    valgus_change = round(latest["valgus_angle"] - first["valgus_angle"], 1)
    asymmetry_change = _asymmetry(latest) - _asymmetry(first)
    flexion_change = latest["knee_flexion"] - first["knee_flexion"]

    parts = []
    if valgus_change <= -1:
        parts.append(f"knee cave-in is down {abs(valgus_change)} degrees")
    elif valgus_change >= 1:
        parts.append(f"knee cave-in is up {valgus_change} degrees")
    else:
        parts.append("knee cave-in is about the same")
    if asymmetry_change <= -2:
        parts.append("left/right balance is more even")
    elif asymmetry_change >= 2:
        parts.append("left/right balance is less even")
    summary = "Since your first test, " + " and ".join(parts) + "."

    return Trend(
        tests_taken=len(rows),
        first_test_at=first["created_at"],
        latest_test_at=latest["created_at"],
        valgus_change=valgus_change,
        asymmetry_change=asymmetry_change,
        flexion_change=flexion_change,
        summary=summary,
    )


# ---------- endpoints ----------

@router.post("/sessions", response_model=HistoryResponse)
def save_session(body: SessionIn):
    """Save one finished test. Returns this movement's history and trend."""
    row = body.model_dump()
    row["id"] = uuid.uuid4().hex
    row["created_at"] = datetime.now(timezone.utc).isoformat()
    _save(row)
    rows = [r for r in _load(body.user_id) if r["movement"] == body.movement]
    return HistoryResponse(sessions=rows, trend=_build_trend(rows))


@router.get("/sessions/{user_id}", response_model=HistoryResponse)
def get_history(user_id: str, movement: Optional[str] = None):
    """A user's past tests, oldest first. Trend is given when ?movement= is set."""
    rows = _load(user_id)
    if movement:
        rows = [r for r in rows if r["movement"] == movement]
    return HistoryResponse(
        sessions=rows, trend=_build_trend(rows) if movement else None
    )


@router.delete("/sessions/{user_id}")
def delete_history(user_id: str):
    """Privacy: a user can wipe everything stored about them."""
    deleted = _delete(user_id)
    if deleted == 0:
        raise HTTPException(status_code=404, detail="No data stored for this user")
    return {"deleted": deleted}


@router.get("/physio/flagged", response_model=List[FlaggedUser])
def flagged_users(x_admin_password: str = Header(default=""), x_admin_key: str = Header(default="")):
    admin_pw = os.getenv("ADMIN_PASSWORD", "").strip()
    admin_key = os.getenv("ADMIN_KEY", "").strip()
    if not admin_pw and not admin_key:
        raise HTTPException(status_code=503, detail="Admin password is not configured on the server.")
    provided = x_admin_password.strip() or x_admin_key.strip()
    if not provided or provided not in {v for v in (admin_pw, admin_key) if v}:
        raise HTTPException(status_code=403, detail="Invalid admin password.")
    """Physio view: users whose MOST RECENT test was high risk, worst first."""
    latest = {}
    for row in _load():  # oldest first, so later rows overwrite earlier ones
        latest[row["user_id"]] = row
    flagged = [
        FlaggedUser(
            user_id=r["user_id"],
            movement=r["movement"],
            valgus_angle=r["valgus_angle"],
            asymmetry=_asymmetry(r),
            last_tested_at=r["created_at"],
        )
        for r in latest.values()
        if r["risk_level"] == "HIGH RISK"
    ]
    return sorted(flagged, key=lambda f: f.valgus_angle, reverse=True)
