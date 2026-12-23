"""Tests for real GPS coordinate storage, coordSource distinction, and heatmap images."""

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


class GpsAndHeatmapTests(unittest.TestCase):
    def setUp(self):
        auth_routes._FAILED_LOGINS.clear()
        self.tmp = tempfile.mkdtemp(prefix="civiclens_gps_")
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

    def test_actual_gps_coordinates_and_image_in_heatmap_and_overview(self):
        r = self.client.post(
            "/api/complaints",
            headers=self._auth(self.citizen),
            data={
                "category": "Water Supply",
                "title": "Main water pipeline burst on Road 12",
                "description": "Continuous water leakage flooding the junction.",
                "area": "Banjara Hills",
                "landmark": "Road No 12 Junction",
                "latitude": "17.412345",
                "longitude": "78.439876",
                "coordSource": "gps",
                "image": (io.BytesIO(PNG), "leak.png"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(r.status_code, 201, r.data)
        created = r.get_json()["complaint"]
        self.assertAlmostEqual(created["latitude"], 17.412345, places=5)
        self.assertAlmostEqual(created["longitude"], 78.439876, places=5)
        self.assertEqual(created["coordSource"], "gps")
        self.assertEqual(len(created["images"]), 1)

        # Verify /api/heatmap returns the exact GPS coordinates, coordSource, and image URL
        hm = self.client.get("/api/heatmap", headers=self._auth(self.officer)).get_json()
        point = next(p for p in hm["points"] if p["id"] == created["id"])
        self.assertAlmostEqual(point["latitude"], 17.412345, places=5)
        self.assertAlmostEqual(point["longitude"], 78.439876, places=5)
        self.assertEqual(point["coordSource"], "gps")
        self.assertEqual(len(point["images"]), 1)

        # Verify the heatmap image URL works with officer token
        img_resp = self.client.get(f"{point['images'][0]['url']}?token={self.officer}")
        self.assertEqual(img_resp.status_code, 200)
        img_resp.close()

        # Verify /api/overview also returns the exact GPS coordinates and coordSource
        ov = self.client.get("/api/overview").get_json()
        ov_point = next(p for p in ov["points"] if p["id"] == created["id"])
        self.assertAlmostEqual(ov_point["latitude"], 17.412345, places=5)
        self.assertAlmostEqual(ov_point["longitude"], 78.439876, places=5)
        self.assertEqual(ov_point["coordSource"], "gps")

    def test_area_fallback_marks_coord_source_approx(self):
        r = self.client.post(
            "/api/complaints",
            headers=self._auth(self.citizen),
            json={
                "category": "Street Light",
                "title": "Streetlight out near park gate",
                "description": "Pole #14 has been dark for three nights.",
                "area": "Ameerpet",
                "landmark": "Park Gate",
            },
        )
        self.assertEqual(r.status_code, 201, r.data)
        created = r.get_json()["complaint"]
        self.assertEqual(created["coordSource"], "approx")
        self.assertIsNotNone(created["latitude"])
        self.assertIsNotNone(created["longitude"])


if __name__ == "__main__":
    unittest.main()
