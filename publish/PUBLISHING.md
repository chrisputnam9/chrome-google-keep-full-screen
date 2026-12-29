# Extension CI, Monitoring & Store Publishing Pipeline

This repo uses three GitHub Actions workflows with zero third-party publish actions (stdlib Python + Node only):

- **`.github/workflows/ci.yml`** - Runs on every PR and push to `master`: checks JS syntax (`node --check`), validates all 3 manifests/HTML/CSS/locales (`publish/build.py`), runs behavioral smoke tests (`publish/smoke_test.js`), and uploads downloadable Chrome, Edge, and Firefox `.zip` artifacts.
- **`.github/workflows/monitor.yml`** - Weekly scheduled check (Mondays 13:00 UTC) + manual dispatch: re-runs validation/smoke tests, checks live Chrome/Edge/Firefox store listings (`publish/check_stores.py`), and opens/updates a GitHub issue on failure.
- **`.github/workflows/publish.yml`** - Runs on version tags (`v*.*.*`) or manually from the **Actions** tab:
  - Validates that the tag matches `version` across all 3 manifests (`publish/manifest-{chrome,edge,firefox}.json`).
  - Creates (or updates) a GitHub Release with all 3 browser zips attached.
  - Uploads (and optionally publishes) the Chrome zip via **Chrome Web Store API v2** (`publish/publish_cws.py`).

## One-Time Chrome Web Store API v2 Setup

Your Publisher ID and Extension IDs are already defaulted in `publish/publish_cws.py`:
- Publisher ID: `5205344e-c7ba-433c-a770-beaa131b98e0` (override with `CHROME_PUBLISHER_ID` if ever changed)
- Production Extension ID: `kcfmkpjpemonceecfpgamaahlkfpjhdk`
- Beta Extension ID: `dohfmmgobmpcdphilnikejmefkhbmmdp`

You only need **3 GitHub Actions OAuth secrets**:

1. **Enable the API in Google Cloud Console:**
   - Open [Google Cloud Console](https://console.cloud.google.com/) and select/create a personal project.
   - Enable **Chrome Web Store API**.
   - Under **OAuth consent screen**, set Publishing status to **In production** (if left in Testing, Google expires refresh tokens after 7 days).
   - Under **Credentials**, create an **OAuth client ID** (Application type: **Web application**) and add `https://developers.google.com/oauthplayground` as an Authorized redirect URI.
   - Copy the **Client ID** and **Client Secret**.
2. **Generate a Refresh Token:**
   - Open [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/).
   - Click the gear icon (top right), check **Use your own OAuth credentials**, and enter your Client ID and Client Secret.
   - Enter scope `https://www.googleapis.com/auth/chromewebstore`, click **Authorize APIs**, and sign in with the Google account that owns the Chrome Web Store listing.
   - Click **Exchange authorization code for tokens** and copy the **Refresh token**.
3. **Save the 3 secrets to GitHub** (Settings -> Secrets and variables -> Actions, or via CLI):
   ```bash
   gh secret set CHROME_CLIENT_ID --repo chrisputnam9/chrome-google-keep-full-screen
   gh secret set CHROME_CLIENT_SECRET --repo chrisputnam9/chrome-google-keep-full-screen
   gh secret set CHROME_REFRESH_TOKEN --repo chrisputnam9/chrome-google-keep-full-screen
   ```

## How to Release a New Version

1. Bump `"version"` in `publish/manifest-chrome.json`, `publish/manifest-edge.json`, and `publish/manifest-firefox.json` (plus `README.md`) and merge to `master`.
2. Optional dry run: run **Actions -> Publish Extension -> Run workflow** with `target = draft` (uploads to CWS without submitting for review) or `target = beta`.
3. Ship:
   ```bash
   git checkout master && git pull
   git tag v1.5.0
   git push origin v1.5.0
   ```
   This builds all 3 zips, publishes the GitHub Release, and uploads + submits the Chrome package to Chrome Web Store.
4. Grab the Edge and Firefox zips from the GitHub Release page (or Actions artifacts) to upload to Edge Add-ons and Firefox AMO.
