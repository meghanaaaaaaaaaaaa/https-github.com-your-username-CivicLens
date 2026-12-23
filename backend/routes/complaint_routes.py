"""Complaint submission, image upload, tracking, and officer management routes."""

from datetime import datetime
import hashlib
import math
import os
import random
import re
import sqlite3
import uuid
from flask import Blueprint, current_app, g, jsonify, request, send_from_directory
from werkzeug.utils import secure_filename

from db.database import CATEGORY_DEPARTMENT_MAP, HYDERABAD_AREAS, get_db
from utils.duplicates import AUTO_FLAG_THRESHOLD, find_possible_duplicates
from utils.emailer import send_email
from utils.security import auth_required, validate_image_file

complaints_bp = Blueprint("complaints", __name__, url_prefix="/api")


def _generate_complaint_code(db) -> str:
    year = datetime.now().year
    rows = db.execute("SELECT complaint_code FROM complaints").fetchall()
    max_num = 1000
    for row in rows:
        parts = str(row["complaint_code"]).split("-")
        if parts and parts[-1].isdigit():
            max_num = max(max_num, int(parts[-1]))
    return f"CL-{year}-{max_num + 1}"


def _resolve_coordinates(area: str, lat=None, lng=None, landmark: str = "", requested_source: str = ""):
    if lat is not None and lng is not None and str(lat).strip() != "" and str(lng).strip() != "":
        try:
            f_lat = float(lat)
            f_lng = float(lng)
            if math.isfinite(f_lat) and math.isfinite(f_lng) and -90.0 <= f_lat <= 90.0 and -180.0 <= f_lng <= 180.0:
                src = requested_source if requested_source in ("gps", "map") else "gps"
                return round(f_lat, 6), round(f_lng, 6), src
        except (TypeError, ValueError):
            pass
    base = HYDERABAD_AREAS.get(area, (17.3850, 78.4867))
    # Deterministic jitter: the same area + landmark always maps to the same
    # point, so two reports about one landmark land on the same map position
    # (this is what makes distance-based duplicate detection meaningful).
    key = f"{area.lower()}|{re.sub(r'[^a-z0-9]+', ' ', (landmark or '').lower()).strip()}"
    rng = random.Random(hashlib.sha256(key.encode("utf-8")).hexdigest())
    jitter_lat = round(base[0] + rng.uniform(-0.004, 0.004), 5)
    jitter_lng = round(base[1] + rng.uniform(-0.004, 0.004), 5)
    return jitter_lat, jitter_lng, "approx"


def _infer_priority(category: str, description: str) -> str:
    text = (description or "").lower()
    if any(k in text for k in ("urgent", "danger", "live wire", "overflow", "accident")):
        return "High"
    if category in ("Electricity", "Water Supply", "Traffic"):
        return "High"
    if category in ("Road Damage", "Garbage", "Sewage"):
        return "Medium"
    return "Low"


def _serialize_complaint(db, row):
    images = db.execute(
        "SELECT id, filename, original_name, mime_type, file_size, uploaded_at FROM complaint_images WHERE complaint_id = ?",
        (row["id"],),
    ).fetchall()
    history = db.execute(
        "SELECT status, note, created_at FROM complaint_history WHERE complaint_id = ? ORDER BY id ASC",
        (row["id"],),
    ).fetchall()
    return {
        "id": row["complaint_code"],
        "dbId": row["id"],
        "title": row["title"],
        "category": row["category"],
        "description": row["description"],
        "area": row["area"],
        "landmark": row["landmark"],
        "latitude": row["latitude"],
        "longitude": row["longitude"],
        "coordSource": row["coord_source"] if "coord_source" in row.keys() else "approx",
        "date": row["complaint_date"],
        "priority": row["priority"],
        "status": row["status"],
        "department": row["department_name"],
        "citizenName": row["citizen_name"],
        "citizenEmail": row["citizen_email"],
        "officerRemarks": row["officer_remarks"],
        "isDuplicate": bool(row["is_duplicate"]),
        "duplicateOf": row["duplicate_of"] or "",
        "images": [
            {
                "id": img["id"],
                "filename": img["filename"],
                "url": f"/api/uploads/{img['filename']}",
                "originalName": img["original_name"],
                "mimeType": img["mime_type"],
                "fileSize": img["file_size"],
            }
            for img in images
        ],
        "statusHistory": [
            {"status": h["status"], "note": h["note"], "timestamp": h["created_at"]}
            for h in history
        ],
    }


def _save_uploaded_image(db, complaint_id: int, file_storage) -> dict:
    validate_image_file(
        file_storage,
        current_app.config["ALLOWED_IMAGE_EXTENSIONS"],
        current_app.config["MAX_CONTENT_LENGTH"],
    )

    original_name = secure_filename(file_storage.filename)
    ext = original_name.rsplit(".", 1)[1].lower()
    unique_name = f"complaint_{complaint_id}_{uuid.uuid4().hex[:10]}.{ext}"
    upload_dir = current_app.config["UPLOAD_FOLDER"]
    os.makedirs(upload_dir, exist_ok=True)
    save_path = os.path.join(upload_dir, unique_name)
    file_storage.save(save_path)
    file_size = os.path.getsize(save_path)

    cur = db.execute(
        """
        INSERT INTO complaint_images (complaint_id, filename, original_name, mime_type, file_size, file_path)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            complaint_id,
            unique_name,
            original_name,
            file_storage.mimetype or "image/jpeg",
            file_size,
            save_path,
        ),
    )
    return {
        "id": cur.lastrowid,
        "filename": unique_name,
        "url": f"/api/uploads/{unique_name}",
        "originalName": original_name,
    }


@complaints_bp.get("/complaints")
@auth_required(["citizen", "officer"])
def list_complaints():
    """List complaints; citizens only see their own complaints while officers see all."""
    db = get_db()
    clauses = []
    params = []

    if g.current_user["role"] == "citizen":
        clauses.append("(citizen_id = ? OR lower(citizen_email) = ?)")
        params.extend([g.current_user["user_id"], g.current_user["email"].lower()])

    keyword = (request.args.get("search") or "").strip().lower()
    if keyword:
        like = f"%{keyword}%"
        clauses.append(
            "(lower(complaint_code) LIKE ? OR lower(title) LIKE ? OR lower(description) LIKE ? OR lower(area) LIKE ? OR lower(citizen_name) LIKE ? OR lower(landmark) LIKE ?)"
        )
        params.extend([like, like, like, like, like, like])

    category = (request.args.get("category") or "").strip()
    if category and category.lower() not in ("all", "all categories"):
        clauses.append("category = ?")
        params.append(category)

    area = (request.args.get("area") or request.args.get("location") or "").strip()
    if area and area.lower() not in ("all", "all locations", "entire city"):
        clauses.append("area = ?")
        params.append(area)

    priority = (request.args.get("priority") or "").strip()
    if priority and priority.lower() not in ("all", "all priority"):
        clauses.append("priority = ?")
        params.append(priority)

    status = (request.args.get("status") or "").strip()
    if status and status.lower() not in ("all", "all statuses"):
        clauses.append("status = ?")
        params.append(status)

    date_val = (request.args.get("date") or "").strip()
    if date_val:
        clauses.append("complaint_date = ?")
        params.append(date_val)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = db.execute(
        f"SELECT * FROM complaints {where_sql} ORDER BY id DESC",
        params,
    ).fetchall()

    return jsonify({
        "ok": True,
        "complaints": [_serialize_complaint(db, r) for r in rows],
    })


@complaints_bp.get("/complaints/<complaint_code>")
@auth_required(["citizen", "officer"])
def get_complaint(complaint_code: str):
    """Retrieve a single complaint; citizens can only access their own complaints."""
    db = get_db()
    row = db.execute(
        "SELECT * FROM complaints WHERE complaint_code = ?",
        (complaint_code,),
    ).fetchone()
    if not row:
        return jsonify({"ok": False, "error": "Complaint not found."}), 404

    if g.current_user["role"] == "citizen":
        owns = row["citizen_id"] == g.current_user["user_id"] or row["citizen_email"].lower() == g.current_user["email"].lower()
        if not owns:
            return jsonify({"ok": False, "error": "Forbidden: cannot access another citizen's complaint."}), 403

    return jsonify({"ok": True, "complaint": _serialize_complaint(db, row)})


@complaints_bp.post("/complaints/check-duplicates")
@auth_required(["citizen", "officer"])
def check_duplicates():
    """Return open complaints similar to the one being drafted (no personal data)."""
    payload = request.get_json(silent=True) or {}
    category = (payload.get("category") or "").strip()
    area = (payload.get("area") or "").strip()
    landmark = (payload.get("landmark") or "").strip()
    title = (payload.get("title") or "").strip()
    description = (payload.get("description") or "").strip()
    if not (category and area):
        return jsonify({"ok": False, "error": "Category and area are required."}), 400
    lat, lng, _ = _resolve_coordinates(area, payload.get("latitude"), payload.get("longitude"), landmark)
    found = find_possible_duplicates(get_db(), category, area, landmark, title, description, lat, lng)
    return jsonify({"ok": True, "duplicates": found})


@complaints_bp.post("/complaints")
@auth_required(["citizen", "officer"])
def submit_complaint():
    """Create a new complaint (supports JSON or multipart/form-data with image upload)."""
    if request.content_type and "multipart/form-data" in request.content_type:
        payload = request.form
        uploaded_file = request.files.get("image")
    else:
        payload = request.get_json(silent=True) or {}
        uploaded_file = None

    category = (payload.get("category") or "").strip()
    title = (payload.get("title") or "").strip()
    description = (payload.get("description") or "").strip()
    area = (payload.get("area") or payload.get("location") or "").strip()
    landmark = (payload.get("landmark") or "").strip()
    complaint_date = (payload.get("date") or datetime.now().date().isoformat()).strip()

    if not all([category, title, description, area, landmark]):
        return jsonify({
            "ok": False,
            "error": "Category, title, description, area, and landmark are required.",
        }), 400

    db = get_db()
    auth_user = db.execute(
        "SELECT id, name, email, email_notifications FROM users WHERE id = ?",
        (g.current_user["user_id"],),
    ).fetchone()
    if not auth_user:
        return jsonify({"ok": False, "error": "Authenticated user not found."}), 401

    citizen_id = auth_user["id"]
    citizen_name = auth_user["name"]
    citizen_email = auth_user["email"].lower()

    dept_name = CATEGORY_DEPARTMENT_MAP.get(category, "Roads & Infrastructure")
    dept = db.execute("SELECT id, name FROM departments WHERE name = ?", (dept_name,)).fetchone()
    dept_id = dept["id"] if dept else None

    requested_source = (payload.get("coordSource") or payload.get("coord_source") or "").strip().lower()
    lat, lng, coord_source = _resolve_coordinates(
        area, payload.get("latitude"), payload.get("longitude"), landmark, requested_source
    )
    priority = (payload.get("priority") or _infer_priority(category, description)).strip()
    if priority not in ("High", "Medium", "Low"):
        priority = "Medium"

    duplicates = find_possible_duplicates(
        db, category, area, landmark, title, description, lat, lng
    )
    dup_of = duplicates[0]["id"] if duplicates and duplicates[0]["score"] >= AUTO_FLAG_THRESHOLD else ""

    cur = None
    for _attempt in range(5):
        complaint_code = _generate_complaint_code(db)
        try:
            cur = db.execute(
                """
                INSERT INTO complaints (
                    complaint_code, citizen_id, citizen_name, citizen_email,
                    department_id, department_name, category, title, description,
                    area, landmark, latitude, longitude, coord_source, priority, status,
                    officer_remarks, is_duplicate, duplicate_of, complaint_date
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?, ?)
                """,
                (
                    complaint_code, citizen_id, citizen_name, citizen_email,
                    dept_id, dept_name, category, title, description,
                    area, landmark, lat, lng, coord_source, priority,
                    "Complaint received. Pending officer review.",
                    1 if dup_of else 0, dup_of, complaint_date,
                ),
            )
            break
        except sqlite3.IntegrityError:
            # Another request took this complaint code first: pick the next one.
            continue
    if cur is None:
        return jsonify({"ok": False, "error": "Could not allocate a complaint ID. Please retry."}), 503
    comp_id = cur.lastrowid

    db.execute(
        """
        INSERT INTO complaint_history (complaint_id, status, note, updated_by)
        VALUES (?, 'Pending', 'Complaint submitted by citizen', ?)
        """,
        (comp_id, citizen_id),
    )

    if dup_of:
        db.execute(
            """
            INSERT INTO complaint_history (complaint_id, status, note, updated_by)
            VALUES (?, 'Pending', ?, NULL)
            """,
            (comp_id, f"Auto-flagged as possible duplicate of {dup_of}"),
        )

    if uploaded_file and uploaded_file.filename:
        try:
            _save_uploaded_image(db, comp_id, uploaded_file)
        except ValueError as exc:
            db.rollback()
            return jsonify({"ok": False, "error": str(exc)}), 400

    db.execute(
        """
        INSERT INTO notifications (user_id, role, complaint_id, complaint_code, title, message)
        VALUES (?, 'officer', ?, ?, ?, ?)
        """,
        (
            None, comp_id, complaint_code,
            "New Citizen Complaint",
            f"{complaint_code}: {title} in {area} ({category}).",
        ),
    )
    db.execute(
        """
        INSERT INTO notifications (user_id, role, complaint_id, complaint_code, title, message)
        VALUES (?, 'citizen', ?, ?, ?, ?)
        """,
        (
            citizen_id, comp_id, complaint_code,
            "Complaint Submitted",
            f"Your complaint {complaint_code} ({category}) has been registered successfully.",
        ),
    )
    db.commit()

    if auth_user["email_notifications"] == 1:
        send_email(
            citizen_email,
            f"CivicLens: complaint {complaint_code} received",
            (
                f"Hello {citizen_name},\n\n"
                f"Your complaint {complaint_code} has been received.\n"
                f"Title: {title}\n"
                f"Area: {area}\n"
                f"Status: Pending\n"
            ),
        )

    row = db.execute("SELECT * FROM complaints WHERE id = ?", (comp_id,)).fetchone()
    return jsonify({"ok": True, "complaint": _serialize_complaint(db, row)}), 201


@complaints_bp.post("/complaints/<complaint_code>/image")
@auth_required(["citizen", "officer"])
def upload_complaint_image(complaint_code: str):
    """Upload an image attachment for an existing complaint owned by the user (or any for officer)."""
    db = get_db()
    row = db.execute("SELECT * FROM complaints WHERE complaint_code = ?", (complaint_code,)).fetchone()
    if not row:
        return jsonify({"ok": False, "error": "Complaint not found."}), 404

    if g.current_user["role"] == "citizen" and row["citizen_id"] != g.current_user["user_id"]:
        return jsonify({"ok": False, "error": "Forbidden."}), 403

    file_storage = request.files.get("image")
    try:
        saved = _save_uploaded_image(db, row["id"], file_storage)
        db.commit()
    except ValueError as exc:
        db.rollback()
        return jsonify({"ok": False, "error": str(exc)}), 400

    return jsonify({"ok": True, "image": saved}), 201


@complaints_bp.get("/uploads/<path:filename>")
@auth_required(["citizen", "officer"])
def serve_upload(filename: str):
    """Serve an uploaded complaint image safely for authenticated users."""
    safe_name = secure_filename(os.path.basename(filename))
    if not safe_name or safe_name != filename:
        return jsonify({"ok": False, "error": "Invalid filename."}), 400
    db = get_db()
    img_row = db.execute(
        """
        SELECT ci.filename, c.citizen_id, c.citizen_email
        FROM complaint_images ci
        JOIN complaints c ON ci.complaint_id = c.id
        WHERE ci.filename = ?
        """,
        (safe_name,),
    ).fetchone()
    if not img_row:
        return jsonify({"ok": False, "error": "Image not found."}), 404

    if g.current_user["role"] == "citizen":
        owns = img_row["citizen_id"] == g.current_user["user_id"] or img_row["citizen_email"].lower() == g.current_user["email"].lower()
        if not owns:
            return jsonify({"ok": False, "error": "Forbidden."}), 403

    return send_from_directory(current_app.config["UPLOAD_FOLDER"], safe_name)


@complaints_bp.patch("/complaints/<complaint_code>")
@auth_required(["officer"])
def update_complaint(complaint_code: str):
    """Officer-only action: assign department, change priority, update status, remarks, or duplicate flag."""
    data = request.get_json(silent=True) or {}
    db = get_db()
    row = db.execute("SELECT * FROM complaints WHERE complaint_code = ?", (complaint_code,)).fetchone()
    if not row:
        return jsonify({"ok": False, "error": "Complaint not found."}), 404

    next_status = data.get("status", row["status"])
    next_priority = data.get("priority", row["priority"])
    next_dept_name = data.get("department", row["department_name"])
    next_remarks = data.get("officerRemarks", row["officer_remarks"])
    next_dup = int(bool(data["isDuplicate"])) if "isDuplicate" in data else row["is_duplicate"]

    if next_status not in ("Pending", "In Progress", "Resolved", "Rejected"):
        return jsonify({"ok": False, "error": "Invalid complaint status."}), 400
    if next_priority not in ("High", "Medium", "Low"):
        return jsonify({"ok": False, "error": "Invalid priority value."}), 400

    dept_row = db.execute("SELECT id, name FROM departments WHERE name = ?", (next_dept_name,)).fetchone()
    next_dept_id = dept_row["id"] if dept_row else row["department_id"]

    changes = []
    if next_status != row["status"]:
        changes.append(f"Status changed to {next_status}")
    if next_dept_name != row["department_name"]:
        changes.append(f"Assigned to {next_dept_name}")
    if next_priority != row["priority"]:
        changes.append(f"Priority set to {next_priority}")
    if next_dup != row["is_duplicate"] and next_dup == 1:
        changes.append("Marked as duplicate")
    if next_remarks != row["officer_remarks"] and str(next_remarks).strip():
        changes.append(f"Remarks: {str(next_remarks).strip()}")

    db.execute(
        """
        UPDATE complaints
        SET status = ?, priority = ?, department_id = ?, department_name = ?,
            officer_remarks = ?, is_duplicate = ?,
            duplicate_of = CASE WHEN ? = 0 THEN '' ELSE duplicate_of END,
            updated_at = datetime('now')
        WHERE id = ?
        """,
        (next_status, next_priority, next_dept_id, next_dept_name, next_remarks, next_dup, next_dup, row["id"]),
    )

    if changes:
        note = " • ".join(changes)
        db.execute(
            """
            INSERT INTO complaint_history (complaint_id, status, note, updated_by)
            VALUES (?, ?, ?, ?)
            """,
            (row["id"], next_status, note, g.current_user["user_id"]),
        )
        clean_changes = ". ".join(c.rstrip(".") for c in changes)
        db.execute(
            """
            INSERT INTO notifications (user_id, role, complaint_id, complaint_code, title, message)
            VALUES (?, 'citizen', ?, ?, ?, ?)
            """,
            (
                row["citizen_id"],
                row["id"],
                complaint_code,
                f"Update on {complaint_code}",
                f"{row['title']} — {clean_changes}.",
            ),
        )

    db.commit()

    if changes and row["citizen_email"]:
        citizen_pref = (
            db.execute(
                "SELECT email_notifications FROM users WHERE id = ?",
                (row["citizen_id"],),
            ).fetchone()
            if row["citizen_id"] is not None
            else None
        )
        if citizen_pref is not None and citizen_pref["email_notifications"] == 1:
            remarks_text = str(next_remarks).strip() or "None"
            changes_lines = "\n".join(f"- {c}" for c in changes)
            send_email(
                row["citizen_email"],
                f"CivicLens: update on {complaint_code}",
                (
                    f"Hello {row['citizen_name']},\n\n"
                    f"There is an update on your complaint {complaint_code} ({row['title']}):\n\n"
                    f"Changes:\n{changes_lines}\n\n"
                    f"Officer remarks: {remarks_text}\n"
                ),
            )

    updated = db.execute("SELECT * FROM complaints WHERE id = ?", (row["id"],)).fetchone()
    return jsonify({"ok": True, "complaint": _serialize_complaint(db, updated)})


@complaints_bp.delete("/complaints/<complaint_code>")
@auth_required(["officer"])
def delete_complaint(complaint_code: str):
    """Officer-only action: delete a complaint by its complaint code."""
    db = get_db()
    row = db.execute("SELECT id FROM complaints WHERE complaint_code = ?", (complaint_code,)).fetchone()
    if not row:
        return jsonify({"ok": False, "error": "Complaint not found."}), 404
    files = db.execute(
        "SELECT filename FROM complaint_images WHERE complaint_id = ?", (row["id"],)
    ).fetchall()
    db.execute("DELETE FROM complaints WHERE id = ?", (row["id"],))
    db.commit()
    upload_dir = current_app.config["UPLOAD_FOLDER"]
    for f in files:
        try:
            os.remove(os.path.join(upload_dir, f["filename"]))
        except OSError:
            pass  # file already gone; the DB row is what matters
    return jsonify({"ok": True, "deleted": complaint_code})
