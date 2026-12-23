"""Tests for SMTP email notifications and citizen email preferences."""

import os
import shutil
import smtplib
import sys
import tempfile
import threading
import unittest
from unittest.mock import MagicMock, patch

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), os.pardir))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app import create_app
from config import Config
from routes import auth_routes
from utils.emailer import send_email


FAKE_ENV = {
    "CIVICLENS_EMAIL_ENABLED": "1",
    "CIVICLENS_SMTP_HOST": "smtp.example.test",
    "CIVICLENS_SMTP_PORT": "587",
    "CIVICLENS_SMTP_USER": "noreply@example.test",
    "CIVICLENS_SMTP_PASSWORD": "app-password-secret",
    "CIVICLENS_MAIL_FROM": "noreply@example.test",
}


class EmailNotificationTests(unittest.TestCase):
    def setUp(self):
        auth_routes._FAILED_LOGINS.clear()
        self.tmp = tempfile.mkdtemp(prefix="civiclens_email_")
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

    def _submit_complaint(self):
        return self.client.post(
            "/api/complaints",
            headers=self._auth(self.citizen),
            json={
                "category": "Road Damage",
                "title": "Deep pothole near Kondapur bus stop",
                "description": "Large pothole on the carriageway causing slow traffic.",
                "area": "Kondapur",
                "landmark": "Kondapur Bus Stop",
            },
        )

    def _run_with_joined_threads(self, fn):
        """Run fn while capturing any background threads and joining them before returning."""
        created = []
        real_thread = threading.Thread

        def tracked_thread(*args, **kwargs):
            t = real_thread(*args, **kwargs)
            created.append(t)
            return t

        with patch("utils.emailer.threading.Thread", side_effect=tracked_thread):
            result = fn()
        for t in created:
            t.join(timeout=2)
        return result

    def test_disabled_by_default_does_not_call_smtp(self):
        clean_env = {k: v for k, v in os.environ.items() if not k.startswith("CIVICLENS_SMTP_") and k != "CIVICLENS_EMAIL_ENABLED"}
        with patch.dict(os.environ, clean_env, clear=True), patch("utils.emailer.smtplib.SMTP") as mock_smtp:
            sent = send_email(
                "ananya.sharma@citizen.in",
                "Test subject",
                "Test body",
                background=False,
            )
        self.assertFalse(sent)
        mock_smtp.assert_not_called()

    def test_submit_complaint_sends_email_when_enabled(self):
        mock_server = MagicMock()
        mock_smtp_cls = MagicMock()
        mock_smtp_cls.return_value.__enter__.return_value = mock_server

        with patch.dict(os.environ, FAKE_ENV), patch("utils.emailer.smtplib.SMTP", mock_smtp_cls):
            res = self._run_with_joined_threads(self._submit_complaint)

        self.assertEqual(res.status_code, 201, res.data)
        code = res.get_json()["complaint"]["id"]
        mock_smtp_cls.assert_called_once_with("smtp.example.test", 587, timeout=10)
        mock_server.starttls.assert_called_once()
        mock_server.send_message.assert_called_once()
        msg = mock_server.send_message.call_args[0][0]
        self.assertEqual(msg["To"], "ananya.sharma@citizen.in")
        self.assertIn(code, msg["Subject"])

    def test_officer_patch_status_change_sends_email_to_citizen(self):
        # Submit with email disabled first so we only count the officer update email.
        r = self._submit_complaint()
        self.assertEqual(r.status_code, 201)
        code = r.get_json()["complaint"]["id"]

        mock_server = MagicMock()
        mock_smtp_cls = MagicMock()
        mock_smtp_cls.return_value.__enter__.return_value = mock_server

        with patch.dict(os.environ, FAKE_ENV), patch("utils.emailer.smtplib.SMTP", mock_smtp_cls):
            patch_res = self._run_with_joined_threads(
                lambda: self.client.patch(
                    f"/api/complaints/{code}",
                    headers=self._auth(self.officer),
                    json={"status": "In Progress", "officerRemarks": "Crew dispatched."},
                )
            )

        self.assertEqual(patch_res.status_code, 200, patch_res.data)
        mock_smtp_cls.assert_called_once()
        mock_server.send_message.assert_called_once()
        msg = mock_server.send_message.call_args[0][0]
        self.assertEqual(msg["To"], "ananya.sharma@citizen.in")
        self.assertIn(code, msg["Subject"])
        body = msg.get_content()
        self.assertIn("In Progress", body)
        self.assertIn("Crew dispatched.", body)

    def test_smtp_exception_does_not_fail_api_requests(self):
        with patch.dict(os.environ, FAKE_ENV), patch(
            "utils.emailer.smtplib.SMTP",
            side_effect=smtplib.SMTPConnectError(421, "Service unavailable"),
        ):
            post_res = self._run_with_joined_threads(self._submit_complaint)
            self.assertEqual(post_res.status_code, 201, post_res.data)
            code = post_res.get_json()["complaint"]["id"]

            patch_res = self._run_with_joined_threads(
                lambda: self.client.patch(
                    f"/api/complaints/{code}",
                    headers=self._auth(self.officer),
                    json={"status": "Resolved", "officerRemarks": "Fixed."},
                )
            )
            self.assertEqual(patch_res.status_code, 200, patch_res.data)

    def test_citizen_with_email_notifications_disabled_receives_no_email(self):
        pref_res = self.client.put(
            "/api/profile/citizen",
            headers=self._auth(self.citizen),
            json={"emailNotifications": False},
        )
        self.assertEqual(pref_res.status_code, 200, pref_res.data)
        self.assertFalse(pref_res.get_json()["profile"]["emailNotifications"])

        mock_smtp_cls = MagicMock()
        with patch.dict(os.environ, FAKE_ENV), patch("utils.emailer.smtplib.SMTP", mock_smtp_cls):
            post_res = self._run_with_joined_threads(self._submit_complaint)
            self.assertEqual(post_res.status_code, 201)
            code = post_res.get_json()["complaint"]["id"]

            patch_res = self._run_with_joined_threads(
                lambda: self.client.patch(
                    f"/api/complaints/{code}",
                    headers=self._auth(self.officer),
                    json={"status": "In Progress", "officerRemarks": "Assigned."},
                )
            )
            self.assertEqual(patch_res.status_code, 200)

        mock_smtp_cls.assert_not_called()


if __name__ == "__main__":
    unittest.main()
