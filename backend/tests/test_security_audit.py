"""Security and quality audit regression tests."""

import os
import shutil
import sys
import tempfile
import unittest

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), os.pardir))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app import create_app
from config import Config
from routes import auth_routes


class SecurityAuditTests(unittest.TestCase):
    def setUp(self):
        auth_routes._FAILED_LOGINS.clear()
        self.tmp = tempfile.mkdtemp(prefix="civiclens_sec_")
        tmp = self.tmp

        class Cfg(Config):
            TESTING = True
            DATABASE_PATH = os.path.join(tmp, "t.db")
            UPLOAD_FOLDER = os.path.join(tmp, "uploads")

        self.app = create_app(Cfg)
        self.client = self.app.test_client()
        self.citizen = self._login("citizen", "ananya.sharma@citizen.in", "citizen123")
        self.officer = self._login("officer", "ravikumar@civiclens.gov.in", "officer123")

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _login(self, role, email, password):
        r = self.client.post("/api/auth/login", json={"role": role, "email": email, "password": password})
        self.assertEqual(r.status_code, 200, r.data)
        return r.get_json()["token"]

    def _auth(self, token):
        return {"Authorization": f"Bearer {token}"}

    def test_backend_and_dotfiles_not_served_as_static_files(self):
        for blocked in ["/backend/civiclens.db", "/backend/config.py", "/backend/app.py", "/.gitignore"]:
            r = self.client.get(blocked)
            self.assertEqual(r.status_code, 404, f"{blocked} must not be served statically")
            r.close()

        ok_res = self.client.get("/index.html")
        self.assertEqual(ok_res.status_code, 200)
        self.assertEqual(ok_res.headers.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(ok_res.headers.get("X-Frame-Options"), "SAMEORIGIN")
        ok_res.close()

    def test_upload_rejects_nested_or_traversal_filenames(self):
        r = self.client.get("/api/uploads/subdir/secret.png", headers=self._auth(self.officer))
        self.assertEqual(r.status_code, 400)

    def test_invalid_gps_coordinates_fall_back_to_approx(self):
        for bad_lat, bad_lng in [("NaN", "78.4"), ("inf", "78.4"), ("999.0", "78.4")]:
            r = self.client.post(
                "/api/complaints",
                headers=self._auth(self.citizen),
                json={
                    "category": "Road Damage",
                    "title": "Invalid GPS fallback check",
                    "description": "Testing that non-finite or out of range coordinates fall back safely.",
                    "area": "Madhapur",
                    "landmark": "Main Road",
                    "latitude": bad_lat,
                    "longitude": bad_lng,
                    "coordSource": "gps",
                },
            )
            self.assertEqual(r.status_code, 201, r.data)
            c = r.get_json()["complaint"]
            self.assertEqual(c["coordSource"], "approx")
            self.assertTrue(-90.0 <= c["latitude"] <= 90.0)
            self.assertTrue(-180.0 <= c["longitude"] <= 180.0)

    def test_sql_injection_payloads_are_parameterized(self):
        sqli = "' OR '1'='1"
        r1 = self.client.get(f"/api/complaints?search={sqli}", headers=self._auth(self.citizen))
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r1.get_json()["complaints"], [])

        r2 = self.client.get(f"/api/heatmap?category={sqli}", headers=self._auth(self.officer))
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(r2.get_json()["points"], [])


if __name__ == "__main__":
    unittest.main()
