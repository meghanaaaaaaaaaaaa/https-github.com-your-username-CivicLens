"""Automated integration and security tests for the CivicLens Flask + SQLite app."""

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
from db.database import get_db_connection


class CivicLensIntegrationTestCase(unittest.TestCase):
    """End-to-end tests covering DB init, auth, RBAC security, uploads, workflow, and analytics."""

    def setUp(self):
        self.tmp_dir = tempfile.mkdtemp(prefix="civiclens_int_")
        self.db_path = os.path.join(self.tmp_dir, "civiclens.db")
        self.upload_dir = os.path.join(self.tmp_dir, "uploads")

        class TestConfig(Config):
            TESTING = True
            DATABASE_PATH = self.db_path
            UPLOAD_FOLDER = self.upload_dir

        self.app = create_app(TestConfig)
        self.client = self.app.test_client()

    def tearDown(self):
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    def _auth_header(self, token: str) -> dict:
        return {"Authorization": f"Bearer {token}"}

    def _login(self, role: str, email: str, password: str) -> str:
        resp = self.client.post(
            "/api/auth/login",
            json={"role": role, "email": email, "password": password},
        )
        self.assertEqual(resp.status_code, 200, resp.data)
        data = resp.get_json()
        self.assertNotIn("password_hash", str(data))
        return data["token"]

    def test_01_db_initialization_and_password_security(self):
        self.assertTrue(os.path.exists(self.db_path))
        health = self.client.get("/api/health").get_json()
        expected = {
            "users", "departments", "complaints",
            "complaint_images", "complaint_history", "notifications",
        }
        self.assertTrue(expected.issubset(set(health["tables"])))

        with get_db_connection(self.db_path) as conn:
            row = conn.execute(
                "SELECT password_hash FROM users WHERE email = ?",
                ("ravikumar@civiclens.gov.in",),
            ).fetchone()
            self.assertTrue(row["password_hash"].startswith("pbkdf2:sha256:"))
            self.assertNotIn("officer123", row["password_hash"])

    def test_02_unauthorized_and_rbac_protection(self):
        # Unauthenticated requests rejected with 401
        for ep in [
            "/api/complaints",
            "/api/dashboard",
            "/api/heatmap",
            "/api/analytics",
            "/api/departments",
            "/api/profile/officer",
            "/api/notifications",
        ]:
            resp = self.client.get(ep)
            self.assertEqual(resp.status_code, 401, f"{ep} should require auth")

        # Invalid/tampered token rejected with 401
        bad_tok = self.client.get("/api/complaints", headers=self._auth_header("invalid.token.value"))
        self.assertEqual(bad_tok.status_code, 401)

        # Citizen cannot access officer-only endpoints (403)
        citizen_token = self._login("citizen", "ananya.sharma@citizen.in", "citizen123")
        for officer_ep in [
            "/api/dashboard",
            "/api/heatmap",
            "/api/analytics",
            "/api/departments",
            "/api/profile/officer",
        ]:
            r = self.client.get(officer_ep, headers=self._auth_header(citizen_token))
            self.assertEqual(r.status_code, 403, f"Citizen must be blocked from {officer_ep}")

        r_patch = self.client.patch(
            "/api/complaints/CL-2026-1001",
            headers=self._auth_header(citizen_token),
            json={"status": "Resolved"},
        )
        self.assertEqual(r_patch.status_code, 403)

    def test_03_citizen_data_isolation(self):
        # Register a second citizen and submit a complaint
        reg = self.client.post(
            "/api/auth/register",
            json={
                "role": "citizen",
                "name": "Second Citizen",
                "email": "second@example.com",
                "phone": "+91 9888877777",
                "area": "Kondapur",
                "password": "password123",
            },
        )
        self.assertEqual(reg.status_code, 201)
        second_token = reg.get_json()["token"]

        sub = self.client.post(
            "/api/complaints",
            headers=self._auth_header(second_token),
            json={
                "category": "Garbage",
                "title": "Second Citizen Garbage Issue",
                "description": "Bin overflowing near botanical garden lane.",
                "area": "Kondapur",
                "landmark": "Botanical Garden",
            },
        )
        self.assertEqual(sub.status_code, 201)
        second_code = sub.get_json()["complaint"]["id"]

        # First citizen cannot see second citizen's complaint
        first_token = self._login("citizen", "ananya.sharma@citizen.in", "citizen123")
        list_resp = self.client.get("/api/complaints", headers=self._auth_header(first_token))
        codes = [c["id"] for c in list_resp.get_json()["complaints"]]
        self.assertNotIn(second_code, codes)

        detail_resp = self.client.get(
            f"/api/complaints/{second_code}",
            headers=self._auth_header(first_token),
        )
        self.assertEqual(detail_resp.status_code, 403)

    def test_04_end_to_end_citizen_to_officer_workflow_and_uploads(self):
        citizen_token = self._login("citizen", "ananya.sharma@citizen.in", "citizen123")
        officer_token = self._login("officer", "ravikumar@civiclens.gov.in", "officer123")

        # Reject disguised/fake PNG bytes
        bad_upload = self.client.post(
            "/api/complaints",
            headers=self._auth_header(citizen_token),
            data={
                "category": "Street Light",
                "title": "Bad Image Test",
                "description": "Testing magic-byte image validation on upload.",
                "area": "Madhapur",
                "landmark": "Cyber Towers",
                "image": (io.BytesIO(b"not-actually-a-png"), "fake.png"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(bad_upload.status_code, 400)

        # Submit valid complaint with real PNG image
        png_bytes = (
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
            b"\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\nIDATx\x9cc\x00\x01\x00"
            b"\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
        )
        sub = self.client.post(
            "/api/complaints",
            headers=self._auth_header(citizen_token),
            data={
                "category": "Street Light",
                "title": "Broken LED Pole at Madhapur",
                "description": "Three street light poles are non-functional near Cyber Towers.",
                "area": "Madhapur",
                "landmark": "Cyber Towers Junction",
                "image": (io.BytesIO(png_bytes), "evidence.png"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(sub.status_code, 201)
        created = sub.get_json()["complaint"]
        code = created["id"]
        img_url = created["images"][0]["url"]

        # Verify image requires token and serves cleanly with token
        self.assertEqual(self.client.get(img_url).status_code, 401)
        img_ok = self.client.get(f"{img_url}?token={citizen_token}")
        self.assertEqual(img_ok.status_code, 200)
        img_ok.close()

        # Officer sees complaint in dashboard, complaints list, and heatmap
        dash_before = self.client.get("/api/dashboard", headers=self._auth_header(officer_token)).get_json()
        hm = self.client.get("/api/heatmap", headers=self._auth_header(officer_token)).get_json()
        self.assertTrue(any(p["id"] == code for p in hm["points"]))

        # Officer updates department, priority, status, and remarks
        upd = self.client.patch(
            f"/api/complaints/{code}",
            headers=self._auth_header(officer_token),
            json={
                "department": "Electricity",
                "priority": "High",
                "status": "Resolved",
                "officerRemarks": "Replaced damaged feeder relay.",
            },
        )
        self.assertEqual(upd.status_code, 200)
        updated = upd.get_json()["complaint"]
        self.assertEqual(updated["status"], "Resolved")
        self.assertEqual(len(updated["statusHistory"]), 2)

        # Dashboard & analytics reflect updated resolved count
        dash_after = self.client.get("/api/dashboard", headers=self._auth_header(officer_token)).get_json()
        self.assertEqual(dash_after["resolvedComplaints"], dash_before["resolvedComplaints"] + 1)

        analytics = self.client.get("/api/analytics", headers=self._auth_header(officer_token)).get_json()
        self.assertEqual(analytics["totalComplaints"], dash_after["totalComplaints"])
        self.assertEqual(analytics["resolvedCases"], dash_after["resolvedComplaints"])

        # Citizen receives updated status and notification
        cit_detail = self.client.get(
            f"/api/complaints/{code}",
            headers=self._auth_header(citizen_token),
        ).get_json()["complaint"]
        self.assertEqual(cit_detail["status"], "Resolved")
        self.assertEqual(cit_detail["officerRemarks"], "Replaced damaged feeder relay.")

        notifs = self.client.get(
            "/api/notifications",
            headers=self._auth_header(citizen_token),
        ).get_json()["notifications"]
        self.assertTrue(any(n["complaintId"] == code and "Resolved" in n["message"] for n in notifs))


if __name__ == "__main__":
    unittest.main()
