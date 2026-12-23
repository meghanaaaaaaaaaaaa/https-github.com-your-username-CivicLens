"""Password hashing, signed token auth, RBAC decorators, and image validation."""

from functools import wraps
from flask import current_app, g, jsonify, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash


def hash_password(plain_password: str) -> str:
    """Hash a plaintext password using PBKDF2-HMAC-SHA256 with random salt."""
    if not plain_password or len(plain_password) < 6:
        raise ValueError("Password must be at least 6 characters long.")
    return generate_password_hash(plain_password, method="pbkdf2:sha256", salt_length=16)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored PBKDF2 hash."""
    if not plain_password or not password_hash:
        return False
    return check_password_hash(password_hash, plain_password)


def create_auth_token(user_id: int, role: str, email: str) -> str:
    """Create a signed, expiring authentication token for API requests."""
    serializer = URLSafeTimedSerializer(current_app.config["SECRET_KEY"])
    return serializer.dumps({"user_id": user_id, "role": role, "email": email}, salt="civiclens-auth")


def verify_auth_token(token: str, max_age_seconds: int = 86400 * 7):
    """Validate and decode a signed auth token; returns payload dict or None."""
    if not token:
        return None
    serializer = URLSafeTimedSerializer(current_app.config["SECRET_KEY"])
    try:
        return serializer.loads(token, salt="civiclens-auth", max_age=max_age_seconds)
    except (BadSignature, SignatureExpired):
        return None


def extract_bearer_token():
    """Extract the auth token from the Authorization or X-Auth-Token header.

    A ``?token=`` query parameter is accepted ONLY for /api/uploads/ because an
    <img> tag cannot send headers. Tokens in URLs leak into logs and browser
    history, so every other endpoint rejects them.
    """
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        return auth_header[7:].strip()
    header_token = request.headers.get("X-Auth-Token", "").strip()
    if header_token:
        return header_token
    if request.path.startswith("/api/uploads/"):
        return request.args.get("token", "").strip() or None
    return None


def auth_required(allowed_roles=None):
    """Decorator enforcing valid token authentication and optional role check."""
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            token = extract_bearer_token()
            payload = verify_auth_token(token)
            if not payload:
                return jsonify({"ok": False, "error": "Authentication required or token expired."}), 401
            if allowed_roles and payload.get("role") not in allowed_roles:
                return jsonify({"ok": False, "error": "Forbidden for current user role."}), 403
            g.current_user = payload
            return fn(*args, **kwargs)
        return wrapper
    return decorator


def validate_image_file(file_storage, allowed_extensions, max_bytes: int = 5 * 1024 * 1024):
    """Validate uploaded image extension, file size, and binary magic header."""
    if not file_storage or not file_storage.filename:
        raise ValueError("No image file selected.")
    if "." not in file_storage.filename:
        raise ValueError("Image filename must have a valid extension.")

    ext = file_storage.filename.rsplit(".", 1)[1].lower()
    if ext not in allowed_extensions:
        raise ValueError("Unsupported image format. Allowed: png, jpg, jpeg, webp, gif.")

    stream = file_storage.stream
    stream.seek(0, 2)
    size = stream.tell()
    stream.seek(0)

    if size <= 0:
        raise ValueError("Uploaded image file is empty.")
    if size > max_bytes:
        raise ValueError("Uploaded image exceeds 5 MB limit.")

    header = stream.read(16)
    stream.seek(0)

    is_png = header.startswith(b"\x89PNG\r\n\x1a\n")
    is_jpeg = header.startswith(b"\xff\xd8\xff")
    is_gif = header.startswith(b"GIF87a") or header.startswith(b"GIF89a")
    is_webp = len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP"

    if not (is_png or is_jpeg or is_gif or is_webp):
        raise ValueError("Uploaded file content is not a valid PNG, JPEG, GIF, or WebP image.")
