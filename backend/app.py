"""CivicLens Flask Application Entrypoint."""

import os
import sys

# Ensure backend directory is on sys.path when launched from project root or backend/
BACKEND_DIR = os.path.abspath(os.path.dirname(__file__))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from flask import Flask, abort, jsonify, request, send_from_directory
from config import Config, check_secret_key
from db.database import close_db, get_db, init_db
from routes import analytics_bp, auth_bp, complaints_bp


def create_app(config_class=Config) -> Flask:
    """Create and configure the CivicLens Flask application."""
    app = Flask(
        __name__,
        static_folder=config_class.FRONTEND_DIR,
        static_url_path="",
    )
    app.config.from_object(config_class)
    check_secret_key(config_class)

    os.makedirs(app.config["UPLOAD_FOLDER"], exist_ok=True)
    init_db(app.config["DATABASE_PATH"])

    app.teardown_appcontext(close_db)

    app.register_blueprint(auth_bp)
    app.register_blueprint(complaints_bp)
    app.register_blueprint(analytics_bp)

    @app.before_request
    def block_internal_paths():
        path = request.path.lower()
        if path.startswith("/backend/") or path == "/backend" or path.startswith("/."):
            abort(404)

    @app.after_request
    def add_cors_headers(response):
        origin = app.config.get("CORS_ORIGIN")
        if origin:
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Vary"] = "Origin"
            response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Auth-Token"
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        return response

    @app.errorhandler(404)
    def handle_not_found(err):
        if request.path.startswith("/api/"):
            return jsonify({"ok": False, "error": "API endpoint not found."}), 404
        return err

    @app.errorhandler(405)
    def handle_method_not_allowed(err):
        if request.path.startswith("/api/"):
            return jsonify({"ok": False, "error": "Method not allowed."}), 405
        return err

    @app.errorhandler(413)
    def handle_payload_too_large(err):
        return jsonify({"ok": False, "error": "Uploaded file exceeds 5 MB limit."}), 413

    @app.errorhandler(500)
    def handle_internal_error(err):
        if request.path.startswith("/api/"):
            return jsonify({"ok": False, "error": "Internal server error."}), 500
        return err

    @app.get("/api/health")
    def health_check():
        db = get_db()
        tables = [
            row["name"]
            for row in db.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            ).fetchall()
        ]
        return jsonify({
            "ok": True,
            "service": "CivicLens Flask API",
            "database": os.path.basename(app.config["DATABASE_PATH"]),
            "tables": tables,
        })

    @app.get("/")
    def serve_index():
        return send_from_directory(app.config["FRONTEND_DIR"], "index.html")

    return app


app = create_app()


if __name__ == "__main__":
    host = os.environ.get("CIVICLENS_HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "5000"))
    app.run(host=host, port=port, debug=app.config["DEBUG_MODE"])
