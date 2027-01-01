# Full Screen Editing for Google Keep Notes - Browser Extension

[![Google Keep Full Screen Demo Screen Recording](https://raw.githubusercontent.com/chrisputnam9/chrome-google-keep-full-screen/master/publish/images/demo_thumbnail_with_button.png)](https://www.youtube.com/watch?v=xyapRE7d3lw)

## Latest Version: 1.5.1

- Allows Google Keep editing to use the full browser window.
- Allows toggling full screen on and off by clicking on an icon added on the notes.
- Remembers full screen status across sessions
- Supports Dark Mode
- Works with non-English language settings
- Options page to customize behavior (width, padding, background)
- Customizable keyboard shortcut with live status & one-click link to browser shortcuts in both Popup and Options
- 🆕 Resilient note toolbar & title detection for updated Google Keep DOM
- 🆕 Toolbar icon popup to toggle full-screen editing, jump to `keep.google.com`, and open Options / Help
- 🆕 Option to show the open note's title in the browser tab title
- 🆕 Optional custom background image (HTTPS URL or local upload) behind the note in Options
- 🆕 Localized UI & metadata (`_locales` i18n: English, Spanish, French, German, Portuguese, Russian, Japanese, Simplified Chinese)
- 🆕 Material-style tooltip matching Google Keep's native toolbar buttons
- 🆕 Restored note "Edited ..." timestamp visibility and full-height clickable text area in full-screen mode
- 🆕 Improved reliability for direct note links (`#LIST/...`, `#NOTE/...`) and `?fullscreen` URL parameter support
- Options allow fading out extra note items (menu, labels, etc) for even more distraction-free work and focus on the note content
- 🆕 Options allow customizing horizontal and vertical padding separately
- 🆕 Improved padding styling that works with labels, previews, etc.
- 🆕 Icons to help identify options

## Warnings & Important Notes

1.  **Use this extension at your own risk.** It shouldn't cause problems, but I can't make any guarantees. It's wise to keep critical notes [backed up](https://support.google.com/keep/answer/10017039?hl=en).
2.  **This extension only works with the website version** of Google Keep (ie. https://keep.google.com) - it won't work with the "app" version (the one you might install and launch from your app menu -ie. for offline use).
3.  Click the extension's toolbar icon to open a quick popup where you can toggle full-screen editing, jump to `keep.google.com`, or open Options and Help.

## Help

### Installation

The simplest method is to install from the extension or add-on page for your browser:

- [Install in Chrome](https://chrome.google.com/webstore/detail/kcfmkpjpemonceecfpgamaahlkfpjhdk)
- [Install in Edge](https://microsoftedge.microsoft.com/addons/detail/google-keep-full-screen/mfbggeknlmaadiommcbkidgofgkmdakf)
- [Install in Firefox](https://addons.mozilla.org/en-US/firefox/addon/google-keep-full-screen-edit/)

#### Manual Installation for Development (Sideloading & Live Reload)

This is useful if you want to change the extension or use it as an example to create your own.

- **Auto-reloading dev build:** run `python3 publish/dev_reload.py --out /tmp/keep-ext-dev`, then load `/tmp/keep-ext-dev` unpacked in `chrome://extensions`. Saving any file under `src/`, `_locales/`, `images/`, or `publish/manifest-chrome.json` automatically reloads the extension and refreshes open Google Keep tabs (dev-only reloader is never bundled into release zips).
- **Real Chromium E2E test:** `node publish/e2e_test.mjs` (uses Playwright Chromium `--load-extension` to verify popup, options, custom background, tooltip, direct links, tab title, `?fullscreen`, and dev auto-reload).
- [Sideload in Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
- [Sideload in Firefox](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Your_first_WebExtension#installing)
- [Sideload in Edge](https://docs.microsoft.com/en-us/microsoft-edge/extensions-chromium/getting-started/extension-sideloading)

### General Use

- Full-screen is enabled by default when you first install the extension.
- Use the full-screen icon at the bottom of the note to toggle full-screen on and off as needed.
- Alternatively, use the keyboard shortcut, which you can customize at "chrome://extensions/shortcuts"
- Your selection will be remembered between notes and sessions.
- Open the extension options (from a note menu, Keep menu, extension icon menu or extension page) to customize behavior.

### Like the Extension?

Please rate or review it to help others find it!

- [Reviews for Chrome](https://chromewebstore.google.com/detail/google-keep-full-screen-e/kcfmkpjpemonceecfpgamaahlkfpjhdk/reviews)
- [Reviews for Edge](https://microsoftedge.microsoft.com/addons/detail/google-keep-full-screen/mfbggeknlmaadiommcbkidgofgkmdakf)
- [Reviews for Firefox](https://addons.mozilla.org/en-US/firefox/addon/google-keep-full-screen-edit/)

### Issues & Contributions

Found a bug? Have a suggestion?

[Submit it here](https://github.com/chrisputnam9/chrome-google-keep-full-screen/issues)

Thanks to all who have contributed reviews, suggestions, bug reports, etc. Special thanks to
[@MartinLichtblau](https://github.com/MartinLichtblau),
[@tbrodbeck](https://github.com/tbrodbeck),
[@JnLlnd](https://github.com/JnLlnd),
[@dylankenneally](https://github.com/dylankenneally),
[@Paliec](https://github.com/Palivec),
[@macdonaldster](https://github.com/macdonaldster),
[@kellerbeing](https://github.com/kellerbeing),
[@Palivec](https://github.com/Palivec)

Developer sustenance funding ($ support) is welcome

- [Ko-fi](https://ko-fi.com/chrisputnam9)
- [Github Sponsor](https://github.com/sponsors/chrisputnam9)
