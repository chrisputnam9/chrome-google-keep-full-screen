#!/usr/bin/env python3
"""Upload and publish a Firefox extension zip via Mozilla AMO API v5 (stdlib only)."""

import argparse
import base64
import hashlib
import hmac
import json
import os
import pathlib
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

AMO_API_BASE = os.environ.get(
    "AMO_API_BASE",
    "https://addons.mozilla.org/api/v5",
).rstrip("/")
DEFAULT_ADDON_ID = "{587c2160-ca1c-4546-9bee-853e2b44c13d}"


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def make_jwt(issuer: str, secret: str, *, ttl_sec: int = 240, now: int | None = None) -> str:
    """Create a short-lived HS256 JWT per Mozilla AMO API v5 auth spec (exp <= iat + 300s)."""
    iat = int(time.time() if now is None else now)
    exp = iat + min(max(int(ttl_sec), 30), 290)
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode("utf-8"))
    payload = _b64url(
        json.dumps(
            {
                "iss": issuer,
                "jti": secrets.token_hex(16),
                "iat": iat,
                "exp": exp,
            },
            separators=(",", ":"),
        ).encode("utf-8")
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{header}.{payload}.{_b64url(sig)}"


def _encode_multipart(fields: dict[str, str], files: dict[str, tuple[str, bytes, str]]) -> tuple[bytes, str]:
    boundary = f"----gkfsAmo{secrets.token_hex(12)}"
    chunks: list[bytes] = []
    for name, value in fields.items():
        chunks.append(f"--{boundary}\r\n".encode("ascii"))
        chunks.append(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8"))
        chunks.append(str(value).encode("utf-8"))
        chunks.append(b"\r\n")
    for name, (filename, content, content_type) in files.items():
        safe_name = filename.replace('"', "")
        chunks.append(f"--{boundary}\r\n".encode("ascii"))
        chunks.append(
            f'Content-Disposition: form-data; name="{name}"; filename="{safe_name}"\r\n'.encode("utf-8")
        )
        chunks.append(f"Content-Type: {content_type}\r\n\r\n".encode("ascii"))
        chunks.append(content)
        chunks.append(b"\r\n")
    chunks.append(f"--{boundary}--\r\n".encode("ascii"))
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def _http_json(
    url: str,
    issuer: str,
    secret: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    data: bytes | None = None,
    timeout: int = 120,
) -> dict:
    req_headers = {
        "Authorization": f"JWT {make_jwt(issuer, secret)}",
        **(headers or {}),
    }
    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace").strip()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"HTTP {exc.code} {method} {url}: {body}") from exc


def fetch_addon(base_url: str, issuer: str, secret: str, addon_id: str) -> dict:
    url = f"{base_url}/addons/addon/{urllib.parse.quote(addon_id, safe='')}/"
    return _http_json(url, issuer, secret, method="GET", timeout=30)


def upload_and_validate(
    base_url: str,
    issuer: str,
    secret: str,
    zip_path: pathlib.Path,
    *,
    channel: str = "listed",
    max_wait_sec: int = 180,
    poll_sec: float = 5.0,
) -> dict:
    body, content_type = _encode_multipart(
        {"channel": channel},
        {"upload": (zip_path.name, zip_path.read_bytes(), "application/zip")},
    )
    upload_resp = _http_json(
        f"{base_url}/addons/upload/",
        issuer,
        secret,
        method="POST",
        headers={"Content-Type": content_type},
        data=body,
        timeout=180,
    )
    uuid = str(upload_resp.get("uuid") or "").strip()
    if not uuid:
        raise RuntimeError(f"AMO upload response missing uuid: {json.dumps(upload_resp)}")

    deadline = time.monotonic() + max_wait_sec
    latest = upload_resp
    while not latest.get("processed"):
        if time.monotonic() >= deadline:
            raise RuntimeError(f"Timed out waiting for AMO validation of upload {uuid}: {json.dumps(latest)}")
        time.sleep(poll_sec)
        latest = _http_json(
            f"{base_url}/addons/upload/{urllib.parse.quote(uuid, safe='')}/",
            issuer,
            secret,
            method="GET",
            timeout=60,
        )

    if not latest.get("valid"):
        raise RuntimeError(f"AMO validation failed for upload {uuid}: {json.dumps(latest.get('validation') or latest)}")

    return latest


def create_version(
    base_url: str,
    issuer: str,
    secret: str,
    addon_id: str,
    upload_uuid: str,
    *,
    release_notes: str = "",
    approval_notes: str = "",
) -> dict:
    url = f"{base_url}/addons/addon/{urllib.parse.quote(addon_id, safe='')}/versions/"
    payload: dict = {
        "upload": upload_uuid,
        "compatibility": ["firefox"],
    }
    if release_notes.strip():
        payload["release_notes"] = {"en-US": release_notes.strip()}
    if approval_notes.strip():
        payload["approval_notes"] = approval_notes.strip()

    return _http_json(
        url,
        issuer,
        secret,
        method="POST",
        headers={"Content-Type": "application/json"},
        data=json.dumps(payload).encode("utf-8"),
        timeout=60,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Upload/publish Firefox extension via Mozilla AMO API v5.")
    parser.add_argument("--zip", dest="zip_path", help="Path to Firefox extension .zip")
    parser.add_argument("--channel", default="listed", choices=["listed", "unlisted"], help="AMO channel")
    parser.add_argument("--upload-only", action="store_true", help="Upload and validate zip without creating a version")
    parser.add_argument("--check-only", action="store_true", help="Verify AMO JWT auth and print add-on status")
    parser.add_argument("--release-notes", default="", help="Optional en-US release notes for AMO version")
    parser.add_argument("--approval-notes", default="", help="Optional notes for AMO reviewers")
    parser.add_argument("--addon-id", default=None, help="Override AMO add-on ID/slug/GUID")
    parser.add_argument("--api-base", default=None, help="Override AMO_API_BASE (for tests)")
    parser.add_argument("--poll-sec", type=float, default=5.0, help="Seconds between validation status polls")
    args = parser.parse_args(argv)

    base_url = (args.api_base or os.environ.get("AMO_API_BASE") or AMO_API_BASE).rstrip("/")
    issuer = os.environ.get("AMO_JWT_ISSUER", "").strip()
    secret = os.environ.get("AMO_JWT_SECRET", "").strip()
    addon_id = (args.addon_id or os.environ.get("AMO_ADDON_ID", "").strip() or DEFAULT_ADDON_ID).strip()

    missing = [
        name
        for name, val in [
            ("AMO_JWT_ISSUER", issuer),
            ("AMO_JWT_SECRET", secret),
        ]
        if not val
    ]
    if missing:
        print(f"ERROR: Missing required Mozilla AMO API variable(s): {', '.join(missing)}", file=sys.stderr)
        print("See publish/PUBLISHING.md for one-time Firefox AMO API key setup.", file=sys.stderr)
        return 2

    if args.check_only:
        info = fetch_addon(base_url, issuer, secret, addon_id)
        summary = {
            "id": info.get("id"),
            "guid": info.get("guid"),
            "slug": info.get("slug"),
            "status": info.get("status"),
            "current_version": (info.get("current_version") or {}).get("version"),
        }
        print(json.dumps(summary, indent=2))
        return 0

    if not args.zip_path:
        print("ERROR: --zip is required unless --check-only is set.", file=sys.stderr)
        return 2

    zip_file = pathlib.Path(args.zip_path)
    if not zip_file.is_file():
        print(f"ERROR: zip file not found: {zip_file}", file=sys.stderr)
        return 2

    print(f"Uploading {zip_file.name} to Mozilla AMO ({args.channel})...")
    upload_res = upload_and_validate(
        base_url,
        issuer,
        secret,
        zip_file,
        channel=args.channel,
        poll_sec=args.poll_sec,
    )
    print(f"AMO validation passed: uuid={upload_res['uuid']} version={upload_res.get('version')}")

    if args.upload_only:
        print("Validated upload only (--upload-only set; version not created).")
        return 0

    print(f"Creating new AMO version on add-on {addon_id}...")
    ver_res = create_version(
        base_url,
        issuer,
        secret,
        addon_id,
        upload_res["uuid"],
        release_notes=args.release_notes,
        approval_notes=args.approval_notes,
    )
    print("AMO version created:", json.dumps({"id": ver_res.get("id"), "version": ver_res.get("version")}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
