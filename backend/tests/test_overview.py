"""Tests for the General CivicLens Project Dashboard overview API."""

import io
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

PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\nIDATx\x9cc\x00\x01\x00"
    b"\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)


class ProjectOverviewTests(unittest.TestCase):
    def setUp(self):
        auth_routes._FAILED_LOGINS.clear()
        self.tmp = tempfile.mkdtemp(prefix="civiclens_overview_")
        tmp = self.tmp

        class Cfg(Config):
            TESTING = True
            DATABASE_PATH = os.path.join(tmp, "t.db")
            UPLOAD_FOLDER = os.path.join(tmp, "uploads")

        self.app = create_app(Cfg)
        self.client = self.app.test_client()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _login(self, role, email, password):
        r = self.client.post("/api/auth/login", json={"role": role, "email": email, "password": password})
        self.assertEqual(r.status_code, 200, r.data)
        return r.get_json()["token"]

    def test_overview_returns_live_stats_without_pii(self):
        r = self.client.get("/api/overview")
        self.assertEqual(r.status_code, 200, r.data)
        data = r.get_json()
        self.assertTrue(data["ok"])
        self.assertEqual(data["stats"]["totalComplaints"], 8)
        self.assertEqual(data["stats"]["resolvedComplaints"], 3)
        self.assertGreater(data["stats"]["resolutionPercentage"], 0)
        self.assertTrue(len(data["departments"]) >= 5)
        self.assertTrue(len(data["hotspots"]) > 0)
        self.assertEqual(len(data["points"]), 8)

        # Ensure no citizen PII is exposed
        for point in data["points"]:
            self.assertNotIn("citizenEmail", point)
            self.assertNotIn("citizenPhone", point)
            self.assertNotIn("citizenName", point)

    def test_new_citizen_complaint_and_photo_appear_in_overview(self):
        citizen_token = self._login("citizen", "ananya.sharma@citizen.in", "citizen123")
        r = self.client.post(
            "/api/complaints",
            headers={"Authorization": f"Bearer {citizen_token}"},
            data={
                "category": "Road Damage",
                "title": "New sinkhole near Madhapur Metro",
                "description": "Road surface collapsed near pillar 42.",
                "area": "Madhapur",
                "landmark": "Madhapur Metro Pillar 42",
                "image": (io.BytesIO(PNG), "road.png"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(r.status_code, 201, r.data)
        created = r.get_json()["complaint"]

        ov = self.client.get("/api/overview").get_json()
        self.assertEqual(ov["stats"]["totalComplaints"], 9)
        recent_ids = [c["id"] for c in ov["recentComplaints"]]
        self.assertIn(created["id"], recent_ids)

        matched = next(c for c in ov["recentComplaints"] if c["id"] == created["id"])
        self.assertEqual(len(matched["images"]), 1)
        img_res = self.client.get(matched["images"][0]["url"])
        self.assertEqual(img_res.status_code, 200)
        img_res.close()


if __name__ == "__main__":
    unittest.main()
