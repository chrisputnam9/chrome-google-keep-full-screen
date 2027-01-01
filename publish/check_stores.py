#!/usr/bin/env python3
"""Check public store listing health for Chrome, Edge, and Firefox (stdlib only)."""

import json
import pathlib
import sys
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent

STORES = [
    (
        "Chrome Web Store",
        "https://chromewebstore.google.com/detail/google-keep-full-screen-e/kcfmkpjpemonceecfpgamaahlkfpjhdk",
        "html",
    ),
    (
        "Edge Add-ons",
        "https://microsoftedge.microsoft.com/addons/detail/full-screen-editing-for-g/mfbggeknlmaadiommcbkidgofgkmdakf",
        "html",
    ),
    (
        "Firefox AMO",
        "https://addons.mozilla.org/api/v5/addons/addon/google-keep-full-screen-edit/",
        "amo_json",
    ),
]


def check_store(name: str, url: str, kind: str) -> tuple[bool, str]:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "gkfs-monitor/1.0 (+https://github.com/chrisputnam9/chrome-google-keep-full-screen)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            status = getattr(resp, "status", 200)
            body = resp.read().decode("utf-8", errors="replace")
            if status != 200:
                return False, f"HTTP {status}"
            if kind == "amo_json":
                data = json.loads(body)
                ver = (data.get("current_version") or {}).get("version", "?")
                avg = (data.get("ratings") or {}).get("average", "?")
                users = data.get("average_daily_users", "?")
                return True, f"HTTP 200 (v{ver}, rating={avg}, ADU={users})"
            return True, f"HTTP 200 ({len(body)} bytes)"
    except urllib.error.HTTPError as exc:
        return False, f"HTTP {exc.code}"
    except Exception as exc:
        return False, f"error: {exc}"


def main() -> int:
    mf_ver = json.loads((ROOT / "publish/manifest-chrome.json").read_text(encoding="utf-8"))["version"]
    print(f"Repo manifest version: {mf_ver}")
    warnings = 0
    for name, url, kind in STORES:
        ok, detail = check_store(name, url, kind)
        tag = "OK" if ok else "WARN"
        print(f"[{tag}] {name}: {detail}")
        if not ok:
            warnings += 1
    # Store HTTP checks are advisory (stores sometimes rate-limit GH Actions runners)
    return 0 if warnings < len(STORES) else 1


if __name__ == "__main__":
    sys.exit(main())
