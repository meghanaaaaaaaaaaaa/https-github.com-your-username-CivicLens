"""Tests for duplicate detection, security hardening, analytics values and notifications."""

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
from utils.duplicates import haversine_m, text_similarity

PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\nIDATx\x9cc\x00\x01\x00"
    b"\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)


class BaseCase(unittest.TestCase):
    def setUp(self):
        auth_routes._FAILED_LOGINS.clear()
        self.tmp = tempfile.mkdtemp(prefix="civiclens_feat_")
        tmp = self.tmp

        class Cfg(Config):
            TESTING = True
            DATABASE_PATH = os.path.join(tmp, "t.db")
            UPLOAD_FOLDER = os.path.join(tmp, "uploads")

        self.app = create_app(Cfg)
        self.client = self.app.test_client()
        self.citizen = self.login("citizen", "ananya.sharma@citizen.in", "citizen123")
        self.officer = self.login("officer", "ravikumar@civiclens.gov.in", "officer123")

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def login(self, role, email, password):
        r = self.client.post("/api/auth/login", json={"role": role, "email": email, "password": password})
        self.assertEqual(r.status_code, 200, r.data)
        return r.get_json()["token"]

    def h(self, token):
        return {"Authorization": f"Bearer {token}"}

    def submit(self, token=None, **over):
        body = {
            "category": "Road Damage",
            "title": "Deep pothole near Kondapur bus stop",
            "description": "Large pothole on the carriageway causing slow traffic.",
            "area": "Kondapur",
            "landmark": "Kondapur Bus Stop",
        }
        body.update(over)
        return self.client.post("/api/complaints", headers=self.h(token or self.citizen), json=body)


class DuplicateDetectionTests(BaseCase):
    def test_helpers(self):
        self.assertAlmostEqual(haversine_m(17.44, 78.39, 17.44, 78.39), 0.0, places=3)
        self.assertGreater(haversine_m(17.44, 78.39, 17.45, 78.39), 1000)
        self.assertEqual(text_similarity("", "anything"), 0.0)
        self.assertGreater(text_similarity("pothole bus stop", "bus stop pothole"), 0.99)

    def test_same_landmark_is_auto_flagged_and_pending(self):
        first = self.submit().get_json()["complaint"]
        self.assertFalse(first["isDuplicate"])
        second = self.submit(
            description="A big pothole on the road near the bus stop slows vehicles."
        ).get_json()["complaint"]
        self.assertTrue(second["isDuplicate"])
        self.assertEqual(second["duplicateOf"], first["id"])
        self.assertEqual(second["status"], "Pending")
        self.assertTrue(any("Auto-flagged" in h["note"] for h in second["statusHistory"]))

    def test_different_category_area_or_resolved_not_matched(self):
        first = self.submit().get_json()["complaint"]
        for over in ({"category": "Garbage"}, {"area": "Miyapur"}):
            c = self.submit(**over).get_json()["complaint"]
            self.assertFalse(c["isDuplicate"], over)
        # Once an officer resolves the original it no longer counts.
        self.client.patch(f"/api/complaints/{first['id']}", headers=self.h(self.officer),
                          json={"status": "Resolved"})
        again = self.submit().get_json()["complaint"]
        self.assertFalse(again["isDuplicate"])

    def test_check_endpoint_hides_personal_data(self):
        self.submit()
        other = self.client.post("/api/auth/register", json={
            "role": "citizen", "name": "Other Person", "email": "other@example.com",
            "phone": "+91 9000000001", "area": "Kondapur", "password": "password123"})
        tok = other.get_json()["token"]
        r = self.client.post("/api/complaints/check-duplicates", headers=self.h(tok), json={
            "category": "Road Damage", "area": "Kondapur", "landmark": "Kondapur Bus Stop",
            "title": "Pothole near bus stop", "description": "Big pothole"})
        self.assertEqual(r.status_code, 200)
        found = r.get_json()["duplicates"]
        self.assertTrue(found)
        text = str(found).lower()
        self.assertNotIn("ananya", text)
        self.assertNotIn("citizen.in", text)

    def test_officer_can_clear_duplicate_flag(self):
        self.submit()
        dup = self.submit().get_json()["complaint"]
        self.assertTrue(dup["isDuplicate"])
        r = self.client.patch(f"/api/complaints/{dup['id']}", headers=self.h(self.officer),
                              json={"isDuplicate": False}).get_json()["complaint"]
        self.assertFalse(r["isDuplicate"])
        self.assertEqual(r["duplicateOf"], "")


class SecurityTests(BaseCase):
    def test_query_token_only_works_for_uploads(self):
        self.assertEqual(self.client.get(f"/api/complaints?token={self.citizen}").status_code, 401)
        r = self.client.post("/api/complaints", headers=self.h(self.citizen), data={
            "category": "Street Light", "title": "Lamp out near Cyber Towers",
            "description": "Street lamp is not working at night.", "area": "Madhapur",
            "landmark": "Cyber Towers", "image": (io.BytesIO(PNG), "p.png")},
            content_type="multipart/form-data")
        url = r.get_json()["complaint"]["images"][0]["url"]
        self.assertEqual(self.client.get(url).status_code, 401)
        ok = self.client.get(f"{url}?token={self.citizen}")
        self.assertEqual(ok.status_code, 200)
        ok.close()

    def test_login_rate_limit(self):
        for _ in range(5):
            r = self.client.post("/api/auth/login", json={
                "role": "citizen", "email": "ananya.sharma@citizen.in", "password": "wrong-pass"})
            self.assertEqual(r.status_code, 401)
        blocked = self.client.post("/api/auth/login", json={
            "role": "citizen", "email": "ananya.sharma@citizen.in", "password": "citizen123"})
        self.assertEqual(blocked.status_code, 429)

    def test_delete_removes_image_file(self):
        r = self.client.post("/api/complaints", headers=self.h(self.citizen), data={
            "category": "Garbage", "title": "Bin overflowing at lane",
            "description": "Garbage bin has not been cleared.", "area": "Ameerpet",
            "landmark": "Lane 4", "image": (io.BytesIO(PNG), "p.png")},
            content_type="multipart/form-data")
        c = r.get_json()["complaint"]
        path = os.path.join(self.app.config["UPLOAD_FOLDER"], c["images"][0]["filename"])
        self.assertTrue(os.path.exists(path))
        d = self.client.delete(f"/api/complaints/{c['id']}", headers=self.h(self.officer))
        self.assertEqual(d.status_code, 200)
        self.assertFalse(os.path.exists(path))

    def test_no_cors_header_by_default(self):
        r = self.client.get("/api/health")
        self.assertNotIn("Access-Control-Allow-Origin", r.headers)


class AnalyticsAndNotificationTests(BaseCase):
    def test_seed_counts_match_across_endpoints(self):
        dash = self.client.get("/api/dashboard", headers=self.h(self.officer)).get_json()
        ana = self.client.get("/api/analytics", headers=self.h(self.officer)).get_json()
        hm = self.client.get("/api/heatmap", headers=self.h(self.officer)).get_json()
        self.assertEqual(dash["totalComplaints"], 8)
        self.assertEqual(dash["resolvedComplaints"], 3)
        self.assertEqual(ana["totalComplaints"], 8)
        self.assertEqual(len(hm["points"]), 8)

    def test_seeded_complaints_belong_to_their_own_citizens(self):
        mine = self.client.get("/api/complaints", headers=self.h(self.citizen)).get_json()["complaints"]
        self.assertEqual({c["id"] for c in mine}, {"CL-2026-1001", "CL-2026-1002", "CL-2026-1004"})
        karthik = self.login("citizen", "karthik.r@citizen.in", "citizen123")
        theirs = self.client.get("/api/complaints", headers=self.h(karthik)).get_json()["complaints"]
        self.assertEqual([c["id"] for c in theirs], ["CL-2026-1003"])

    def test_mark_notifications_read(self):
        before = self.client.get("/api/notifications", headers=self.h(self.citizen)).get_json()
        self.assertTrue(any(not n["read"] for n in before["notifications"]))
        r = self.client.post("/api/notifications/read", headers=self.h(self.citizen), json={})
        self.assertEqual(r.status_code, 200)
        after = self.client.get("/api/notifications", headers=self.h(self.citizen)).get_json()
        self.assertTrue(after["notifications"])
        self.assertTrue(all(n["read"] for n in after["notifications"]))


if __name__ == "__main__":
    unittest.main()
