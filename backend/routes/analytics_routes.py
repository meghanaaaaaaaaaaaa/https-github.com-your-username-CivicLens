"""Officer dashboard, heatmap, analytics, departments, and notifications routes."""

import os
from datetime import datetime
from flask import Blueprint, current_app, g, jsonify, request, send_from_directory
from werkzeug.utils import secure_filename
from db.database import get_db
from utils.security import auth_required

analytics_bp = Blueprint("analytics", __name__, url_prefix="/api")


@analytics_bp.get("/departments")
@auth_required(["officer"])
def list_departments():
    """Officer-only: return all civic departments with live complaint counts."""
    db = get_db()
    depts = db.execute("SELECT * FROM departments ORDER BY id ASC").fetchall()
    result = []
    for d in depts:
        counts = db.execute(
            """
            SELECT
                COUNT(*) AS assigned,
                SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) AS completed,
                SUM(CASE WHEN status IN ('Pending', 'In Progress') THEN 1 ELSE 0 END) AS pending
            FROM complaints
            WHERE department_name = ?
            """,
            (d["name"],),
        ).fetchone()
        result.append({
            "id": d["id"],
            "name": d["name"],
            "code": d["code"],
            "icon": d["icon"],
            "description": d["description"],
            "headOfficer": d["head_officer"],
            "assigned": counts["assigned"] or 0,
            "completed": counts["completed"] or 0,
            "pending": counts["pending"] or 0,
        })
    return jsonify({"ok": True, "departments": result})


@analytics_bp.get("/dashboard")
@auth_required(["officer"])
def officer_dashboard():
    """Officer-only: return aggregated KPIs, today's summary, department status, and recent history."""
    db = get_db()
    today = datetime.now().date().isoformat()
    rows = db.execute("SELECT * FROM complaints ORDER BY id DESC").fetchall()

    total = len(rows)
    pending = sum(1 for r in rows if r["status"] == "Pending")
    in_progress = sum(1 for r in rows if r["status"] == "In Progress")
    resolved = sum(1 for r in rows if r["status"] == "Resolved")
    high_priority = sum(1 for r in rows if r["priority"] == "High")
    active_depts = len({r["department_name"] for r in rows if r["status"] not in ("Resolved", "Rejected")})

    today_rows = [r for r in rows if r["complaint_date"] == today]
    response_rate = f"{round(((in_progress + resolved) / total) * 100)}%" if total else "0%"

    activities = db.execute(
        """
        SELECT h.status, h.note, h.created_at, c.complaint_code, c.area
        FROM complaint_history h
        JOIN complaints c ON h.complaint_id = c.id
        ORDER BY h.id DESC
        LIMIT 8
        """
    ).fetchall()

    return jsonify({
        "ok": True,
        "totalComplaints": total,
        "pendingComplaints": pending,
        "inProgressComplaints": in_progress,
        "resolvedComplaints": resolved,
        "highPriorityComplaints": high_priority,
        "activeDepartments": active_depts,
        "todaySummary": {
            "newComplaints": len(today_rows),
            "assigned": sum(1 for r in today_rows if r["status"] == "In Progress"),
            "resolved": sum(1 for r in today_rows if r["status"] == "Resolved"),
            "escalated": sum(1 for r in today_rows if r["priority"] == "High"),
            "departments": active_depts,
            "responseRate": response_rate,
        },
        "activities": [
            {
                "title": f"{a['complaint_code']} ({a['status']})",
                "description": f"{a['note']} — {a['area']}",
                "time": a["created_at"],
            }
            for a in activities
        ],
    })


@analytics_bp.get("/heatmap")
@auth_required(["officer"])
def heatmap_data():
    """Officer-only: return complaint coordinates, priority weights, and area hotspot aggregations."""
    db = get_db()
    clauses = []
    params = []

    category = (request.args.get("category") or "").strip()
    if category and category.lower() not in ("all", "all categories"):
        clauses.append("category = ?")
        params.append(category)

    priority = (request.args.get("priority") or "").strip()
    if priority and priority.lower() not in ("all", "all priority"):
        clauses.append("priority = ?")
        params.append(priority)

    area = (request.args.get("area") or "").strip()
    if area and area.lower() not in ("all", "entire city"):
        clauses.append("area = ?")
        params.append(area)

    date_val = (request.args.get("date") or "").strip()
    if date_val:
        clauses.append("complaint_date = ?")
        params.append(date_val)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = db.execute(f"SELECT * FROM complaints {where_sql} ORDER BY id DESC", params).fetchall()

    img_rows = db.execute(
        "SELECT complaint_id, filename, original_name FROM complaint_images ORDER BY id ASC"
    ).fetchall()
    images_by_comp = {}
    for img in img_rows:
        images_by_comp.setdefault(img["complaint_id"], []).append({
            "filename": img["filename"],
            "originalName": img["original_name"],
            "url": f"/api/uploads/{img['filename']}",
        })

    hotspots = {}
    points = []
    for r in rows:
        points.append({
            "id": r["complaint_code"],
            "title": r["title"],
            "category": r["category"],
            "area": r["area"],
            "landmark": r["landmark"],
            "latitude": r["latitude"],
            "longitude": r["longitude"],
            "coordSource": r["coord_source"] if "coord_source" in r.keys() else "approx",
            "priority": r["priority"],
            "status": r["status"],
            "description": r["description"],
            "date": r["complaint_date"],
            "images": images_by_comp.get(r["id"], []),
        })
        if r["area"] not in hotspots:
            hotspots[r["area"]] = {"area": r["area"], "count": 0, "topCategory": r["category"], "priority": r["priority"]}
        hotspots[r["area"]]["count"] += 1
        if r["priority"] == "High":
            hotspots[r["area"]]["priority"] = "High"

    return jsonify({
        "ok": True,
        "points": points,
        "hotspots": sorted(hotspots.values(), key=lambda x: x["count"], reverse=True),
    })


@analytics_bp.get("/analytics")
@auth_required(["officer"])
def analytics_summary():
    """Officer-only: compute filtered analytics metrics, monthly trends, category breakdown, and department rates."""
    db = get_db()
    clauses = []
    params = []

    category = (request.args.get("category") or "").strip()
    if category and category.lower() not in ("all", "all categories"):
        clauses.append("category = ?")
        params.append(category)

    area = (request.args.get("area") or "").strip()
    if area and area.lower() not in ("all", "entire city"):
        clauses.append("area = ?")
        params.append(area)

    year = (request.args.get("year") or "").strip()
    if year and year.lower() != "all":
        clauses.append("substr(complaint_date, 1, 4) = ?")
        params.append(year)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = db.execute(f"SELECT * FROM complaints {where_sql}", params).fetchall()

    total = len(rows)
    resolved = sum(1 for r in rows if r["status"] == "Resolved")
    pending = max(0, total - resolved)

    monthly = [0] * 12
    by_category = {}
    by_area = {}
    by_dept = {}

    for r in rows:
        try:
            month_idx = int(str(r["complaint_date"]).split("-")[1]) - 1
            if 0 <= month_idx < 12:
                monthly[month_idx] += 1
        except (IndexError, ValueError):
            pass

        by_category[r["category"]] = by_category.get(r["category"], 0) + 1
        by_area[r["area"]] = by_area.get(r["area"], 0) + 1
        if r["department_name"] not in by_dept:
            by_dept[r["department_name"]] = {"total": 0, "resolved": 0}
        by_dept[r["department_name"]]["total"] += 1
        if r["status"] == "Resolved":
            by_dept[r["department_name"]]["resolved"] += 1

    dept_performance = {
        k: round((v["resolved"] / v["total"]) * 100) if v["total"] else 0
        for k, v in by_dept.items()
    }

    sorted_areas = sorted(by_area.items(), key=lambda x: x[1], reverse=True)
    max_area_count = sorted_areas[0][1] if sorted_areas else 0
    top_areas = []
    for area_name, cnt in sorted_areas:
        if max_area_count and cnt >= max_area_count * 0.7:
            level = "High"
        elif max_area_count and cnt >= max_area_count * 0.4:
            level = "Medium"
        else:
            level = "Low"
        top_areas.append({"area": area_name, "complaints": cnt, "priority": level})

    return jsonify({
        "ok": True,
        "totalComplaints": total,
        "resolvedCases": resolved,
        "pendingCases": pending,
        "monthlyCounts": monthly,
        "categoryBreakdown": by_category,
        "areaBreakdown": by_area,
        "topAreas": top_areas,
        "departmentPerformance": dept_performance,
    })


@analytics_bp.get("/notifications")
@auth_required(["citizen", "officer"])
def list_notifications():
    """Fetch notifications strictly scoped to the authenticated user's role."""
    role = g.current_user["role"]
    db = get_db()
    if role == "citizen":
        rows = db.execute(
            """
            SELECT * FROM notifications
            WHERE role = 'citizen' AND (user_id = ? OR user_id IS NULL)
            ORDER BY id DESC LIMIT 50
            """,
            (g.current_user["user_id"],),
        ).fetchall()
    else:
        rows = db.execute(
            "SELECT * FROM notifications WHERE role = 'officer' ORDER BY id DESC LIMIT 50"
        ).fetchall()

    return jsonify({
        "ok": True,
        "notifications": [
            {
                "id": r["id"],
                "role": r["role"],
                "complaintId": r["complaint_code"],
                "title": r["title"],
                "message": r["message"],
                "read": bool(r["is_read"]),
                "time": r["created_at"],
            }
            for r in rows
        ],
    })


@analytics_bp.post("/notifications/read")
@auth_required(["citizen", "officer"])
def mark_notifications_read():
    """Mark notifications as read for the authenticated user's role."""
    role = g.current_user["role"]
    db = get_db()
    if role == "citizen":
        db.execute(
            "UPDATE notifications SET is_read = 1 WHERE role = 'citizen' AND (user_id = ? OR user_id IS NULL)",
            (g.current_user["user_id"],),
        )
    else:
        db.execute("UPDATE notifications SET is_read = 1 WHERE role = 'officer'")
    db.commit()
    return jsonify({"ok": True})


@analytics_bp.get("/overview")
def project_overview():
    """Public read-only system overview for the General CivicLens Project Dashboard (no PII)."""
    db = get_db()
    rows = db.execute("SELECT * FROM complaints ORDER BY id DESC").fetchall()

    total = len(rows)
    pending = sum(1 for r in rows if r["status"] == "Pending")
    in_progress = sum(1 for r in rows if r["status"] == "In Progress")
    resolved = sum(1 for r in rows if r["status"] == "Resolved")
    resolution_pct = round((resolved / total) * 100, 1) if total else 0.0

    # Fetch uploaded images mapped by complaint_id
    img_rows = db.execute(
        "SELECT complaint_id, filename, original_name FROM complaint_images ORDER BY id ASC"
    ).fetchall()
    images_by_comp = {}
    for img in img_rows:
        images_by_comp.setdefault(img["complaint_id"], []).append({
            "filename": img["filename"],
            "originalName": img["original_name"],
            "url": f"/api/overview/uploads/{img['filename']}",
        })

    monthly = [0] * 12
    by_category = {}
    by_area = {}
    by_dept = {}
    hotspots = {}
    points = []
    recent = []

    for idx, r in enumerate(rows):
        try:
            month_idx = int(str(r["complaint_date"]).split("-")[1]) - 1
            if 0 <= month_idx < 12:
                monthly[month_idx] += 1
        except (IndexError, ValueError):
            pass

        cat = r["category"]
        area = r["area"]
        dept_name = r["department_name"]
        by_category[cat] = by_category.get(cat, 0) + 1
        by_area[area] = by_area.get(area, 0) + 1

        if dept_name not in by_dept:
            by_dept[dept_name] = {"total": 0, "resolved": 0}
        by_dept[dept_name]["total"] += 1
        if r["status"] == "Resolved":
            by_dept[dept_name]["resolved"] += 1

        if area not in hotspots:
            hotspots[area] = {
                "area": area,
                "count": 0,
                "topCategory": cat,
                "priority": r["priority"],
                "latitude": r["latitude"],
                "longitude": r["longitude"],
            }
        hotspots[area]["count"] += 1
        if r["priority"] == "High":
            hotspots[area]["priority"] = "High"

        comp_images = images_by_comp.get(r["id"], [])
        item = {
            "id": r["complaint_code"],
            "title": r["title"],
            "category": cat,
            "area": area,
            "landmark": r["landmark"],
            "latitude": r["latitude"],
            "longitude": r["longitude"],
            "coordSource": r["coord_source"] if "coord_source" in r.keys() else "approx",
            "priority": r["priority"],
            "status": r["status"],
            "department": dept_name,
            "date": r["complaint_date"],
            "description": r["description"],
            "officerRemarks": r["officer_remarks"],
            "images": comp_images,
        }
        points.append(item)
        if idx < 15:
            recent.append(item)

    depts = db.execute("SELECT * FROM departments ORDER BY id ASC").fetchall()
    dept_list = []
    for d in depts:
        counts = db.execute(
            """
            SELECT
                COUNT(*) AS assigned,
                SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) AS completed,
                SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress,
                SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending
            FROM complaints
            WHERE department_name = ?
            """,
            (d["name"],),
        ).fetchone()
        assigned = counts["assigned"] or 0
        completed = counts["completed"] or 0
        dept_list.append({
            "id": d["id"],
            "name": d["name"],
            "code": d["code"],
            "icon": d["icon"],
            "description": d["description"],
            "headOfficer": d["head_officer"],
            "assigned": assigned,
            "completed": completed,
            "inProgress": counts["in_progress"] or 0,
            "pending": counts["pending"] or 0,
            "resolutionRate": round((completed / assigned) * 100) if assigned else 0,
        })

    dept_performance = {
        k: round((v["resolved"] / v["total"]) * 100) if v["total"] else 0
        for k, v in by_dept.items()
    }

    return jsonify({
        "ok": True,
        "stats": {
            "totalComplaints": total,
            "pendingComplaints": pending,
            "inProgressComplaints": in_progress,
            "resolvedComplaints": resolved,
            "resolutionPercentage": resolution_pct,
        },
        "categoryBreakdown": by_category,
        "monthlyCounts": monthly,
        "departmentPerformance": dept_performance,
        "departments": dept_list,
        "hotspots": sorted(hotspots.values(), key=lambda x: x["count"], reverse=True),
        "points": points,
        "recentComplaints": recent,
    })


@analytics_bp.get("/overview/uploads/<path:filename>")
def serve_overview_upload(filename: str):
    """Serve complaint image attachments referenced by the General Project Dashboard."""
    safe_name = secure_filename(os.path.basename(filename))
    if not safe_name:
        return jsonify({"ok": False, "error": "Invalid filename."}), 400
    db = get_db()
    img = db.execute(
        "SELECT filename FROM complaint_images WHERE filename = ?",
        (safe_name,),
    ).fetchone()
    if not img:
        return jsonify({"ok": False, "error": "Image not found."}), 404
    upload_dir = current_app.config["UPLOAD_FOLDER"]
    if not os.path.exists(os.path.join(upload_dir, safe_name)):
        return jsonify({"ok": False, "error": "Image file not found on disk."}), 404
    return send_from_directory(upload_dir, safe_name)
