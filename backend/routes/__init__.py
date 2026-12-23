"""API route blueprints for CivicLens."""

from .auth_routes import auth_bp
from .complaint_routes import complaints_bp
from .analytics_routes import analytics_bp

__all__ = ["auth_bp", "complaints_bp", "analytics_bp"]
