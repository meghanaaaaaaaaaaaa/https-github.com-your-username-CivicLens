# CivicLens – Smart Civic Issue Management System

CivicLens is a full-stack web application built with **HTML, CSS, JavaScript**, **Python Flask**, and **SQLite (`sqlite3`)** for citizen civic issue reporting and municipal officer management.

---

## Project Structure

- `index.html` — Citizen & Officer Login / Registration Portal
- `general-dashboard.html` — General CivicLens Project Dashboard (live system overview, map & analytics)
- `user-dashboard.html`, `submit-complaint.html`, `my-complaints.html`, `citizen-profile.html` — Citizen Portal
- `dashboard.html`, `complaints.html`, `heatmap.html`, `analytics.html`, `profile.html`, `settings.html` — Officer Portal
- `css/` — Stylesheets (`common.css`, `auth.css`, `general-dashboard.css`, `user-dashboard.css`, `dashboard.css`, `complaints.css`, `heatmap.css`, `analytics.css`, `profile.css`, `settings.css`)
- `js/` — Frontend JavaScript modules connected to Flask `/api/*` endpoints
- `assets/` — CivicLens logo and image assets
- `.env.example` — Sample environment variable configuration (safe placeholders only)
- `backend/`
  - `app.py` — Flask application entrypoint (serves both frontend and `/api/*` routes)
  - `config.py` — Configuration (SQLite path, upload folder, 5 MB upload limit, allowed extensions)
  - `requirements.txt` — Python dependencies (`Flask`, `Werkzeug`, `gunicorn`)
  - `db/database.py` — SQLite connection management, auto-schema initialization, migrations, and starter seed data
  - `routes/` — `auth_routes.py`, `complaint_routes.py`, `analytics_routes.py`
  - `utils/security.py` — PBKDF2-SHA256 password hashing, signed bearer tokens, RBAC decorators, and image validation
  - `utils/duplicates.py` — Automatic duplicate-complaint detection
  - `utils/emailer.py` — Optional SMTP STARTTLS citizen email notifications
  - `tests/` — `test_api.py`, `test_features.py`, `test_email.py`, `test_overview.py`, `test_gps_and_heatmap.py`, `test_security_audit.py`
  - `civiclens.db` — SQLite database file (created and seeded automatically on first start; excluded from Git)
  - `uploads/` — Uploaded complaint image attachments (excluded from Git except `.gitkeep`)

---

## Key Features

- **Citizen Portal:** Account registration/login, complaint submission with **actual GPS** (`navigator.geolocation`) or **interactive Leaflet map pin** (`coord_source` tracked as `gps`, `map`, or `approx`), photo evidence upload, duplicate complaint pre-check, live status tracking, and email notification opt-in/out.
- **Officer Portal:** Operations dashboard, searchable/filterable complaint management, status/priority/department updates with remarks and audit history, CSV/PDF report export, interactive Leaflet **Heatmap** with complaint photo popups, and Chart.js **Analytics**.
- **General Project Dashboard:** Public read-only system overview (`general-dashboard.html`) displaying live SQLite statistics, category breakdown, coordinate map & hotspots, recent complaints, Chart.js analytics, and department performance without exposing citizen PII.

---

## Setup & Running Instructions

### 1. Prerequisites
- **Python 3.10+** (includes built-in `sqlite3`; no external database software required)

### 2. Create Virtual Environment & Install Dependencies
```bash
cd backend
python3 -m venv .venv
```

Activate the virtual environment:
- **macOS / Linux:**
  ```bash
  source .venv/bin/activate
  ```
- **Windows (PowerShell):**
  ```powershell
  .venv\Scripts\Activate.ps1
  ```

Install Python packages:
```bash
pip install -r requirements.txt
```

### 3. Database Initialization
- `backend/civiclens.db` is created automatically the first time you start the server (it is not shipped in the zip).
- Starting the Flask app creates `civiclens.db`, initializes all 6 tables (`users`, `departments`, `complaints`, `complaint_images`, `complaint_history`, `notifications`), and seeds starter accounts/data.

### 4. Start the Flask Server (Development)
```bash
python app.py
```
Then open **http://127.0.0.1:5000/** in your browser.

### 5. Production Run (Gunicorn)
Copy `.env.example` to `.env`, set `CIVICLENS_ENV=production` and a strong `CIVICLENS_SECRET_KEY`, and run:
```bash
gunicorn --chdir backend --bind 0.0.0.0:5000 app:app
```

### 5. Demo Accounts
- **Citizens:** `ananya.sharma@citizen.in`, `karthik.r@citizen.in`, `priya.nair@citizen.in`, `suresh.b@citizen.in`, `meena.rao@citizen.in`, `ramesh.g@citizen.in` — all with password `citizen123` (each owns the sample complaints under their own name)
- **Officer:** `ravikumar@civiclens.gov.in` / `officer123`

### 6. Run Backend Tests (Optional)
```bash
python -m unittest discover -s tests -v
```


---

## Duplicate Detection

When a citizen submits a complaint, the backend compares it with **open** complaints (Pending / In Progress) from the last 14 days that have the **same category and area**:

`score = 0.5 × landmark similarity + 0.3 × title/description similarity + 0.2 × proximity (within 500 m)`

- Similarity is the Jaccard overlap of meaningful words (stop-words removed).
- Score ≥ 0.45: the submit page warns the citizen and lists the similar complaints (no personal data is shown). They can "Submit anyway".
- Score ≥ 0.75: the new complaint is auto-flagged (`is_duplicate = 1`, `duplicate_of = <code>`) but stays **Pending**; an officer makes the final call and can clear the flag.
- The same landmark in the same area always maps to the same map coordinates, which is what makes the distance check meaningful.

API: `POST /api/complaints/check-duplicates`.

## Configuration (environment variables)

| Variable | Purpose | Default |
|---|---|---|
| `CIVICLENS_SECRET_KEY` | Token signing key. **Set this for any real deployment.** | dev key (warns) |
| `CIVICLENS_ENV` | `production` refuses to start with the default key | `development` |
| `CIVICLENS_DEBUG` | `1` enables Flask debug mode | off |
| `CIVICLENS_CORS_ORIGIN` | Allow one other origin (only if the frontend is hosted elsewhere) | none (same-origin only) |
| `CIVICLENS_DB_PATH`, `CIVICLENS_UPLOAD_FOLDER` | Storage locations | `backend/` |
| `CIVICLENS_EMAIL_ENABLED` | `1` enables citizen SMTP email notifications | `0` (disabled) |
| `CIVICLENS_SMTP_HOST` | SMTP server hostname (e.g. `smtp.gmail.com`) | none |
| `CIVICLENS_SMTP_PORT` | SMTP STARTTLS port | `587` |
| `CIVICLENS_SMTP_USER` | SMTP login username | none |
| `CIVICLENS_SMTP_PASSWORD` | SMTP login password or App Password | none |
| `CIVICLENS_MAIL_FROM` | Sender email address (`From` header; defaults to `CIVICLENS_SMTP_USER`) | none |

### Enabling email

To send citizen email notifications (e.g. using Gmail):
1. Use a Gmail address with **2-Step Verification** enabled and generate an **App Password**.
2. Set `CIVICLENS_SMTP_HOST=smtp.gmail.com` and `CIVICLENS_SMTP_PORT=587`.
3. Set `CIVICLENS_SMTP_USER` and `CIVICLENS_MAIL_FROM` to your Gmail address, and `CIVICLENS_SMTP_PASSWORD` to the App Password.
4. Set `CIVICLENS_EMAIL_ENABLED=1` and restart the server.

## Security Notes
- Passwords: PBKDF2-SHA256 with random salt. Tokens: signed, expire after 7 days.
- Role-based access on every endpoint; citizens can only see their own complaints and images.
- `?token=` in the URL is accepted only for `/api/uploads/` (needed by `<img>` tags); all other endpoints require the header.
- Login rate limit: 5 failed attempts per IP + email in 5 minutes, then HTTP 429.
- Uploads are validated by extension, size (5 MB) and file signature. Deleting a complaint also deletes its image files.

## Known Limitations
- Notifications are in-app and email only (no SMS).
- The login rate limiter is in memory, so it resets on restart and is per process.
- SQLite is meant for a single server; use PostgreSQL/MySQL for heavy multi-user deployments.
