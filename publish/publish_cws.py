#!/usr/bin/env python3
"""Upload and optionally publish an extension zip via Chrome Web Store API v2 (stdlib only)."""

import argparse
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token"
CWS_UPLOAD_BASE = "https://chromewebstore.googleapis.com/upload/v2"
CWS_API_BASE = "https://chromewebstore.googleapis.com/v2"

DEFAULT_PUBLISHER_ID = "5205344e-c7ba-433c-a770-beaa131b98e0"
DEFAULT_PROD_EXTENSION_ID = "kcfmkpjpemonceecfpgamaahlkfpjhdk"
DEFAULT_BETA_EXTENSION_ID = "dohfmmgobmpcdphilnikejmefkhbmmdp"


def _http_json(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    data: bytes | None = None,
    timeout: int = 120,
) -> dict:
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace").strip()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"HTTP {exc.code} {method} {url}: {body}") from exc


def get_access_token(client_id: str, client_secret: str, refresh_token: str) -> str:
    payload = urllib.parse.urlencode(
        {
            "client_id": client_id,
            "client_secret": client_secret,
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        }
    ).encode("utf-8")
    resp = _http_json(
        OAUTH_TOKEN_URL,
        method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        data=payload,
        timeout=30,
    )
    token = resp.get("access_token")
    if not token:
        raise RuntimeError(f"OAuth token response missing access_token: {resp}")
    return token


def fetch_status(token: str, publisher_id: str, extension_id: str) -> dict:
    url = f"{CWS_API_BASE}/publishers/{publisher_id}/items/{extension_id}:fetchStatus"
    return _http_json(url, method="GET", headers={"Authorization": f"Bearer {token}"})


def upload_zip(token: str, publisher_id: str, extension_id: str, zip_path: pathlib.Path) -> dict:
    url = f"{CWS_UPLOAD_BASE}/publishers/{publisher_id}/items/{extension_id}:upload"
    raw = zip_path.read_bytes()
    return _http_json(
        url,
        method="POST",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/zip",
        },
        data=raw,
        timeout=180,
    )


def wait_for_upload(
    token: str,
    publisher_id: str,
    extension_id: str,
    upload_resp: dict,
    *,
    max_wait_sec: int = 90,
    poll_sec: int = 5,
) -> dict:
    state = str(upload_resp.get("uploadState") or "").upper()
    if state in ("SUCCEEDED", ""):
        return upload_resp
    if state == "FAILED":
        raise RuntimeError(f"Upload failed: {json.dumps(upload_resp)}")

    deadline = time.monotonic() + max_wait_sec
    latest = upload_resp
    while time.monotonic() < deadline:
        time.sleep(poll_sec)
        latest = fetch_status(token, publisher_id, extension_id)
        last_async = str(latest.get("lastAsyncUploadState") or "").upper()
        if last_async == "SUCCEEDED":
            return latest
        if last_async == "FAILED":
            raise RuntimeError(f"Async upload failed: {json.dumps(latest)}")
    raise RuntimeError(f"Timed out waiting for async upload to finish: {json.dumps(latest)}")


def publish_item(
    token: str,
    publisher_id: str,
    extension_id: str,
    *,
    publish_type: str = "DEFAULT_PUBLISH",
) -> dict:
    url = f"{CWS_API_BASE}/publishers/{publisher_id}/items/{extension_id}:publish"
    body = json.dumps({"publishType": publish_type}).encode("utf-8")
    return _http_json(
        url,
        method="POST",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        data=body,
        timeout=60,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Upload/publish Chrome extension via CWS API v2.")
    parser.add_argument("--zip", dest="zip_path", help="Path to Chrome extension .zip")
    parser.add_argument("--publish", action="store_true", help="Submit uploaded draft for review/publish")
    parser.add_argument("--beta", action="store_true", help="Target the BETA Chrome Web Store item ID")
    parser.add_argument("--check-only", action="store_true", help="Verify credentials and print current status")
    parser.add_argument(
        "--extension-id",
        default=None,
        help="Override extension ID (defaults to CHROME_EXTENSION_ID env or repo default)",
    )
    parser.add_argument(
        "--publisher-id",
        default=None,
        help="Override publisher ID (defaults to CHROME_PUBLISHER_ID env)",
    )
    args = parser.parse_args(argv)

    access_token = os.environ.get("CHROME_ACCESS_TOKEN", "").strip()
    client_id = os.environ.get("CHROME_CLIENT_ID", "").strip()
    client_secret = os.environ.get("CHROME_CLIENT_SECRET", "").strip()
    refresh_token = os.environ.get("CHROME_REFRESH_TOKEN", "").strip()
    publisher_id = (
        args.publisher_id
        or os.environ.get("CHROME_PUBLISHER_ID", "").strip()
        or DEFAULT_PUBLISHER_ID
    )

    default_ext = DEFAULT_BETA_EXTENSION_ID if args.beta else DEFAULT_PROD_EXTENSION_ID
    env_ext = os.environ.get("CHROME_BETA_EXTENSION_ID" if args.beta else "CHROME_EXTENSION_ID", "").strip()
    extension_id = (args.extension_id or env_ext or default_ext).strip()

    if access_token:
        token = access_token
    else:
        missing = [
            name
            for name, val in [
                ("CHROME_CLIENT_ID", client_id),
                ("CHROME_CLIENT_SECRET", client_secret),
                ("CHROME_REFRESH_TOKEN", refresh_token),
            ]
            if not val
        ]
        if missing:
            print(
                f"ERROR: Set CHROME_ACCESS_TOKEN (Service Account / OIDC) or OAuth vars ({', '.join(missing)}).",
                file=sys.stderr,
            )
            print("See publish/PUBLISHING.md for Chrome Web Store API v2 setup.", file=sys.stderr)
            return 2

        token = get_access_token(client_id, client_secret, refresh_token)

    if args.check_only:
        status = fetch_status(token, publisher_id, extension_id)
        print(json.dumps(status, indent=2))
        return 0

    if not args.zip_path:
        print("ERROR: --zip is required unless --check-only is set.", file=sys.stderr)
        return 2

    zip_file = pathlib.Path(args.zip_path)
    if not zip_file.is_file():
        print(f"ERROR: zip file not found: {zip_file}", file=sys.stderr)
        return 2

    print(f"Uploading {zip_file.name} to item {extension_id}...")
    upload_resp = upload_zip(token, publisher_id, extension_id, zip_file)
    print("Upload response:", json.dumps(upload_resp))
    wait_for_upload(token, publisher_id, extension_id, upload_resp)

    if args.publish:
        print(f"Submitting item {extension_id} for review/publish...")
        pub_resp = publish_item(token, publisher_id, extension_id)
        print("Publish response:", json.dumps(pub_resp))
    else:
        print("Uploaded as draft only (--publish not set).")

    return 0


if __name__ == "__main__":
    sys.exit(main())
