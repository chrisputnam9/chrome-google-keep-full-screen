#!/usr/bin/env python3
"""Unit tests for Chrome, Edge, and Firefox store publisher scripts (stdlib only, offline mock HTTP)."""

import base64
import hashlib
import hmac
import http.server
import json
import os
import pathlib
import sys
import tempfile
import threading
import unittest
from unittest import mock

PUBLISH_DIR = pathlib.Path(__file__).resolve().parent
if str(PUBLISH_DIR) not in sys.path:
    sys.path.insert(0, str(PUBLISH_DIR))

import publish_cws
import publish_edge
import publish_firefox


def _b64url_decode(part: str) -> bytes:
    pad = "=" * (-len(part) % 4)
    return base64.urlsafe_b64decode(part + pad)


class MockStoreServer:
    """Thread-backed local HTTP server recording requests and returning scripted responses."""

    def __init__(self, handler_fn):
        self.requests: list[dict] = []
        server_ref = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def _handle(self):
                length = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(length) if length else b""
                rec = {
                    "method": self.command,
                    "path": self.path,
                    "headers": {k.lower(): v for k, v in self.headers.items()},
                    "body": body,
                }
                server_ref.requests.append(rec)
                status, resp_headers, resp_body = handler_fn(rec)
                self.send_response(status)
                for k, v in (resp_headers or {}).items():
                    self.send_header(k, v)
                raw = resp_body if isinstance(resp_body, bytes) else json.dumps(resp_body).encode("utf-8")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def do_GET(self):
                self._handle()

            def do_POST(self):
                self._handle()

            def log_message(self, _fmt, *_args):
                pass

        self._httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self._httpd.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self._thread = threading.Thread(target=self._httpd.serve_forever, daemon=True)

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *_exc):
        self._httpd.shutdown()
        self._httpd.server_close()


class TestChromePublisher(unittest.TestCase):
    def test_access_token_upload_poll_and_publish(self):
        poll_count = {"n": 0}

        def handler(req):
            self.assertEqual(req["headers"].get("authorization"), "Bearer tok-oidc-123")
            if req["path"].endswith(":upload"):
                self.assertEqual(req["headers"].get("content-type"), "application/zip")
                return 200, {"Content-Type": "application/json"}, {"uploadState": "IN_PROGRESS"}
            if req["path"].endswith(":fetchStatus"):
                poll_count["n"] += 1
                state = "IN_PROGRESS" if poll_count["n"] == 1 else "SUCCEEDED"
                return 200, {"Content-Type": "application/json"}, {"lastAsyncUploadState": state}
            if req["path"].endswith(":publish"):
                return 200, {"Content-Type": "application/json"}, {"state": "PENDING_REVIEW"}
            return 404, {}, {"error": "unexpected"}

        with tempfile.TemporaryDirectory() as tmp:
            zf = pathlib.Path(tmp) / "ext.zip"
            zf.write_bytes(b"PK\x03\x04test")
            with MockStoreServer(handler) as srv:
                with (
                    mock.patch.object(publish_cws, "CWS_API_BASE", f"{srv.base_url}/v2"),
                    mock.patch.object(publish_cws, "CWS_UPLOAD_BASE", f"{srv.base_url}/upload/v2"),
                    mock.patch.object(publish_cws.time, "sleep", return_value=None),
                    mock.patch.dict(os.environ, {"CHROME_ACCESS_TOKEN": "tok-oidc-123"}, clear=True),
                ):
                    rc = publish_cws.main(["--zip", str(zf), "--beta", "--publish"])
            self.assertEqual(rc, 0)
            self.assertEqual(poll_count["n"], 2)
            self.assertTrue(any(publish_cws.DEFAULT_BETA_EXTENSION_ID in r["path"] for r in srv.requests))

    def test_missing_credentials_returns_2(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            rc = publish_cws.main(["--check-only"])
        self.assertEqual(rc, 2)


class TestEdgePublisher(unittest.TestCase):
    def test_upload_poll_and_publish(self):
        upload_polls = {"n": 0}
        pub_polls = {"n": 0}

        def handler(req):
            self.assertEqual(req["headers"].get("authorization"), "ApiKey edge-key-xyz")
            self.assertEqual(req["headers"].get("x-clientid"), "edge-client-1")
            if req["method"] == "POST" and req["path"].endswith("/submissions/draft/package"):
                self.assertEqual(req["headers"].get("content-type"), "application/zip")
                return 202, {"Location": "op-upload-42"}, b""
            if req["method"] == "GET" and req["path"].endswith("/submissions/draft/package/operations/op-upload-42"):
                upload_polls["n"] += 1
                status = "InProgress" if upload_polls["n"] == 1 else "Succeeded"
                return 200, {"Content-Type": "application/json"}, {"id": "op-upload-42", "status": status}
            if req["method"] == "POST" and req["path"].endswith("/submissions"):
                body = json.loads(req["body"].decode("utf-8"))
                self.assertEqual(body["notes"], "v1.5.1 bugfix")
                return 202, {"Location": "/v1/products/pid-1/submissions/operations/op-pub-99"}, b""
            if req["method"] == "GET" and req["path"].endswith("/submissions/operations/op-pub-99"):
                pub_polls["n"] += 1
                return 200, {"Content-Type": "application/json"}, {"id": "op-pub-99", "status": "Succeeded"}
            return 404, {}, {"error": f"unexpected {req['method']} {req['path']}"}

        with tempfile.TemporaryDirectory() as tmp:
            zf = pathlib.Path(tmp) / "edge.zip"
            zf.write_bytes(b"PK\x03\x04edge")
            with MockStoreServer(handler) as srv:
                env = {
                    "EDGE_PRODUCT_ID": "pid-1",
                    "EDGE_CLIENT_ID": "edge-client-1",
                    "EDGE_API_KEY": "edge-key-xyz",
                }
                with mock.patch.dict(os.environ, env, clear=True):
                    rc = publish_edge.main(
                        [
                            "--zip",
                            str(zf),
                            "--publish",
                            "--notes",
                            "v1.5.1 bugfix",
                            "--api-base",
                            f"{srv.base_url}/v1",
                            "--poll-sec",
                            "0.01",
                        ]
                    )
        self.assertEqual(rc, 0)
        self.assertEqual(upload_polls["n"], 2)
        self.assertEqual(pub_polls["n"], 1)

    def test_check_only_404_probe_is_authenticated(self):
        def handler(req):
            self.assertEqual(req["headers"].get("authorization"), "ApiKey k")
            return 404, {"Content-Type": "application/json"}, {"error": "not found"}

        with MockStoreServer(handler) as srv:
            env = {"EDGE_PRODUCT_ID": "p", "EDGE_CLIENT_ID": "c", "EDGE_API_KEY": "k"}
            with mock.patch.dict(os.environ, env, clear=True):
                rc = publish_edge.main(["--check-only", "--api-base", f"{srv.base_url}/v1"])
        self.assertEqual(rc, 0)

    def test_missing_credentials_returns_2(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            rc = publish_edge.main(["--check-only"])
        self.assertEqual(rc, 2)


class TestFirefoxPublisher(unittest.TestCase):
    def test_jwt_hs256_signature_and_claims(self):
        tok = publish_firefox.make_jwt("user:123:45", "super-secret-value", ttl_sec=200, now=1700000000)
        parts = tok.split(".")
        self.assertEqual(len(parts), 3)
        header = json.loads(_b64url_decode(parts[0]).decode("utf-8"))
        payload = json.loads(_b64url_decode(parts[1]).decode("utf-8"))
        self.assertEqual(header, {"alg": "HS256", "typ": "JWT"})
        self.assertEqual(payload["iss"], "user:123:45")
        self.assertEqual(payload["iat"], 1700000000)
        self.assertEqual(payload["exp"], 1700000200)
        self.assertLessEqual(payload["exp"] - payload["iat"], 300)
        expected_sig = hmac.new(
            b"super-secret-value", f"{parts[0]}.{parts[1]}".encode("ascii"), hashlib.sha256
        ).digest()
        self.assertTrue(hmac.compare_digest(_b64url_decode(parts[2]), expected_sig))

    def test_upload_poll_and_create_version(self):
        polls = {"n": 0}
        secret = "amo-test-secret"

        def handler(req):
            auth = req["headers"].get("authorization", "")
            self.assertTrue(auth.startswith("JWT "))
            tok_parts = auth[4:].split(".")
            expected = hmac.new(
                secret.encode("utf-8"), f"{tok_parts[0]}.{tok_parts[1]}".encode("ascii"), hashlib.sha256
            ).digest()
            self.assertTrue(hmac.compare_digest(_b64url_decode(tok_parts[2]), expected))

            if req["method"] == "POST" and req["path"] == "/api/v5/addons/upload/":
                self.assertIn("multipart/form-data; boundary=", req["headers"].get("content-type", ""))
                self.assertIn(b'name="channel"\r\n\r\nlisted', req["body"])
                self.assertIn(b"PK\x03\x04firefox", req["body"])
                return 201, {"Content-Type": "application/json"}, {"uuid": "up-abc-123", "processed": False}
            if req["method"] == "GET" and req["path"] == "/api/v5/addons/upload/up-abc-123/":
                polls["n"] += 1
                if polls["n"] == 1:
                    return 200, {"Content-Type": "application/json"}, {"uuid": "up-abc-123", "processed": False}
                return 200, {"Content-Type": "application/json"}, {
                    "uuid": "up-abc-123",
                    "processed": True,
                    "valid": True,
                    "version": "1.5.1",
                }
            if req["method"] == "POST" and req["path"].endswith("/versions/"):
                self.assertIn("%7B587c2160-ca1c-4546-9bee-853e2b44c13d%7D", req["path"])
                payload = json.loads(req["body"].decode("utf-8"))
                self.assertEqual(payload["upload"], "up-abc-123")
                self.assertEqual(payload["compatibility"], ["firefox"])
                return 201, {"Content-Type": "application/json"}, {"id": 999, "version": "1.5.1"}
            return 404, {}, {"error": f"unexpected {req['method']} {req['path']}"}

        with tempfile.TemporaryDirectory() as tmp:
            zf = pathlib.Path(tmp) / "firefox.zip"
            zf.write_bytes(b"PK\x03\x04firefox")
            with MockStoreServer(handler) as srv:
                env = {"AMO_JWT_ISSUER": "user:123:45", "AMO_JWT_SECRET": secret}
                with mock.patch.dict(os.environ, env, clear=True):
                    rc = publish_firefox.main(
                        [
                            "--zip",
                            str(zf),
                            "--api-base",
                            f"{srv.base_url}/api/v5",
                            "--poll-sec",
                            "0.01",
                        ]
                    )
        self.assertEqual(rc, 0)
        self.assertEqual(polls["n"], 2)

    def test_missing_credentials_returns_2(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            rc = publish_firefox.main(["--check-only"])
        self.assertEqual(rc, 2)


if __name__ == "__main__":
    unittest.main()
