import sqlite3
import hashlib
import os
from datetime import datetime
from fastapi import APIRouter, HTTPException, Header
from pydantic import BaseModel

router = APIRouter(prefix="/auth", tags=["accounts"])

DB_PATH = os.path.join(os.path.dirname(__file__), "safelanding_users.db")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "AXIOM")


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT UNIQUE NOT NULL,
            full_name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            sport TEXT DEFAULT 'General Fitness',
            password_hash TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    conn.commit()
    return conn


def hash_password(pw: str) -> str:
    return hashlib.sha256(pw.encode("utf-8")).hexdigest()


class RegisterRequest(BaseModel):
    full_name: str
    email: str
    password: str
    sport: str = "General Fitness"


class LoginRequest(BaseModel):
    email: str
    password: str


class AdminVerifyRequest(BaseModel):
    password: str


@router.post("/register")
def register_user(req: RegisterRequest):
    email = req.email.strip().lower()
    if not email or not req.password or not req.full_name.strip():
        raise HTTPException(status_code=400, detail="Name, email, and password are required.")

    user_id = email.split("@")[0].replace(".", "_") + "_" + hashlib.md5(email.encode()).hexdigest()[:4]
    conn = get_db()
    try:
        conn.execute(
            "INSERT INTO users (user_id, full_name, email, sport, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (
                user_id,
                req.full_name.strip(),
                email,
                req.sport.strip() or "General Fitness",
                hash_password(req.password),
                datetime.utcnow().isoformat(),
            ),
        )
        conn.commit()
    except sqlite3.IntegrityError:
        conn.close()
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    conn.close()
    return {
        "status": "registered",
        "user_id": user_id,
        "full_name": req.full_name.strip(),
        "email": email,
        "sport": req.sport.strip() or "General Fitness",
    }


@router.post("/login")
def login_user(req: LoginRequest):
    email = req.email.strip().lower()
    conn = get_db()
    row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    conn.close()

    if not row or row["password_hash"] != hash_password(req.password):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    return {
        "status": "authenticated",
        "user_id": row["user_id"],
        "full_name": row["full_name"],
        "email": row["email"],
        "sport": row["sport"],
    }


@router.post("/admin/verify")
def verify_admin(req: AdminVerifyRequest):
    if req.password.strip() != ADMIN_PASSWORD:
        raise HTTPException(status_code=403, detail="Invalid admin password.")
    return {"status": "authorized"}


@router.get("/accounts")
def list_all_accounts(x_admin_password: str = Header(default="")):
    if x_admin_password.strip() != ADMIN_PASSWORD:
        raise HTTPException(status_code=403, detail="Admin password required to view accounts.")

    conn = get_db()
    rows = conn.execute(
        "SELECT id, user_id, full_name, email, sport, created_at FROM users ORDER BY id DESC"
    ).fetchall()
    conn.close()
    return {"total_accounts": len(rows), "accounts": [dict(r) for r in rows]}
