#!/usr/bin/env python3
"""Validate manifests/assets and build store-ready Chrome, Edge, and Firefox zips."""

import argparse
import json
import pathlib
import re
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
REPO_NAME = "chrome-google-keep-full-screen"

TARGETS = [
    ("chrome", ROOT / "publish/manifest-chrome.json"),
    ("edge", ROOT / "publish/manifest-edge.json"),
    ("firefox", ROOT / "publish/manifest-firefox.json"),
]

INCLUDE_TOP = ["_locales", "images", "src", "LICENSE", "README.md", "SECURITY.md"]


def _manifest_referenced_files(mf: dict) -> list[str]:
    paths: list[str] = []
    for p in (mf.get("icons") or {}).values():
        paths.append(p)
    if mf.get("options_page"):
        paths.append(mf["options_page"])
    action = mf.get("action") or {}
    if action.get("default_popup"):
        paths.append(action["default_popup"])
    for p in (action.get("default_icon") or {}).values():
        paths.append(p)
    bg = mf.get("background") or {}
    if bg.get("service_worker"):
        paths.append(bg["service_worker"])
    for p in bg.get("scripts") or []:
        paths.append(p)
    for cs in mf.get("content_scripts") or []:
        for p in cs.get("js") or []:
            paths.append(p)
        for p in cs.get("css") or []:
            paths.append(p)
    return paths


def validate(expected_version: str | None = None) -> tuple[str, list[str]]:
    errors: list[str] = []
    versions: dict[str, str] = {}

    for browser, mf_path in TARGETS:
        if not mf_path.is_file():
            errors.append(f"{browser}: missing manifest {mf_path.relative_to(ROOT)}")
            continue
        try:
            mf = json.loads(mf_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            errors.append(f"{browser}: invalid JSON in {mf_path.name}: {exc}")
            continue

        ver = str(mf.get("version") or "").strip()
        if not re.match(r"^\d+\.\d+\.\d+(?:\.\d+)?$", ver):
            errors.append(f"{browser}: invalid version {ver!r}")
        versions[browser] = ver

        if mf.get("manifest_version") != 3:
            errors.append(f"{browser}: expected manifest_version 3, got {mf.get('manifest_version')!r}")

        for rel in _manifest_referenced_files(mf):
            if not (ROOT / rel).is_file():
                errors.append(f"{browser}: manifest references missing file {rel}")

    unique_versions = set(versions.values())
    if len(unique_versions) != 1:
        errors.append(f"manifest versions do not match across browsers: {versions}")
    version = next(iter(unique_versions), "")

    if expected_version and version and version != expected_version:
        errors.append(f"tag/expected version {expected_version!r} != manifest version {version!r}")

    for html_path in sorted((ROOT / "src").rglob("*.html")):
        rel = html_path.relative_to(ROOT).as_posix()
        text = html_path.read_text(encoding="utf-8")
        ids = re.findall(r'\bid="([^"]+)"', text)
        dupes = sorted({i for i in ids if ids.count(i) > 1})
        if dupes:
            errors.append(f"{rel}: duplicate HTML id(s): {dupes}")
        for attr_val in re.findall(r'(?:src|href)="(/[^"]+)"', text):
            target = attr_val.lstrip("/")
            if not (ROOT / target).is_file():
                errors.append(f"{rel}: missing local asset {attr_val}")

    for css_path in sorted((ROOT / "src").rglob("*.css")):
        rel = css_path.relative_to(ROOT).as_posix()
        css = css_path.read_text(encoding="utf-8")
        if css.count("{") != css.count("}"):
            errors.append(f"{rel}: unbalanced braces ({css.count('{')} open vs {css.count('}')} close)")

    locales_dir = ROOT / "_locales"
    if locales_dir.is_dir():
        en_file = locales_dir / "en" / "messages.json"
        if not en_file.is_file():
            errors.append("_locales: missing default _locales/en/messages.json")
        for msg_path in sorted(locales_dir.rglob("messages.json")):
            rel = msg_path.relative_to(ROOT).as_posix()
            try:
                msg_data = json.loads(msg_path.read_text(encoding="utf-8"))
                if not isinstance(msg_data, dict):
                    errors.append(f"{rel}: expected JSON object")
                else:
                    for key, val in msg_data.items():
                        if not isinstance(val, dict) or not isinstance(val.get("message"), str):
                            errors.append(f"{rel}: key {key!r} missing string 'message'")
            except json.JSONDecodeError as exc:
                errors.append(f"{rel}: invalid JSON: {exc}")

    return version, errors


def _iter_package_files():
    for name in INCLUDE_TOP:
        p = ROOT / name
        if p.is_file():
            yield p, name
        elif p.is_dir():
            for child in sorted(p.rglob("*")):
                rel_parts = child.relative_to(ROOT).parts
                if child.is_file() and not any(part.startswith(".") for part in rel_parts):
                    yield child, child.relative_to(ROOT).as_posix()


def _beta_locale_bytes(src_path: pathlib.Path) -> bytes:
    data = json.loads(src_path.read_text(encoding="utf-8"))
    for key in ("extName", "extShortName"):
        entry = data.get(key)
        if isinstance(entry, dict) and isinstance(entry.get("message"), str):
            msg = entry["message"]
            if not msg.startswith("[BETA] "):
                entry["message"] = f"[BETA] {msg}"
    return (json.dumps(data, ensure_ascii=False, indent="\t") + "\n").encode("utf-8")


def build_zips(out_dir: pathlib.Path, version: str, *, beta: bool = False) -> list[pathlib.Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    built: list[pathlib.Path] = []
    suffix = "-beta" if beta else ""

    for browser, mf_path in TARGETS:
        zip_path = out_dir / f"{REPO_NAME}-{version}-{browser}{suffix}.zip"
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.write(mf_path, "manifest.json")
            for src_path, arcname in _iter_package_files():
                if beta and arcname.startswith("_locales/") and arcname.endswith("/messages.json"):
                    zf.writestr(arcname, _beta_locale_bytes(src_path))
                else:
                    zf.write(src_path, arcname)

        with zipfile.ZipFile(zip_path, "r") as zf:
            names = set(zf.namelist())
            assert "manifest.json" in names, f"{zip_path.name}: missing manifest.json"
            assert not any(n.startswith((".git", "publish/", ".github/")) for n in names)
            packed_mf = json.loads(zf.read("manifest.json").decode("utf-8"))
            assert packed_mf["version"] == version
            if beta:
                en_msg = json.loads(zf.read("_locales/en/messages.json").decode("utf-8"))
                assert en_msg["extName"]["message"].startswith("[BETA] ")

        print(f"Built {zip_path} ({zip_path.stat().st_size} bytes, {len(names)} files)")
        built.append(zip_path)

    return built


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate and package extension zips.")
    parser.add_argument("--out-dir", default=str(ROOT / "dist"), help="Output directory for zips")
    parser.add_argument("--verify-only", action="store_true", help="Only validate; do not build zips")
    parser.add_argument("--beta", action="store_true", help="Prefix [BETA] onto localized extension titles")
    parser.add_argument("--expect-version", default=None, help="Fail if manifest version differs (e.g. 1.5.0)")
    args = parser.parse_args(argv)

    expected = args.expect_version.lstrip("v") if args.expect_version else None
    version, errors = validate(expected_version=expected)
    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    print(f"Validation passed (version {version}).")
    if not args.verify_only:
        build_zips(pathlib.Path(args.out_dir), version, beta=args.beta)
    return 0


if __name__ == "__main__":
    sys.exit(main())
