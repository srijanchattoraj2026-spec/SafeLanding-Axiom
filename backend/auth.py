import sqlite3
import hashlib
import hmac
import os
import secrets
from datetime import datetime, timezone
from typing import Optional

from dotenv import load_dotenv
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel

load_dotenv()

router = APIRouter(prefix="/auth", tags=["accounts"])

DB_PATH = os.path.join(os.path.dirname(__file__), "safelanding_users.db")

# scrypt parameters (n=2^14, r=8, p=1 is the commonly recommended interactive setting)
SCRYPT_N = 2 ** 14
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 64
SALT_BYTES = 16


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


def _scrypt(pw: str, salt: bytes) -> bytes:
    return hashlib.scrypt(
        pw.encode("utf-8"), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=SCRYPT_DKLEN
    )


def hash_password(pw: str) -> str:
    """Return 'scrypt$<salt hex>$<hash hex>' using a random per-user salt."""
    salt = secrets.token_bytes(SALT_BYTES)
    return f"scrypt${salt.hex()}${_scrypt(pw, salt).hex()}"


def verify_password(pw: str, stored: str) -> bool:
    try:
        scheme, salt_hex, hash_hex = stored.split("$")
        if scheme != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
    except (ValueError, AttributeError):
        return False
    return hmac.compare_digest(_scrypt(pw, salt), expected)


class RegisterRequest(BaseModel):
    full_name: str
    email: str
    password: str
    sport: str = "General Fitness"


class LoginRequest(BaseModel):
    email: str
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
                datetime.now(timezone.utc).isoformat(),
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

    if not row or not verify_password(req.password, row["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    return {
        "status": "authenticated",
        "user_id": row["user_id"],
        "full_name": row["full_name"],
        "email": row["email"],
        "sport": row["sport"],
    }


def _secret_matches(supplied: Optional[str], expected: str) -> bool:
    if not supplied:
        return False
    return hmac.compare_digest(supplied.strip().encode("utf-8"), expected.encode("utf-8"))


def _require_admin(x_admin_key: Optional[str], x_admin_password: Optional[str]) -> None:
    """Allow access if X-Admin-Key matches ADMIN_KEY or X-Admin-Password matches
    ADMIN_PASSWORD (both read from .env; there are no defaults).

    503 if the secret for the credential being used is not configured,
    401 if a configured secret does not match or no credential is sent.
    """
    admin_key = os.getenv("ADMIN_KEY", "").strip()
    admin_password = os.getenv("ADMIN_PASSWORD", "").strip()

    if admin_key and _secret_matches(x_admin_key, admin_key):
        return
    if admin_password and _secret_matches(x_admin_password, admin_password):
        return

    supplied = [(x_admin_key, admin_key), (x_admin_password, admin_password)]
    supplied = [(value, secret) for value, secret in supplied if value]
    if supplied:
        not_configured = all(not secret for _, secret in supplied)
    else:
        not_configured = not admin_key and not admin_password
    if not_configured:
        raise HTTPException(status_code=503, detail="Admin access is not configured.")
    raise HTTPException(status_code=401, detail="Invalid or missing admin credentials.")


class AdminVerifyRequest(BaseModel):
    password: str


@router.post("/admin/verify")
def verify_admin(req: AdminVerifyRequest):
    admin_password = os.getenv("ADMIN_PASSWORD", "").strip()
    if not admin_password:
        raise HTTPException(status_code=503, detail="Admin access is not configured.")
    if not _secret_matches(req.password, admin_password):
        raise HTTPException(status_code=403, detail="Invalid admin password.")
    return {"status": "authorized"}


@router.get("/accounts")
def list_all_accounts(
    x_admin_key: Optional[str] = Header(default=None),
    x_admin_password: Optional[str] = Header(default=None),
):
    _require_admin(x_admin_key, x_admin_password)

    conn = get_db()
    rows = conn.execute(
        "SELECT id, user_id, full_name, email, sport, created_at FROM users ORDER BY id DESC"
    ).fetchall()
    conn.close()
    return {"total_accounts": len(rows), "accounts": [dict(r) for r in rows]}
