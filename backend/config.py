"""CivicLens Flask & SQLite configuration."""

import logging
import os


BASE_DIR = os.path.abspath(os.path.dirname(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(BASE_DIR, os.pardir))


class Config:
    """Default configuration for the CivicLens backend."""

    DEFAULT_SECRET = "civiclens-dev-secret-key-2026"
    SECRET_KEY = os.environ.get("CIVICLENS_SECRET_KEY", DEFAULT_SECRET)
    ENVIRONMENT = os.environ.get("CIVICLENS_ENV", "development").lower()
    DEBUG_MODE = os.environ.get("CIVICLENS_DEBUG", "0") == "1"
    # The Flask app serves the frontend itself (same origin), so CORS is off by
    # default. Set this only if the frontend is hosted on a different origin.
    CORS_ORIGIN = os.environ.get("CIVICLENS_CORS_ORIGIN", "")
    LOGIN_MAX_ATTEMPTS = 5
    LOGIN_WINDOW_SECONDS = 300
    DATABASE_PATH = os.environ.get(
        "CIVICLENS_DB_PATH",
        os.path.join(BASE_DIR, "civiclens.db"),
    )
    UPLOAD_FOLDER = os.environ.get(
        "CIVICLENS_UPLOAD_FOLDER",
        os.path.join(BASE_DIR, "uploads"),
    )
    MAX_CONTENT_LENGTH = 5 * 1024 * 1024  # 5 MB max upload size
    ALLOWED_IMAGE_EXTENSIONS = {"png", "jpg", "jpeg", "webp", "gif"}
    FRONTEND_DIR = PROJECT_ROOT


_WARNED = [False]


def check_secret_key(config_class) -> None:
    """Refuse to start in production with the built-in development secret."""
    if config_class.SECRET_KEY == Config.DEFAULT_SECRET:
        if config_class.ENVIRONMENT == "production":
            raise RuntimeError("Set CIVICLENS_SECRET_KEY before running in production.")
        if _WARNED[0]:
            return
        _WARNED[0] = True
        logging.getLogger(__name__).warning(
            "Using the default development SECRET_KEY. Set CIVICLENS_SECRET_KEY for real deployments."
        )
