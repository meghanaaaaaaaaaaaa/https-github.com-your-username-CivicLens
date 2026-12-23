"""SQLite database connection handling, schema initialization, and demo seeding."""

from contextlib import contextmanager
from datetime import datetime, timedelta
import os
import sqlite3
from flask import current_app, g

from utils.security import hash_password


HYDERABAD_AREAS = {
    "Kukatpally": (17.4849, 78.4138),
    "Miyapur": (17.4968, 78.3614),
    "Ameerpet": (17.4375, 78.4483),
    "Gachibowli": (17.4401, 78.3489),
    "Secunderabad": (17.4399, 78.4983),
    "Madhapur": (17.4486, 78.3908),
    "Banjara Hills": (17.4156, 78.4347),
    "Dilsukhnagar": (17.3688, 78.5247),
    "LB Nagar": (17.3457, 78.5522),
    "Kondapur": (17.4600, 78.3568),
    "Begumpet": (17.4440, 78.4622),
    "Charminar": (17.3616, 78.4747),
}

CATEGORY_DEPARTMENT_MAP = {
    "Road Damage": "Roads & Infrastructure",
    "Garbage": "Sanitation",
    "Water Supply": "Water Supply",
    "Drainage": "Drainage",
    "Street Light": "Electricity",
    "Electricity": "Electricity",
    "Traffic": "Traffic Management",
    "Sewage": "Drainage",
}


def _configure_connection(conn: sqlite3.Connection) -> sqlite3.Connection:
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


def get_db() -> sqlite3.Connection:
    """Return a per-request SQLite connection stored on flask.g."""
    if "db" not in g:
        db_path = current_app.config["DATABASE_PATH"]
        parent_dir = os.path.dirname(os.path.abspath(db_path))
        if parent_dir:
            os.makedirs(parent_dir, exist_ok=True)
        conn = sqlite3.connect(db_path, detect_types=sqlite3.PARSE_DECLTYPES)
        g.db = _configure_connection(conn)
    return g.db


def close_db(exception=None) -> None:
    """Close the per-request SQLite connection if opened."""
    db = g.pop("db", None)
    if db is not None:
        db.close()


@contextmanager
def get_db_connection(db_path: str):
    """Context manager for standalone SQLite connections outside Flask request context."""
    parent_dir = os.path.dirname(os.path.abspath(db_path))
    if parent_dir:
        os.makedirs(parent_dir, exist_ok=True)
    conn = sqlite3.connect(db_path, detect_types=sqlite3.PARSE_DECLTYPES)
    _configure_connection(conn)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS departments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    code TEXT NOT NULL UNIQUE,
    icon TEXT NOT NULL DEFAULT 'fa-building',
    description TEXT DEFAULT '',
    head_officer TEXT DEFAULT '',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_code TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK (role IN ('citizen', 'officer')),
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    gender TEXT DEFAULT 'Not Specified',
    area TEXT DEFAULT 'Kukatpally',
    city TEXT DEFAULT 'Hyderabad',
    state TEXT DEFAULT 'Telangana',
    address TEXT DEFAULT '',
    department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
    designation TEXT DEFAULT '',
    office TEXT DEFAULT '',
    experience TEXT DEFAULT '',
    email_notifications INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'Active',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS complaints (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    complaint_code TEXT NOT NULL UNIQUE,
    citizen_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    citizen_name TEXT NOT NULL,
    citizen_email TEXT NOT NULL,
    department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
    department_name TEXT NOT NULL,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    area TEXT NOT NULL,
    landmark TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    coord_source TEXT NOT NULL DEFAULT 'approx',
    priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('High', 'Medium', 'Low')),
    status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'In Progress', 'Resolved', 'Rejected')),
    officer_remarks TEXT DEFAULT '',
    is_duplicate INTEGER NOT NULL DEFAULT 0,
    duplicate_of TEXT NOT NULL DEFAULT '',
    complaint_date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS complaint_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    file_path TEXT NOT NULL,
    uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS complaint_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    note TEXT NOT NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('citizen', 'officer')),
    complaint_id INTEGER REFERENCES complaints(id) ON DELETE CASCADE,
    complaint_code TEXT DEFAULT '',
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_complaints_status ON complaints(status);
CREATE INDEX IF NOT EXISTS idx_complaints_category ON complaints(category);
CREATE INDEX IF NOT EXISTS idx_complaints_area ON complaints(area);
CREATE INDEX IF NOT EXISTS idx_complaints_date ON complaints(complaint_date);
CREATE INDEX IF NOT EXISTS idx_notifications_role ON notifications(role, is_read);
"""


def _seed_initial_data(conn: sqlite3.Connection) -> None:
    """Populate departments, demo users, complaints, history, and notifications if empty."""
    dept_count = conn.execute("SELECT COUNT(*) FROM departments").fetchone()[0]
    if dept_count == 0:
        departments_seed = [
            ("Roads & Infrastructure", "DEPT-RDS", "fa-solid fa-road", "Potholes, footpaths, speed breakers, and road resurfacing", "Ravi Kumar"),
            ("Sanitation", "DEPT-SAN", "fa-solid fa-trash-can", "Waste collection, bin clearance, and street sweeping", "Srinivas Rao"),
            ("Water Supply", "DEPT-WAT", "fa-solid fa-droplet", "Drinking water pipelines, leakages, and supply pressure", "Lakshmi Devi"),
            ("Drainage", "DEPT-DRN", "fa-solid fa-water", "Stormwater drains, desilting, and sewage maintenance", "Prakash Reddy"),
            ("Electricity", "DEPT-ELC", "fa-solid fa-bolt", "Street lights, feeder panels, and electrical hazards", "Anil Kumar"),
            ("Traffic Management", "DEPT-TRF", "fa-solid fa-traffic-light", "Traffic signals, signage, and junction congestion", "Venkatesh N"),
        ]
        conn.executemany(
            """
            INSERT INTO departments (name, code, icon, description, head_officer)
            VALUES (?, ?, ?, ?, ?)
            """,
            departments_seed,
        )

    dept_rows = conn.execute("SELECT id, name FROM departments").fetchall()
    dept_id_by_name = {row["name"]: row["id"] for row in dept_rows}

    user_count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    if user_count == 0:
        citizen_hash = hash_password("citizen123")
        officer_hash = hash_password("officer123")

        conn.execute(
            """
            INSERT INTO users (
                user_code, role, name, email, phone, password_hash,
                gender, area, city, state, address, status
            ) VALUES (?, 'citizen', ?, ?, ?, ?, ?, ?, 'Hyderabad', 'Telangana', ?, 'Active')
            """,
            (
                "CL-CZ-4012",
                "Ananya Sharma",
                "ananya.sharma@citizen.in",
                "+91 9123456780",
                citizen_hash,
                "Female",
                "Kukatpally",
                "Phase 3, KPHB Colony, Hyderabad",
            ),
        )

        conn.execute(
            """
            INSERT INTO users (
                user_code, role, name, email, phone, password_hash,
                gender, area, city, state, department_id, designation, office, experience, status
            ) VALUES (?, 'officer', ?, ?, ?, ?, ?, 'Hyderabad', 'Hyderabad', 'Telangana', ?, ?, ?, ?, 'Active')
            """,
            (
                "CL-OF-1024",
                "Ravi Kumar",
                "ravikumar@civiclens.gov.in",
                "+91 9876543210",
                officer_hash,
                "Male",
                dept_id_by_name.get("Roads & Infrastructure"),
                "Senior Civic Officer",
                "GHMC Headquarters",
                "8 Years",
            ),
        )

    extra_citizens = [
        ("CL-CZ-4013", "Karthik Reddy", "karthik.r@citizen.in", "+91 9123456781", "Male", "Gachibowli", "Gachibowli, Hyderabad"),
        ("CL-CZ-4014", "Priya Nair", "priya.nair@citizen.in", "+91 9123456782", "Female", "Madhapur", "Madhapur, Hyderabad"),
        ("CL-CZ-4015", "Suresh Babu", "suresh.b@citizen.in", "+91 9123456783", "Male", "Secunderabad", "Secunderabad, Hyderabad"),
        ("CL-CZ-4016", "Meena Rao", "meena.rao@citizen.in", "+91 9123456784", "Female", "Banjara Hills", "Banjara Hills, Hyderabad"),
        ("CL-CZ-4017", "Ramesh Goud", "ramesh.g@citizen.in", "+91 9123456785", "Male", "Dilsukhnagar", "Dilsukhnagar, Hyderabad"),
    ]
    extra_hash = hash_password("citizen123")
    for code, name, email, phone, gender, area, address in extra_citizens:
        exists = conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone()
        if exists:
            continue
        # Only seed these demo users together with the rest of the demo data.
        if conn.execute("SELECT COUNT(*) FROM complaints").fetchone()[0] == 0:
            conn.execute(
                """
                INSERT INTO users (
                    user_code, role, name, email, phone, password_hash,
                    gender, area, city, state, address, status
                ) VALUES (?, 'citizen', ?, ?, ?, ?, ?, ?, 'Hyderabad', 'Telangana', ?, 'Active')
                """,
                (code, name, email, phone, extra_hash, gender, area, address),
            )

    complaint_count = conn.execute("SELECT COUNT(*) FROM complaints").fetchone()[0]
    if complaint_count == 0:
        citizen_ids = {
            r["email"]: r["id"]
            for r in conn.execute("SELECT id, email FROM users WHERE role = 'citizen'").fetchall()
        }
        citizen_row = conn.execute(
            "SELECT id, name, email FROM users WHERE role = 'citizen' LIMIT 1"
        ).fetchone()
        officer_row = conn.execute(
            "SELECT id FROM users WHERE role = 'officer' LIMIT 1"
        ).fetchone()

        citizen_id = citizen_row["id"] if citizen_row else None
        officer_id = officer_row["id"] if officer_row else None

        today = datetime.now().date()
        d0 = today.isoformat()
        d1 = (today - timedelta(days=1)).isoformat()
        d2 = (today - timedelta(days=2)).isoformat()
        d3 = (today - timedelta(days=3)).isoformat()

        sample_complaints = [
            (
                "CL-2026-1001", citizen_id, "Ananya Sharma", "ananya.sharma@citizen.in",
                dept_id_by_name.get("Roads & Infrastructure"), "Roads & Infrastructure",
                "Road Damage", "Major Pothole near KPHB Metro Station",
                "Deep waterlogged pothole on the main carriageway near KPHB Metro Pillar 742 causing traffic slowdown.",
                "Kukatpally", "Near KPHB Metro Pillar 742", 17.4948, 78.3996,
                "High", "Pending", "Awaiting field engineer inspection and asphalt crew dispatch.", 0, d0
            ),
            (
                "CL-2026-1002", citizen_id, "Ananya Sharma", "ananya.sharma@citizen.in",
                dept_id_by_name.get("Sanitation"), "Sanitation",
                "Garbage", "Overflowing Garbage Bin at Ameerpet Crossroad",
                "Municipal waste bin near Maitrivanam bus stop has not been cleared for two days.",
                "Ameerpet", "Opposite Maitrivanam Complex", 17.4379, 78.4452,
                "High", "In Progress", "Sanitation compactor vehicle assigned for afternoon shift.", 0, d0
            ),
            (
                "CL-2026-1003", citizen_id, "Karthik Reddy", "karthik.r@citizen.in",
                dept_id_by_name.get("Water Supply"), "Water Supply",
                "Water Supply", "Drinking Water Pipeline Leakage in Gachibowli",
                "Continuous clean water leakage from underground distribution line flooding the service road.",
                "Gachibowli", "DLF Cyber City Gate 2", 17.4465, 78.3532,
                "High", "In Progress", "Valve shut-off completed; pipe joint replacement underway.", 0, d1
            ),
            (
                "CL-2026-1004", citizen_id, "Ananya Sharma", "ananya.sharma@citizen.in",
                dept_id_by_name.get("Drainage"), "Drainage",
                "Drainage", "Blocked Storm Water Drain in Miyapur",
                "Silt and plastic debris blocking stormwater culvert causing stagnation outside residential lane.",
                "Miyapur", "Allwyn X Road Junction", 17.4968, 78.3614,
                "Medium", "Resolved", "Desilting machine cleared blockage and grating replaced.", 0, d2
            ),
            (
                "CL-2026-1005", citizen_id, "Priya Nair", "priya.nair@citizen.in",
                dept_id_by_name.get("Electricity"), "Electricity",
                "Street Light", "Non-Functional Street Lights along Madhapur Main Road",
                "Six consecutive LED street light poles are off between Image Hospital and Cyber Towers.",
                "Madhapur", "Near Image Hospital", 17.4435, 78.3872,
                "Medium", "Resolved", "Faulty feeder timer relay replaced; all 6 poles tested operational.", 0, d2
            ),
            (
                "CL-2026-1006", citizen_id, "Suresh Babu", "suresh.b@citizen.in",
                dept_id_by_name.get("Traffic Management"), "Traffic Management",
                "Traffic", "Traffic Signal Malfunction at Secunderabad Paradise",
                "Eastbound signal phase stuck on red for over 5 minutes leading to evening congestion.",
                "Secunderabad", "Paradise Circle", 17.4418, 78.4872,
                "High", "Pending", "Signal controller team notified for immediate calibration.", 0, d0
            ),
            (
                "CL-2026-1007", citizen_id, "Meena Rao", "meena.rao@citizen.in",
                dept_id_by_name.get("Electricity"), "Electricity",
                "Electricity", "Exposed Overhead Electrical Junction Box",
                "Distribution pillar box cover is broken and live wires are exposed near school gate.",
                "Banjara Hills", "Road No. 12 Bus Stop", 17.4126, 78.4398,
                "High", "Resolved", "New lockable weatherproof enclosure installed.", 0, d3
            ),
            (
                "CL-2026-1008", citizen_id, "Ramesh Goud", "ramesh.g@citizen.in",
                dept_id_by_name.get("Drainage"), "Drainage",
                "Sewage", "Sewage Overflow near Dilsukhnagar Bus Depot",
                "Manhole overflowing continuously onto side lane creating foul odor and health hazard.",
                "Dilsukhnagar", "Behind Bus Depot Lane 2", 17.3688, 78.5247,
                "Medium", "Pending", "Jetting tanker queued for morning clearance.", 0, d1
            ),
        ]

        for row in sample_complaints:
            owner_id = citizen_ids.get(row[3], citizen_id)
            row = (row[0], owner_id) + tuple(row[2:])
            cur = conn.execute(
                """
                INSERT INTO complaints (
                    complaint_code, citizen_id, citizen_name, citizen_email,
                    department_id, department_name, category, title, description,
                    area, landmark, latitude, longitude, priority, status,
                    officer_remarks, is_duplicate, complaint_date
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                row,
            )
            comp_id = cur.lastrowid
            comp_code = row[0]
            comp_status = row[14]

            conn.execute(
                """
                INSERT INTO complaint_history (complaint_id, status, note, updated_by)
                VALUES (?, 'Pending', 'Complaint submitted by citizen', ?)
                """,
                (comp_id, owner_id),
            )
            if comp_status in ("In Progress", "Resolved"):
                conn.execute(
                    """
                    INSERT INTO complaint_history (complaint_id, status, note, updated_by)
                    VALUES (?, ?, ?, ?)
                    """,
                    (comp_id, comp_status, row[15], officer_id),
                )

            if comp_code in ("CL-2026-1002", "CL-2026-1004"):
                conn.execute(
                    """
                    INSERT INTO notifications (user_id, role, complaint_id, complaint_code, title, message)
                    VALUES (?, 'citizen', ?, ?, ?, ?)
                    """,
                    (
                        owner_id, comp_id, comp_code,
                        f"Update on {comp_code}",
                        f"Your complaint {comp_code} ({row[7]}) is currently {comp_status}.",
                    ),
                )
            if comp_code in ("CL-2026-1001", "CL-2026-1006"):
                conn.execute(
                    """
                    INSERT INTO notifications (user_id, role, complaint_id, complaint_code, title, message)
                    VALUES (?, 'officer', ?, ?, ?, ?)
                    """,
                    (
                        officer_id, comp_id, comp_code,
                        f"High Priority {row[6]}",
                        f"{comp_code}: {row[7]} in {row[9]} requires officer attention.",
                    ),
                )


def _migrate(conn: sqlite3.Connection) -> None:
    """Add columns introduced after the first release to existing databases."""
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(complaints)").fetchall()}
    if "duplicate_of" not in cols:
        conn.execute("ALTER TABLE complaints ADD COLUMN duplicate_of TEXT NOT NULL DEFAULT ''")
    if "coord_source" not in cols:
        conn.execute("ALTER TABLE complaints ADD COLUMN coord_source TEXT NOT NULL DEFAULT 'approx'")
    user_cols = {r["name"] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
    if "email_notifications" not in user_cols:
        conn.execute("ALTER TABLE users ADD COLUMN email_notifications INTEGER NOT NULL DEFAULT 1")


def init_db(db_path: str) -> None:
    """Automatically create civiclens.db, initialize all tables, and seed starter data."""
    with get_db_connection(db_path) as conn:
        conn.executescript(SCHEMA_SQL)
        _migrate(conn)
        _seed_initial_data(conn)
