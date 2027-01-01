# Extension CI, Monitoring & Store Publishing Pipeline

This repo uses three GitHub Actions workflows with zero third-party publish actions (stdlib Python + Node only):

- **`.github/workflows/ci.yml`** - Runs on every PR and push to `master`: checks JS syntax (`node --check`), validates all 3 manifests/HTML/CSS/locales (`publish/build.py`), runs behavioral smoke tests (`publish/smoke_test.js`), and uploads downloadable Chrome, Edge, and Firefox `.zip` artifacts.
- **`.github/workflows/monitor.yml`** - Weekly scheduled check (Mondays 13:00 UTC) + manual dispatch: re-runs validation/smoke tests, checks live Chrome/Edge/Firefox store listings (`publish/check_stores.py`), and opens/updates a GitHub issue on failure.
- **`.github/workflows/publish.yml`** - Runs on version tags (`v*.*.*`) or manually from the **Actions** tab:
  - Validates that the tag matches `version` across all 3 manifests (`publish/manifest-{chrome,edge,firefox}.json`).
  - Creates (or updates) a GitHub Release with all 3 browser zips attached.
  - Uploads (and optionally publishes) the Chrome zip via **Chrome Web Store API v2** (`publish/publish_cws.py`).

## One-Time Chrome Web Store API v2 Setup (Service Account + GitHub OIDC)

Zero static secrets or refresh tokens are stored in GitHub. GitHub Actions authenticates to Google Cloud via **OIDC Workload Identity Federation** (`google-github-actions/auth@v2`) and mints a short-lived Bearer token scoped to `https://www.googleapis.com/auth/chromewebstore`.

Defaults configured in `publish/publish_cws.py` and `.github/workflows/publish.yml`:
- Publisher ID: `5205344e-c7ba-433c-a770-beaa131b98e0`
- Production Extension ID: `kcfmkpjpemonceecfpgamaahlkfpjhdk`
- Beta Extension ID: `dohfmmgobmpcdphilnikejmefkhbmmdp`
- GCP Project: `putnam-chrome-extensions` (`961198167511`)
- Service Account: `cws-publisher@putnam-chrome-extensions.iam.gserviceaccount.com`
- WIF Provider: `projects/961198167511/locations/global/workloadIdentityPools/github-actions/providers/github` (bound only to `chrisputnam9/chrome-google-keep-full-screen`)

One-time link in Chrome Web Store:
1. Open the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole/).
2. Go to **Account** -> **Service Account** (CWS allows 1 service account per publisher).
3. Add `cws-publisher@putnam-chrome-extensions.iam.gserviceaccount.com` and save.

Local CLI verification (using `gcloud` service account impersonation):
```bash
CHROME_ACCESS_TOKEN="$(gcloud auth print-access-token \
  --impersonate-service-account=cws-publisher@putnam-chrome-extensions.iam.gserviceaccount.com \
  --scopes=https://www.googleapis.com/auth/chromewebstore)" \
  python3 publish/publish_cws.py --check-only
```

(`publish_cws.py` also still accepts legacy `CHROME_CLIENT_ID` / `CHROME_CLIENT_SECRET` / `CHROME_REFRESH_TOKEN` env vars if `CHROME_ACCESS_TOKEN` is unset.)

## One-Time Microsoft Edge Add-ons API v1.1 Setup

`publish/publish_edge.py` uses Microsoft Edge Add-ons REST API v1.1 (stdlib Python only):

1. Open [Microsoft Partner Center - Publish API](https://partner.microsoft.com/en-us/dashboard/microsoftedge/publishapi).
2. Click **Create API credentials** -> copy **Client ID** and **API Key**.
3. Open your extension in Partner Center -> **Extension overview** -> copy **Product ID** (GUID).
4. Save the 3 GitHub Actions secrets:
   ```bash
   gh secret set EDGE_PRODUCT_ID --repo chrisputnam9/chrome-google-keep-full-screen
   gh secret set EDGE_CLIENT_ID --repo chrisputnam9/chrome-google-keep-full-screen
   gh secret set EDGE_API_KEY --repo chrisputnam9/chrome-google-keep-full-screen
   ```
5. Verify via **Actions -> Publish Extension -> Run workflow** with `target = check-only`, `stores = edge`.

## One-Time Firefox Add-ons (AMO API v5) Setup

`publish/publish_firefox.py` signs short-lived HS256 JWTs with Python stdlib only and defaults to Gecko ID `{587c2160-ca1c-4546-9bee-853e2b44c13d}`:

1. Open [Mozilla Add-ons Developer Hub - API Keys](https://addons.mozilla.org/en-US/developers/addon/api/key/).
2. Generate (or copy existing) **JWT issuer** (`user:...`) and **JWT secret**.
3. Save the 2 GitHub Actions secrets:
   ```bash
   gh secret set AMO_JWT_ISSUER --repo chrisputnam9/chrome-google-keep-full-screen
   gh secret set AMO_JWT_SECRET --repo chrisputnam9/chrome-google-keep-full-screen
   ```
4. Verify via **Actions -> Publish Extension -> Run workflow** with `target = check-only`, `stores = firefox`.

## How to Release a New Version

1. Bump `"version"` in `publish/manifest-chrome.json`, `publish/manifest-edge.json`, and `publish/manifest-firefox.json` (plus `README.md`) and merge to `master`.
2. Optional dry run: run **Actions -> Publish Extension -> Run workflow** with `target = beta` (prefixes `[BETA] ` onto titles automatically) or `target = draft` / `check-only` per store (`all`, `chrome`, `edge`, `firefox`).
3. Ship to GitHub Release + Chrome + Edge + Firefox in one tag:
   ```bash
   git checkout master && git pull
   git tag v1.5.2
   git push origin v1.5.2
   ```
   (Stores whose secrets are not yet configured are skipped cleanly with a notice.)
