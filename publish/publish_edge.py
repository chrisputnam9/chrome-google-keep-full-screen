#!/usr/bin/env python3
"""Upload and optionally publish an extension zip via Microsoft Edge Add-ons API v1.1 (stdlib only)."""

import argparse
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

EDGE_API_BASE = os.environ.get(
    "EDGE_API_BASE",
    "https://api.addons.microsoftedge.microsoft.com/v1",
).rstrip("/")


def _auth_headers(client_id: str, api_key: str) -> dict[str, str]:
    return {
        "Authorization": f"ApiKey {api_key}",
        "X-ClientID": client_id,
    }


def _http_request(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    data: bytes | None = None,
    timeout: int = 120,
) -> tuple[int, dict[str, str], dict]:
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = resp.status
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            raw = resp.read().decode("utf-8", errors="replace").strip()
            body = json.loads(raw) if raw else {}
            return status, resp_headers, body
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"HTTP {exc.code} {method} {url}: {body}") from exc


def _extract_operation_id(location: str) -> str:
    loc = (location or "").strip()
    if not loc:
        return ""
    if "/" in loc:
        return loc.rstrip("/").rsplit("/", 1)[-1]
    return loc


def poll_operation(
    base_url: str,
    client_id: str,
    api_key: str,
    product_id: str,
    op_path: str,
    operation_id: str,
    *,
    max_wait_sec: int = 180,
    poll_sec: float = 5.0,
) -> dict:
    url = f"{base_url}/products/{urllib.parse.quote(product_id, safe='')}/{op_path}/{urllib.parse.quote(operation_id, safe='')}"
    headers = _auth_headers(client_id, api_key)
    deadline = time.monotonic() + max_wait_sec
    latest: dict = {}

    while True:
        _, _, latest = _http_request(url, method="GET", headers=headers, timeout=60)
        state = str(latest.get("status") or "").strip().lower()
        if state == "succeeded":
            return latest
        if state == "failed":
            raise RuntimeError(f"Edge operation {operation_id} failed: {json.dumps(latest)}")
        if time.monotonic() >= deadline:
            raise RuntimeError(f"Timed out waiting for Edge operation {operation_id}: {json.dumps(latest)}")
        time.sleep(poll_sec)


def upload_package(
    base_url: str,
    client_id: str,
    api_key: str,
    product_id: str,
    zip_path: pathlib.Path,
    *,
    max_wait_sec: int = 180,
    poll_sec: float = 5.0,
) -> dict:
    url = f"{base_url}/products/{urllib.parse.quote(product_id, safe='')}/submissions/draft/package"
    headers = {
        **_auth_headers(client_id, api_key),
        "Content-Type": "application/zip",
    }
    status, resp_headers, body = _http_request(
        url,
        method="POST",
        headers=headers,
        data=zip_path.read_bytes(),
        timeout=180,
    )
    op_id = _extract_operation_id(resp_headers.get("location", ""))
    if not op_id:
        if status in (200, 201, 202):
            return body or {"status": "Succeeded"}
        raise RuntimeError(f"Edge upload returned HTTP {status} without Location operationId: {body}")
    return poll_operation(
        base_url,
        client_id,
        api_key,
        product_id,
        "submissions/draft/package/operations",
        op_id,
        max_wait_sec=max_wait_sec,
        poll_sec=poll_sec,
    )


def publish_submission(
    base_url: str,
    client_id: str,
    api_key: str,
    product_id: str,
    *,
    notes: str = "",
    max_wait_sec: int = 180,
    poll_sec: float = 5.0,
) -> dict:
    url = f"{base_url}/products/{urllib.parse.quote(product_id, safe='')}/submissions"
    headers = {
        **_auth_headers(client_id, api_key),
        "Content-Type": "application/json",
    }
    payload = json.dumps({"notes": notes or "Automated release submission."}).encode("utf-8")
    status, resp_headers, body = _http_request(
        url,
        method="POST",
        headers=headers,
        data=payload,
        timeout=60,
    )
    op_id = _extract_operation_id(resp_headers.get("location", ""))
    if not op_id:
        if status in (200, 201, 202):
            return body or {"status": "Succeeded"}
        raise RuntimeError(f"Edge publish returned HTTP {status} without Location operationId: {body}")
    return poll_operation(
        base_url,
        client_id,
        api_key,
        product_id,
        "submissions/operations",
        op_id,
        max_wait_sec=max_wait_sec,
        poll_sec=poll_sec,
    )


def check_credentials(base_url: str, client_id: str, api_key: str, product_id: str) -> dict:
    """Verify ApiKey + X-ClientID auth against Edge Add-ons API (404 on probe op means auth passed)."""
    probe_id = "00000000-0000-0000-0000-000000000000"
    url = f"{base_url}/products/{urllib.parse.quote(product_id, safe='')}/submissions/operations/{probe_id}"
    req = urllib.request.Request(url, headers=_auth_headers(client_id, api_key), method="GET")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8", errors="replace").strip()
            return {"authenticated": True, "httpStatus": resp.status, "body": json.loads(raw) if raw else {}}
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace").strip()
        if exc.code == 404:
            return {"authenticated": True, "httpStatus": 404, "note": "Credentials accepted by Edge Add-ons API v1.1"}
        raise RuntimeError(f"Edge auth check failed HTTP {exc.code}: {body}") from exc


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Upload/publish Edge extension via Edge Add-ons API v1.1.")
    parser.add_argument("--zip", dest="zip_path", help="Path to Edge extension .zip")
    parser.add_argument("--publish", action="store_true", help="Submit uploaded draft for Edge certification/publish")
    parser.add_argument("--notes", default="", help="Certification notes for Microsoft reviewers")
    parser.add_argument("--check-only", action="store_true", help="Verify Edge API v1.1 credentials only")
    parser.add_argument("--product-id", default=None, help="Override EDGE_PRODUCT_ID (Partner Center GUID)")
    parser.add_argument("--api-base", default=None, help="Override EDGE_API_BASE (for tests)")
    parser.add_argument("--poll-sec", type=float, default=5.0, help="Seconds between operation status polls")
    args = parser.parse_args(argv)

    base_url = (args.api_base or os.environ.get("EDGE_API_BASE") or EDGE_API_BASE).rstrip("/")
    product_id = (args.product_id or os.environ.get("EDGE_PRODUCT_ID", "")).strip()
    client_id = os.environ.get("EDGE_CLIENT_ID", "").strip()
    api_key = os.environ.get("EDGE_API_KEY", "").strip()

    missing = [
        name
        for name, val in [
            ("EDGE_PRODUCT_ID", product_id),
            ("EDGE_CLIENT_ID", client_id),
            ("EDGE_API_KEY", api_key),
        ]
        if not val
    ]
    if missing:
        print(f"ERROR: Missing required Edge Add-ons API variable(s): {', '.join(missing)}", file=sys.stderr)
        print("See publish/PUBLISHING.md for one-time Microsoft Edge Partner Center API v1.1 setup.", file=sys.stderr)
        return 2

    if args.check_only:
        res = check_credentials(base_url, client_id, api_key, product_id)
        print(json.dumps(res, indent=2))
        return 0

    if not args.zip_path:
        print("ERROR: --zip is required unless --check-only is set.", file=sys.stderr)
        return 2

    zip_file = pathlib.Path(args.zip_path)
    if not zip_file.is_file():
        print(f"ERROR: zip file not found: {zip_file}", file=sys.stderr)
        return 2

    print(f"Uploading {zip_file.name} to Edge product {product_id}...")
    upload_res = upload_package(
        base_url,
        client_id,
        api_key,
        product_id,
        zip_file,
        poll_sec=args.poll_sec,
    )
    print("Upload result:", json.dumps(upload_res))

    if args.publish:
        print(f"Submitting Edge draft for product {product_id}...")
        pub_res = publish_submission(
            base_url,
            client_id,
            api_key,
            product_id,
            notes=args.notes,
            poll_sec=args.poll_sec,
        )
        print("Publish result:", json.dumps(pub_res))
    else:
        print("Uploaded as Edge draft only (--publish not set).")

    return 0


if __name__ == "__main__":
    sys.exit(main())
