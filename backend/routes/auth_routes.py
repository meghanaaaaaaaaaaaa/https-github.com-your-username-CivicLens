"""Authentication and profile management routes."""

import time
from collections import defaultdict, deque
from flask import Blueprint, current_app, g, jsonify, request
from db.database import get_db
from utils.security import auth_required, create_auth_token, hash_password, verify_password

auth_bp = Blueprint("auth", __name__, url_prefix="/api")

# In-memory failed-login tracker: {(ip, email): deque of failure timestamps}.
# Fine for a single-process app; use Redis or similar if you run several workers.
_FAILED_LOGINS = defaultdict(deque)


def _login_key(email: str):
    return (request.remote_addr or "unknown", email)


def _recent_failures(key) -> deque:
    window = current_app.config.get("LOGIN_WINDOW_SECONDS", 300)
    attempts = _FAILED_LOGINS[key]
    cutoff = time.time() - window
    while attempts and attempts[0] < cutoff:
        attempts.popleft()
    return attempts


def _serialize_user(row, dept_name=None):
    return {
        "id": row["id"],
        "userCode": row["user_code"],
        "role": row["role"],
        "name": row["name"],
        "email": row["email"],
        "phone": row["phone"],
        "gender": row["gender"],
        "area": row["area"],
        "city": row["city"],
        "state": row["state"],
        "address": row["address"],
        "department": dept_name or "",
        "designation": row["designation"],
        "office": row["office"],
        "experience": row["experience"],
        "emailNotifications": bool(row["email_notifications"]) if "email_notifications" in row.keys() else True,
        "status": row["status"],
    }


def _generate_user_code(db, role: str) -> str:
    prefix = "CL-CZ-" if role == "citizen" else "CL-OF-"
    count = db.execute("SELECT COUNT(*) FROM users WHERE role = ?", (role,)).fetchone()[0]
    return f"{prefix}{4000 + count + 1 if role == 'citizen' else 1024 + count}"


@auth_bp.post("/auth/register")
def register():
    """Register a new citizen or officer account."""
    data = request.get_json(silent=True) or {}
    role = (data.get("role") or "citizen").strip().lower()
    if role not in ("citizen", "officer"):
        return jsonify({"ok": False, "error": "Role must be 'citizen' or 'officer'."}), 400

    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    phone = (data.get("phone") or "").strip()
    password = data.get("password") or ""

    if not name or not email or "@" not in email or not phone:
        return jsonify({"ok": False, "error": "Name, valid email, and phone are required."}), 400

    try:
        pw_hash = hash_password(password)
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400

    db = get_db()
    existing = db.execute("SELECT id FROM users WHERE lower(email) = ?", (email,)).fetchone()
    if existing:
        return jsonify({"ok": False, "error": "An account with this email already exists."}), 409

    dept_name = (data.get("department") or "Roads & Infrastructure").strip()
    dept_row = db.execute("SELECT id, name FROM departments WHERE name = ?", (dept_name,)).fetchone()
    dept_id = dept_row["id"] if dept_row and role == "officer" else None

    user_code = _generate_user_code(db, role)
    cur = db.execute(
        """
        INSERT INTO users (
            user_code, role, name, email, phone, password_hash,
            area, city, state, address, department_id, designation, office, experience
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            user_code,
            role,
            name,
            email,
            phone,
            pw_hash,
            (data.get("area") or "Kukatpally").strip(),
            (data.get("city") or "Hyderabad").strip(),
            (data.get("state") or "Telangana").strip(),
            (data.get("address") or "").strip(),
            dept_id,
            (data.get("designation") or ("Civic Officer" if role == "officer" else "")).strip(),
            (data.get("office") or ("GHMC Office" if role == "officer" else "")).strip(),
            (data.get("experience") or ("1 Year" if role == "officer" else "")).strip(),
        ),
    )
    db.commit()

    user_row = db.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
    token = create_auth_token(user_row["id"], role, user_row["email"])
    return jsonify({
        "ok": True,
        "token": token,
        "user": _serialize_user(user_row, dept_row["name"] if dept_row else None),
    }), 201


@auth_bp.post("/auth/login")
def login():
    """Authenticate a citizen or officer with email + password."""
    data = request.get_json(silent=True) or {}
    role = (data.get("role") or "citizen").strip().lower()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if not email or not password:
        return jsonify({"ok": False, "error": "Email and password are required."}), 400

    key = _login_key(email)
    attempts = _recent_failures(key)
    if len(attempts) >= current_app.config.get("LOGIN_MAX_ATTEMPTS", 5):
        return jsonify({
            "ok": False,
            "error": "Too many failed login attempts. Please wait a few minutes and try again.",
        }), 429

    db = get_db()
    row = db.execute(
        """
        SELECT u.*, d.name AS dept_name
        FROM users u
        LEFT JOIN departments d ON u.department_id = d.id
        WHERE lower(u.email) = ? AND u.role = ?
        """,
        (email, role),
    ).fetchone()

    if not row or not verify_password(password, row["password_hash"]):
        attempts.append(time.time())
        return jsonify({"ok": False, "error": "Invalid credentials for selected portal."}), 401

    _FAILED_LOGINS.pop(key, None)

    token = create_auth_token(row["id"], row["role"], row["email"])
    return jsonify({
        "ok": True,
        "token": token,
        "user": _serialize_user(row, row["dept_name"]),
    })


@auth_bp.get("/auth/me")
@auth_required()
def current_user():
    """Return the currently authenticated user profile from bearer token."""
    db = get_db()
    row = db.execute(
        """
        SELECT u.*, d.name AS dept_name
        FROM users u
        LEFT JOIN departments d ON u.department_id = d.id
        WHERE u.id = ?
        """,
        (g.current_user["user_id"],),
    ).fetchone()
    if not row:
        return jsonify({"ok": False, "error": "User not found."}), 404
    return jsonify({"ok": True, "user": _serialize_user(row, row["dept_name"])})


@auth_bp.get("/profile/<role>")
@auth_required()
def get_profile(role: str):
    """Fetch authenticated profile details for citizen or officer."""
    role = role.lower()
    if role not in ("citizen", "officer"):
        return jsonify({"ok": False, "error": "Invalid role."}), 400
    if g.current_user["role"] != role:
        return jsonify({"ok": False, "error": "Forbidden for current user role."}), 403

    db = get_db()
    row = db.execute(
        """
        SELECT u.*, d.name AS dept_name
        FROM users u
        LEFT JOIN departments d ON u.department_id = d.id
        WHERE u.id = ? AND u.role = ?
        """,
        (g.current_user["user_id"], role),
    ).fetchone()

    if not row:
        return jsonify({"ok": False, "error": "Profile not found."}), 404

    return jsonify({"ok": True, "profile": _serialize_user(row, row["dept_name"])})


@auth_bp.put("/profile/<role>")
@auth_required()
def update_profile(role: str):
    """Update authenticated citizen or officer profile fields."""
    role = role.lower()
    if role not in ("citizen", "officer"):
        return jsonify({"ok": False, "error": "Invalid role."}), 400
    if g.current_user["role"] != role:
        return jsonify({"ok": False, "error": "Forbidden for current user role."}), 403

    data = request.get_json(silent=True) or {}
    db = get_db()
    user = db.execute(
        "SELECT * FROM users WHERE id = ? AND role = ?",
        (g.current_user["user_id"], role),
    ).fetchone()

    if not user:
        return jsonify({"ok": False, "error": "User not found."}), 404

    new_email = (data.get("email") or user["email"]).strip().lower()
    if not new_email or "@" not in new_email:
        return jsonify({"ok": False, "error": "Valid email is required."}), 400

    dup = db.execute(
        "SELECT id FROM users WHERE lower(email) = ? AND id != ?",
        (new_email, user["id"]),
    ).fetchone()
    if dup:
        return jsonify({"ok": False, "error": "Email already in use by another account."}), 409

    dept_id = user["department_id"]
    if data.get("department") and role == "officer":
        dept_row = db.execute("SELECT id FROM departments WHERE name = ?", (data["department"],)).fetchone()
        if dept_row:
            dept_id = dept_row["id"]

    email_notifications = user["email_notifications"]
    if role == "citizen":
        if "emailNotifications" in data:
            email_notifications = 1 if data["emailNotifications"] else 0
        elif "email_notifications" in data:
            email_notifications = 1 if data["email_notifications"] else 0

    db.execute(
        """
        UPDATE users
        SET name = ?, email = ?, phone = ?, gender = ?, area = ?, city = ?, state = ?,
            address = ?, department_id = ?, designation = ?, office = ?,
            email_notifications = ?, updated_at = datetime('now')
        WHERE id = ?
        """,
        (
            (data.get("name") or user["name"]).strip(),
            new_email,
            (data.get("phone") or user["phone"]).strip(),
            (data.get("gender") or user["gender"]).strip(),
            (data.get("area") or user["area"]).strip(),
            (data.get("city") or user["city"]).strip(),
            (data.get("state") or user["state"]).strip(),
            (data.get("address") if data.get("address") is not None else user["address"]).strip(),
            dept_id,
            (data.get("designation") if data.get("designation") is not None else user["designation"]).strip(),
            (data.get("office") if data.get("office") is not None else user["office"]).strip(),
            email_notifications,
            user["id"],
        ),
    )
    db.commit()

    updated = db.execute(
        """
        SELECT u.*, d.name AS dept_name
        FROM users u
        LEFT JOIN departments d ON u.department_id = d.id
        WHERE u.id = ?
        """,
        (user["id"],),
    ).fetchone()
    return jsonify({"ok": True, "profile": _serialize_user(updated, updated["dept_name"])})


@auth_bp.post("/profile/<role>/password")
@auth_required()
def change_password(role: str):
    """Verify current password and update with a new PBKDF2-SHA256 hash."""
    role = role.lower()
    if role not in ("citizen", "officer"):
        return jsonify({"ok": False, "error": "Invalid role."}), 400
    if g.current_user["role"] != role:
        return jsonify({"ok": False, "error": "Forbidden for current user role."}), 403

    data = request.get_json(silent=True) or {}
    current_password = data.get("currentPassword") or ""
    new_password = data.get("newPassword") or ""

    db = get_db()
    user = db.execute(
        "SELECT * FROM users WHERE id = ? AND role = ?",
        (g.current_user["user_id"], role),
    ).fetchone()

    if not user:
        return jsonify({"ok": False, "error": "User not found."}), 404

    if not verify_password(current_password, user["password_hash"]):
        return jsonify({"ok": False, "error": "Current password is incorrect."}), 400

    try:
        new_hash = hash_password(new_password)
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400

    db.execute(
        "UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?",
        (new_hash, user["id"]),
    )
    db.commit()
    return jsonify({"ok": True, "message": "Password updated successfully."})
