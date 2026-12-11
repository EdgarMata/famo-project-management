import os
import re
import sqlite3
import tempfile
import time
import unittest
from contextlib import closing
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

with tempfile.TemporaryDirectory() as initial, patch.dict(os.environ, {"FAMO_DATA_DIR": initial, "FAMO_MODE": "local"}):
    from backend.main import create_app
    from backend.private_auth import HASHER, LOGIN_ATTEMPTS, SESSION_COOKIE, PrivateConfig


ORIGIN = "https://famo.example.test"
PROXY = "172.20.0.10"
ADMIN = "admin-fixture"
PASSWORD = "synthetic-famo-phrase-for-tests"


class PrivateBackendTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.config = PrivateConfig("famo.example.test", PROXY, ADMIN, HASHER.hash(PASSWORD))

    def setUp(self):
        storage = tempfile.TemporaryDirectory()
        self.addCleanup(storage.cleanup)
        self.storage = Path(storage.name)
        self.client = self.open_app()

    def open_app(self, **params):
        client = TestClient(
            create_app(self.storage, private_config=params.pop("private_config", self.config), **params),
            base_url=ORIGIN,
            client=(PROXY, 50000),
            headers={"X-Forwarded-Proto": "https"},
            follow_redirects=False,
        )
        self.addCleanup(client.close)
        return client

    def login_form(self):
        form = self.client.get("/login")
        self.assertEqual(form.status_code, 200)
        self.assertIn("HttpOnly", form.headers["set-cookie"])
        return re.search(r'name="csrf" value="([^"]+)"', form.text)[1]

    def login(self, password=PASSWORD, **options):
        form = self.login_form()
        return self.client.post(
            "/login", data={"username": ADMIN, "password": password, "csrf": form},
            headers=options.get("headers", {"Origin": ORIGIN}),
        )

    def session_csrf(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        return re.search(r'name="famo-csrf" content="([^"]+)"', response.text)[1]

    def test_denies_unauthenticated_routes_and_direct_access(self):
        self.assertEqual(self.client.get("/").headers["Location"], "/login")
        for path in ("/api/me", "/api/snapshot", "/_blob/fixture", "/api/assets/fixture", "/sites-runtime.js"):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 401)
        self.assertEqual(self.client.get("/health").status_code, 404)
        self.assertEqual(self.client.get("/login", headers={"X-Forwarded-Proto": "http"}).status_code, 403)
        self.assertEqual(self.client.get("/login", headers={"Host": "invalid.example.test"}).status_code, 400)
        for source in ("172.20.0.11", "127.0.0.1"):
            with TestClient(self.client.app, base_url=ORIGIN, client=(source, 50000),
                            headers={"X-Forwarded-Proto": "https", "X-Forwarded-For": PROXY}) as direct:
                self.assertEqual(direct.get("/login").status_code, 403)
        with TestClient(self.client.app, base_url="http://127.0.0.1", client=("127.0.0.1", 50000)) as probe:
            response = probe.get("/health")
            self.assertEqual(response.status_code, 204)
            self.assertEqual(response.content, b"")

    def test_login_requires_origin_and_form_token(self):
        self.assertEqual(self.login(headers={}).status_code, 403)
        self.assertEqual(self.login(headers={"Origin": "https://other.example.test"}).status_code, 403)
        self.assertEqual(self.client.post(
            "/login", data={"username": ADMIN, "password": PASSWORD, "csrf": "invalid"},
            headers={"Origin": ORIGIN},
        ).status_code, 403)
        self.assertNotIn(SESSION_COOKIE, self.client.cookies)

    def test_cookie_and_csrf_protect_authenticated_writes_and_logout(self):
        response = self.login()
        self.assertEqual(response.status_code, 303)
        session_cookie = next(value for value in response.headers.get_list("set-cookie")
                              if value.startswith(SESSION_COOKIE + "="))
        for flag in ("Secure", "HttpOnly", "SameSite=strict", "Path=/"):
            self.assertIn(flag, session_cookie)
        self.assertNotIn("Domain=", session_cookie)
        self.assertEqual(self.client.get("/api/me").json()["id"], "private-admin")
        self.assertEqual(self.client.get("/api/snapshot").status_code, 200)
        token = self.session_csrf()
        path = "/api/docs/artigos/fixture"
        self.assertEqual(self.client.put(path, json={}, headers={"Origin": ORIGIN}).status_code, 403)
        self.assertEqual(self.client.put(path, json={}, headers={"X-CSRF-Token": token}).status_code, 403)
        headers = {"Origin": ORIGIN, "X-CSRF-Token": token}
        self.assertEqual(self.client.put(path, json={"ref": "ABC"}, headers=headers).status_code, 200)
        self.assertEqual(self.client.post("/api/logout", headers={"Origin": ORIGIN}).status_code, 403)
        old_cookie = self.client.cookies.get(SESSION_COOKIE)
        self.assertEqual(self.client.post("/api/logout", headers=headers).status_code, 204)
        self.client.cookies.set(SESSION_COOKIE, old_cookie)
        self.assertEqual(self.client.get("/api/snapshot").status_code, 401)

    def test_login_limit_survives_restart_and_then_expires(self):
        for _ in range(LOGIN_ATTEMPTS):
            self.assertEqual(self.login("incorrect-fixture").status_code, 401)
        self.client = self.open_app()
        response = self.login()
        self.assertEqual(response.status_code, 429)
        self.assertGreater(int(response.headers["Retry-After"]), 0)
        with closing(sqlite3.connect(self.storage / "app.sqlite3")) as conn, conn:
            conn.execute("UPDATE private_login_limit SET started_at = 0")
        self.assertEqual(self.login().status_code, 303)

    def test_expired_session_is_rejected(self):
        self.assertEqual(self.login().status_code, 303)
        with closing(sqlite3.connect(self.storage / "app.sqlite3")) as conn, conn:
            conn.execute("UPDATE private_sessions SET expires_at = ?", (int(time.time()) - 1,))
        self.assertEqual(self.client.get("/api/me").status_code, 401)

    def test_restart_preserves_data_and_rotation_invalidates_session(self):
        self.assertEqual(self.login().status_code, 303)
        session = self.client.cookies.get(SESSION_COOKIE)
        headers = {"Origin": ORIGIN, "X-CSRF-Token": self.session_csrf()}
        contents = b"%PDF-1.7\nSynthetic fixture"
        self.assertEqual(self.client.put("/api/assets/fixture", content=contents, headers=headers).status_code, 200)
        with closing(sqlite3.connect(self.storage / "app.sqlite3")) as conn, conn:
            self.assertEqual(conn.execute("PRAGMA journal_mode").fetchone()[0], "delete")
            self.assertNotEqual(conn.execute("SELECT digest FROM private_sessions").fetchone()[0], session)
        reopened = self.open_app()
        reopened.cookies.set(SESSION_COOKIE, session)
        self.assertEqual(reopened.get("/_blob/fixture").content, contents)
        rotated = self.open_app(private_config=replace(self.config, password_hash=HASHER.hash("new-fixture-passphrase")))
        rotated.cookies.set(SESSION_COOKIE, session)
        self.assertEqual(rotated.get("/_blob/fixture").status_code, 401)

    def test_vendor_assets_are_private(self):
        vendor = self.storage / "vendor"
        vendor.mkdir()
        (vendor / "library.js").write_text("/* synthetic */", encoding="utf-8")
        self.client = self.open_app(vendor_dir=vendor)
        self.assertEqual(self.client.get("/vendor/library.js").status_code, 401)
        self.assertEqual(self.login().status_code, 303)
        response = self.client.get("/")
        nonce = re.search(r'<script nonce="([^"]+)"', response.text)[1]
        self.assertIn(f"'nonce-{nonce}'", response.headers["Content-Security-Policy"])
        self.assertEqual(self.client.get("/vendor/library.js").status_code, 200)

    def test_existing_wal_database_is_opened_in_production(self):
        create_app(self.storage)
        with closing(sqlite3.connect(self.storage / "app.sqlite3")) as conn, conn:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("INSERT INTO documents VALUES ('artigos', 'legacy', '{}', 'synthetic')")
        self.client = self.open_app()
        self.assertEqual(self.login().status_code, 303)
        self.assertEqual(self.client.get("/api/snapshot").json()["collections"]["artigos"][0]["id"], "legacy")
        with closing(sqlite3.connect(self.storage / "app.sqlite3")) as conn:
            self.assertEqual(conn.execute("PRAGMA journal_mode").fetchone()[0], "delete")


if __name__ == "__main__":
    unittest.main()
