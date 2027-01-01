#!/usr/bin/env node

/**
 * End-to-end real Chromium browser test for Full Screen Editing for Google Keep Notes.
 * Autoloads the unpacked extension via --load-extension (Chrome for Testing / Chromium)
 * and verifies MV3 service worker, popup, options, custom bg, tooltip, i18n, direct links,
 * full-height editing, tab title sync, ?fullscreen param, and live dev auto-reload.
 */

import assert from "node:assert";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PW_DIR = process.env.PLAYWRIGHT_DIR || path.join(os.homedir(), ".local/share/ext-test");
const SHOT_DIR = process.env.GKFS_SHOT_DIR || path.join(os.homedir(), ".cache/ai-box-scratch/keep-popup");
const { chromium } = require(path.join(PW_DIR, "node_modules/playwright-core"));

const KEEP_FIXTURE_HTML = `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8" />
	<title>Google Keep</title>
	<style>
		body { margin: 0; font-family: Roboto, Arial, sans-serif; background-color: rgb(255, 255, 255); height: 100vh; }
		.VIpgJd-TUo6Hb-xJ5Hnf.XKSfm-L9AdLc-AHe6Kc { display: none; position: fixed; inset: 0; background: #202124; z-index: 4000; }
		.IZ65Hb-TBnied { background: #fff; border: 1px solid #dadce0; box-shadow: 0 2px 8px rgba(0,0,0,0.2); }
		.IZ65Hb-r4nke-haAclf { padding: 16px 16px 8px; }
		.r4nke-YPqjbf { font-size: 20px; font-weight: 500; outline: none; }
		.IZ65Hb-qJTHM-haAclf { padding: 0 16px 16px; }
		.IZ65Hb-jfdpUb-fmcmS { padding: 8px 16px; font-size: 12px; color: #5f6368; text-align: right; }
		.IZ65Hb-yePe5c { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-top: 1px solid #e0e0e0; background: #fff; }
		.Q0hgme-LgbsSe { width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; border-radius: 50%; }
	</style>
</head>
<body>
	<div class="VIpgJd-TUo6Hb-xJ5Hnf.XKSfm-L9AdLc-AHe6Kc"></div>
	<div class="gkA7Yd-sKfxWe ma6Yeb-r8s4j-gkA7Yd"><div></div></div>
</body>
</html>`.replace('class="VIpgJd-TUo6Hb-xJ5Hnf.XKSfm-L9AdLc-AHe6Kc"', 'class="VIpgJd-TUo6Hb-xJ5Hnf XKSfm-L9AdLc-AHe6Kc"');

async function mountDirectLinkNote(page, titleText = "Grocery List") {
	// Matches live Dec 2026 Google Keep DOM:
	// - .IZ65Hb-yePe5c and .r4nke-YPqjbf are gone
	// - A HIDDEN rich-text formatting [role="toolbar"] sits INSIDE .IZ65Hb-s2gQvd (regression trap!)
	// - The real visible bottom bar is a sibling of .IZ65Hb-s2gQvd with multiple
	//   aria-haspopup="true" buttons BEFORE More, and title uses .IZ65Hb-r4nke-haAclf [role="textbox"].
	await page.evaluate((title) => {
		const container = document.createElement("div");
		container.className = "IZ65Hb-n0tgWb IZ65Hb-QQhtn";
		container.innerHTML = `
			<div class="IZ65Hb-TBnied">
				<div class="IZ65Hb-s2gQvd">
					<div class="IZ65Hb-r4nke-haAclf">
						<div role="textbox" contenteditable="true" style="font-size:20px;font-weight:500;">${title}</div>
					</div>
					<div class="IZ65Hb-qJTHM-haAclf">
						<div role="textbox" contenteditable="true">Organic apples and spinach</div>
					</div>
					<div class="IZ65Hb-jfdpUb-fmcmS">Edited Mar 27, 2022</div>
					<div role="toolbar" class="hidden-formatting-bar" style="display:none;">
						<div role="button" aria-label="Bold">B</div>
						<div role="button" aria-label="Italic">I</div>
					</div>
				</div>
				<div class="NEW-KEEP-BAR-2026" style="display:flex;align-items:center;justify-content:space-between;height:40px;padding:0 12px;border-top:1px solid #e0e0e0;background:#fff;">
					<div role="toolbar" style="display:flex;gap:8px;align-items:center;">
						<div role="button" aria-haspopup="true" aria-label="Background options" style="width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;">🎨</div>
						<div role="button" aria-haspopup="true" aria-label="Remind me" style="width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;">🔔</div>
						<div role="button" aria-label="Collaborator" style="width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;">👤</div>
						<div role="button" aria-label="Add image" style="width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;">🖼</div>
						<div role="button" aria-label="Archive" style="width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;">📥</div>
						<div role="button" aria-haspopup="true" aria-label="More" style="width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;">⋮</div>
					</div>
					<div role="button">Close</div>
				</div>
			</div>
		`;
		document.body.appendChild(container);
	}, titleText);
}

async function launchWithExtension(extDir, userDataDir) {
	const context = await chromium.launchPersistentContext(userDataDir, {
		headless: false,
		args: [
			"--headless=new",
			`--disable-extensions-except=${extDir}`,
			`--load-extension=${extDir}`,
			"--no-sandbox",
		],
		viewport: { width: 1280, height: 800 },
	});

	let [sw] = context.serviceWorkers();
	if (!sw) {
		sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
	}
	const extId = new URL(sw.url()).host;
	return { context, sw, extId };
}

async function runMainTests() {
	fs.mkdirSync(SHOT_DIR, { recursive: true });
	const extDir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-e2e-ext-"));
	const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-e2e-prof-"));

	execFileSync("python3", [
		path.join(ROOT, "publish/dev_reload.py"),
		"--once",
		"--no-reloader",
		"--out",
		extDir,
	]);

	const { context, sw, extId } = await launchWithExtension(extDir, profileDir);
	const consoleErrors = [];

	try {
		console.log(`Loaded unpacked extension in Chromium: chrome-extension://${extId}/`);

		// 1. Test real Popup page (incl. dynamic chrome.commands shortcut + chrome://extensions/shortcuts link)
		const popupPage = await context.newPage();
		await popupPage.setViewportSize({ width: 340, height: 350 });
		popupPage.on("pageerror", (e) => consoleErrors.push(`popup: ${e.message}`));
		await popupPage.goto(`chrome-extension://${extId}/src/popup/index.html`, { waitUntil: "domcontentloaded" });
		await popupPage.waitForTimeout(200);

		const h1Text = (await popupPage.locator("h1").textContent()).trim();
		assert.strictEqual(h1Text, "Full Screen Editing for Google Keep Notes", `Unexpected popup heading: ${h1Text}`);
		assert.strictEqual(await popupPage.locator("#toggle-fullscreen").isChecked(), true);
		assert.strictEqual((await popupPage.locator("#toggle-status").textContent()).trim(), "On");
		assert.strictEqual(await popupPage.locator("a.btn-primary").getAttribute("href"), "https://keep.google.com/");
		const popupShortcut = (await popupPage.locator("#shortcut-hint").textContent()).trim();
		assert.ok(popupShortcut.length > 0, "Popup must show live shortcut or 'Not set'");
		const shortcutTabPromise = context.waitForEvent("page", { timeout: 5000 });
		await popupPage.click("#btn-shortcuts");
		const shortcutTab = await shortcutTabPromise;
		await shortcutTab.waitForTimeout(200);
		assert.ok(
			shortcutTab.url().startsWith("chrome://extensions/shortcuts"),
			`Expected chrome://extensions/shortcuts tab, got ${shortcutTab.url()}`
		);
		await shortcutTab.close();
		await popupPage.screenshot({ path: path.join(SHOT_DIR, "shot-popup.png") });
		console.log(`  [OK] Popup renders (${popupShortcut}), shortcut button opens chrome://extensions/shortcuts`);

		// 2. Open Keep page first so we can verify EVERY Option live on the Keep tab!
		await context.route("https://keep.google.com/**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "text/html; charset=utf-8",
				body: KEEP_FIXTURE_HTML,
			});
		});

		const keepPage = await context.newPage();
		keepPage.on("pageerror", (e) => consoleErrors.push(`keep: ${e.message}`));
		await keepPage.goto("https://keep.google.com/#LIST/test123", { waitUntil: "load" });
		await keepPage.waitForTimeout(150);

		await mountDirectLinkNote(keepPage, "Grocery List");
		await keepPage.waitForSelector(".gkfs-toggle", { timeout: 5000 });

		const state = await keepPage.evaluate(() => {
			const btn = document.querySelector(".gkfs-toggle");
			const edited = document.querySelector(".IZ65Hb-jfdpUb-fmcmS");
			const bar = document.querySelector(".gkfs-toolbar");
			const btnRect = btn ? btn.getBoundingClientRect() : null;
			const nextSiblingLabel =
				btn && btn.nextElementSibling ? btn.nextElementSibling.getAttribute("aria-label") : null;
			return {
				fullscreen: document.body.classList.contains("gkfs-fullscreen"),
				hasOpenNote: document.body.classList.contains("gkfs-has-open-note"),
				title: document.title,
				btnTooltip: btn ? btn.getAttribute("data-tooltip") : null,
				btnNativeTitle: btn ? btn.getAttribute("title") : null,
				btnWidth: btnRect ? Math.round(btnRect.width) : 0,
				btnHeight: btnRect ? Math.round(btnRect.height) : 0,
				nextSiblingLabel,
				barTagged: Boolean(bar && bar.classList.contains("NEW-KEEP-BAR-2026")),
				barPosition: bar ? getComputedStyle(bar).position : null,
				editedDisplay: edited ? getComputedStyle(edited).display : null,
			};
		});
		assert.strictEqual(state.fullscreen, true, "Direct-link note should open fullscreen");
		assert.strictEqual(state.hasOpenNote, true);
		assert.strictEqual(state.title, "Grocery List - Google Keep");
		assert.strictEqual(state.btnTooltip, "Full-screen Toggle");
		assert.strictEqual(state.btnNativeTitle, null, "Native OS title attribute must be absent (#18)");
		assert.strictEqual(state.btnWidth, 32, "Toggle button must stay 32px wide without Closure classes");
		assert.strictEqual(state.btnHeight, 32, "Toggle button must stay 32px tall without Closure classes");
		assert.strictEqual(
			state.nextSiblingLabel,
			"More",
			`Toggle icon must sit immediately before More button, got ${state.nextSiblingLabel}`
		);
		assert.strictEqual(state.barTagged, true, "Bottom bar without .IZ65Hb-yePe5c must be tagged .gkfs-toolbar");
		assert.strictEqual(state.barPosition, "absolute", "Tagged .gkfs-toolbar must pin to bottom in fullscreen");
		assert.notStrictEqual(state.editedDisplay, "none", "Edited timestamp must be visible (#49)");

		await keepPage.locator(".gkfs-toggle").hover();
		await keepPage.waitForTimeout(300);
		await keepPage.screenshot({ path: path.join(SHOT_DIR, "shot-keep-fullscreen.png") });
		console.log("  [OK] Toggle icon sits right before More, tooltip (#18), Edited date (#49), Tab title");

		// 3. Exhaustively test EVERY Option on Options page -> live Keep tab!
		const optPage = await context.newPage();
		optPage.on("pageerror", (e) => consoleErrors.push(`options: ${e.message}`));
		await optPage.goto(`chrome-extension://${extId}/src/options/index.html`, { waitUntil: "domcontentloaded" });
		await optPage.waitForTimeout(200);

		assert.strictEqual(await optPage.locator("#note_tab_title").isChecked(), true);
		const optShortcut = (await optPage.locator("#shortcut_display").textContent()).trim();
		assert.ok(optShortcut.length > 0, "Options page must display live shortcut or 'Not set'");
		const optShortcutTabPromise = context.waitForEvent("page", { timeout: 5000 });
		await optPage.click("#shortcut_configure_btn");
		const optShortcutTab = await optShortcutTabPromise;
		await optShortcutTab.waitForTimeout(200);
		assert.ok(optShortcutTab.url().startsWith("chrome://extensions/shortcuts"));
		await optShortcutTab.close();

		// Set ALL numeric, checkbox, and custom_bg_url options at once and save
		await optPage.fill("#note_size", "80");
		await optPage.fill("#note_padding_horizontal", "12");
		await optPage.fill("#note_padding_vertical", "6");
		await optPage.fill("#backdrop_opacity", "40");
		await optPage.fill("#note_menu_opacity", "25");
		await optPage.uncheck("#note_tab_title");
		await optPage.fill("#custom_bg_url", "https://images.unsplash.com/photo-1506744038136-46273834b3fb");
		assert.ok(
			(await optPage.locator(".gkfs-options-unsaved-changes").count()) >= 5,
			"Unsaved inputs should highlight before saving"
		);
		await optPage.click('input[type="submit"]');
		await optPage.waitForTimeout(250);
		assert.strictEqual(
			await optPage.locator(".gkfs-options-unsaved-changes").count(),
			0,
			"Unsaved highlight must clear on Save"
		);
		await optPage.screenshot({ path: path.join(SHOT_DIR, "shot-options.png") });

		// Verify EVERY option took effect live on keepPage!
		const optApplied = await keepPage.evaluate(() => {
			const note = document.querySelector(".IZ65Hb-TBnied");
			const content = document.querySelector(".IZ65Hb-s2gQvd");
			const backdrop = document.querySelector(".VIpgJd-TUo6Hb-xJ5Hnf.XKSfm-L9AdLc-AHe6Kc");
			const moreBtn = document.querySelector('[role="button"][aria-label="More"]');
			const edited = document.querySelector(".IZ65Hb-jfdpUb-fmcmS");
			const csContent = getComputedStyle(content);
			return {
				customSizeClass: document.body.classList.contains("gkfs-fullscreen-custom-size"),
				customBgClass: document.body.classList.contains("gkfs-has-custom-bg"),
				noteWidth: Math.round(note.getBoundingClientRect().width),
				noteHeight: Math.round(note.getBoundingClientRect().height),
				padLeft: parseFloat(csContent.paddingLeft),
				padTop: parseFloat(csContent.paddingTop),
				backdropOpacity: parseFloat(getComputedStyle(backdrop).opacity),
				backdropImage: getComputedStyle(backdrop).backgroundImage,
				moreOpacity: parseFloat(getComputedStyle(moreBtn).opacity),
				editedOpacity: parseFloat(getComputedStyle(edited).opacity),
				title: document.title,
			};
		});
		assert.strictEqual(optApplied.customSizeClass, true, "note_size=80 must set gkfs-fullscreen-custom-size");
		assert.ok(optApplied.noteWidth < 1100 && optApplied.noteHeight < 700, `Expected 80% size, got ${optApplied.noteWidth}x${optApplied.noteHeight}`);
		assert.ok(optApplied.padLeft > 80, `Expected horizontal padding >80px, got ${optApplied.padLeft}`);
		assert.ok(optApplied.padTop > 30, `Expected vertical padding >30px, got ${optApplied.padTop}`);
		assert.ok(Math.abs(optApplied.backdropOpacity - 0.4) < 0.02, `Expected backdrop opacity 0.4, got ${optApplied.backdropOpacity}`);
		assert.ok(optApplied.backdropImage.includes("unsplash.com"), "Custom HTTPS backdrop image must apply on Keep tab");
		assert.ok(Math.abs(optApplied.moreOpacity - 0.25) < 0.02, `Expected button opacity 0.25, got ${optApplied.moreOpacity}`);
		assert.ok(Math.abs(optApplied.editedOpacity - 0.25) < 0.02, `Expected edited date opacity 0.25, got ${optApplied.editedOpacity}`);
		assert.strictEqual(optApplied.title, "Google Keep", "Unchecking note_tab_title must restore 'Google Keep' title");

		// Hovering a toolbar button must restore opacity to 1
		await keepPage.locator('[role="button"][aria-label="More"]').hover();
		await keepPage.waitForTimeout(100);
		const hoverOpacity = await keepPage.evaluate(() =>
			parseFloat(getComputedStyle(document.querySelector('[role="button"][aria-label="More"]')).opacity)
		);
		assert.ok(Math.abs(hoverOpacity - 1) < 0.02, `Expected button hover opacity 1, got ${hoverOpacity}`);
		console.log("  [OK] ALL 7 Options verified live on Keep tab (size, H/V pad, backdrop, button opacity+hover, tab title, URL bg)");

		// Verify local image upload (#48) + Clear preserves all other options!
		const tmpPng = path.join(os.tmpdir(), "gkfs-test-bg.png");
		const png1x1 = Buffer.from(
			"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
			"base64"
		);
		fs.writeFileSync(tmpPng, png1x1);
		await optPage.setInputFiles("#custom_bg_file", tmpPng);
		await optPage.waitForTimeout(350);
		fs.rmSync(tmpPng, { force: true });

		const uploadedBg = await keepPage.evaluate(() => ({
			hasBg: document.body.classList.contains("gkfs-has-custom-bg"),
			img: getComputedStyle(document.querySelector(".VIpgJd-TUo6Hb-xJ5Hnf.XKSfm-L9AdLc-AHe6Kc")).backgroundImage,
		}));
		assert.strictEqual(uploadedBg.hasBg, true, "Local PNG upload must apply gkfs-has-custom-bg on Keep tab");
		assert.ok(uploadedBg.img.includes("data:image/jpeg;base64,"), "Local upload must compress and apply data:image");

		// Click Clear and verify ONLY bg clears while note_size=80 stays intact!
		await optPage.click("#custom_bg_clear_btn");
		await optPage.waitForTimeout(250);
		const afterClear = await keepPage.evaluate(() => ({
			hasBg: document.body.classList.contains("gkfs-has-custom-bg"),
			customSize: document.body.classList.contains("gkfs-fullscreen-custom-size"),
		}));
		assert.strictEqual(afterClear.hasBg, false, "Clear must remove custom background");
		assert.strictEqual(afterClear.customSize, true, "Clear must NOT wipe out other saved options");

		// Click Reset to Defaults and verify every option restores cleanly
		await optPage.click('input[type="reset"]');
		await optPage.waitForTimeout(300);
		const afterReset = await keepPage.evaluate(() => ({
			customSize: document.body.classList.contains("gkfs-fullscreen-custom-size"),
			hasBg: document.body.classList.contains("gkfs-has-custom-bg"),
			title: document.title,
			backdropOpacity: parseFloat(
				getComputedStyle(document.querySelector(".VIpgJd-TUo6Hb-xJ5Hnf.XKSfm-L9AdLc-AHe6Kc")).opacity
			),
		}));
		assert.strictEqual(afterReset.customSize, false, "Reset must restore note_size=100");
		assert.strictEqual(afterReset.hasBg, false, "Reset must clear custom bg");
		assert.strictEqual(afterReset.title, "Grocery List - Google Keep", "Reset must restore note_tab_title=true");
		assert.ok(Math.abs(afterReset.backdropOpacity - 0.75) < 0.02, `Reset must restore backdrop_opacity=0.75, got ${afterReset.backdropOpacity}`);
		console.log("  [OK] Local PNG upload, Clear (preserving other options), and Reset to Defaults verified");

		// Verify service worker keyboard shortcut command handler toggles fullscreen live
		await sw.evaluate(async () => {
			const tabs = await chrome.tabs.query({ url: "https://keep.google.com/*" });
			for (const t of tabs) {
				await chrome.tabs.sendMessage(t.id, { command: "toggle-fullscreen" });
			}
		});
		await keepPage.waitForTimeout(200);
		assert.strictEqual(
			await keepPage.evaluate(() => document.body.classList.contains("gkfs-fullscreen")),
			false,
			"toggle-fullscreen command must turn fullscreen off"
		);
		await sw.evaluate(async () => {
			const tabs = await chrome.tabs.query({ url: "https://keep.google.com/*" });
			for (const t of tabs) {
				await chrome.tabs.sendMessage(t.id, { command: "toggle-fullscreen" });
			}
		});
		await keepPage.waitForTimeout(200);
		assert.strictEqual(
			await keepPage.evaluate(() => document.body.classList.contains("gkfs-fullscreen")),
			true,
			"Second toggle-fullscreen command must restore fullscreen"
		);
		console.log("  [OK] Keyboard shortcut command handler verified end-to-end");

		// Verify full-height click below note focuses editor (#50)
		const box = await keepPage.locator(".IZ65Hb-s2gQvd").boundingBox();
		assert.ok(box && box.height > 400, "Note content container should span fullscreen height");
		await keepPage.mouse.click(box.x + box.width / 2, box.y + box.height - 60);
		const editorFocused = await keepPage.evaluate(() => {
			const ed = document.querySelector('.IZ65Hb-qJTHM-haAclf [contenteditable="true"]');
			return document.activeElement === ed;
		});
		assert.strictEqual(editorFocused, true, "Clicking empty space below note text must focus editor (#50)");
		console.log("  [OK] Full-height click below text focuses editor (#50)");

		// Verify LIVE Popup -> Keep tab toggle sync!
		await popupPage.click('label[for="toggle-fullscreen"]');
		await keepPage.waitForTimeout(250);
		assert.strictEqual(
			await keepPage.evaluate(() => document.body.classList.contains("gkfs-fullscreen")),
			false,
			"Toggling off in Popup must turn off fullscreen on live Keep tab"
		);
		await popupPage.click('label[for="toggle-fullscreen"]');
		await keepPage.waitForTimeout(250);
		assert.strictEqual(
			await keepPage.evaluate(() => document.body.classList.contains("gkfs-fullscreen")),
			true,
			"Toggling back on in Popup must restore fullscreen on live Keep tab"
		);
		console.log("  [OK] Live Popup <-> Keep tab storage sync verified");

		// Verify closing note restores "Google Keep" tab title
		await keepPage.bringToFront();
		await keepPage.evaluate(() => {
			document.querySelector(".IZ65Hb-n0tgWb").classList.remove("IZ65Hb-QQhtn");
		});
		await keepPage.waitForTimeout(200);
		assert.strictEqual(await keepPage.title(), "Google Keep");
		console.log("  [OK] Closing note restores browser tab title");

		// Verify ?fullscreen=0 URL param override (#16)
		const paramPage = await context.newPage();
		await paramPage.goto("https://keep.google.com/?fullscreen=0#LIST/abc", { waitUntil: "load" });
		await mountDirectLinkNote(paramPage, "Not Fullscreen");
		await paramPage.waitForSelector(".gkfs-toggle", { timeout: 5000 });
		assert.strictEqual(
			await paramPage.evaluate(() => document.body.classList.contains("gkfs-fullscreen")),
			false,
			"?fullscreen=0 should override stored fullscreen=true (#16)"
		);
		console.log("  [OK] ?fullscreen=0 URL parameter override verified (#16)");

		assert.deepStrictEqual(consoleErrors, [], `Unexpected page errors: ${consoleErrors.join("; ")}`);
	} finally {
		await context.close();
		fs.rmSync(extDir, { recursive: true, force: true });
		fs.rmSync(profileDir, { recursive: true, force: true });
	}
}

async function runAutoReloadTest() {
	const devDir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-e2e-reload-"));
	const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-e2e-reload-prof-"));
	const port = 35739;

	let currentToken = "token-1";
	let hits = 0;
	const tokenServer = http.createServer((_req, res) => {
		hits++;
		res.writeHead(200, {
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "no-store",
			"Access-Control-Allow-Origin": "*",
		});
		res.end(currentToken + "\n");
	});
	await new Promise((resolve) => tokenServer.listen(port, "127.0.0.1", resolve));

	execFileSync("python3", [
		path.join(ROOT, "publish/dev_reload.py"),
		"--once",
		"--port",
		String(port),
		"--out",
		devDir,
	]);

	const { context, sw } = await launchWithExtension(devDir, profileDir);
	try {
		const reloaded = new Promise((resolve, reject) => {
			const timer = setTimeout(
				() => reject(new Error(`Timed out waiting for dev auto-reload (tokenServer hits=${hits})`)),
				8000
			);
			const done = (why) => {
				clearTimeout(timer);
				resolve(why);
			};
			sw.once("close", () => done("sw-closed"));
			context.once("serviceworker", () => done("new-sw"));
		});

		await new Promise((r) => setTimeout(r, 1500));
		currentToken = "token-2";

		const why = await reloaded;
		assert.ok(hits >= 2, `Expected >=2 token polls, got ${hits}`);
		console.log(`  [OK] Dev auto-reloader triggered real chrome.runtime.reload() (${why}, polls=${hits}) (#28)`);
	} finally {
		await context.close();
		await new Promise((resolve) => tokenServer.close(resolve));
		fs.rmSync(devDir, { recursive: true, force: true });
		fs.rmSync(profileDir, { recursive: true, force: true });
	}
}

await runMainTests();
await runAutoReloadTest();
console.log("ALL REAL CHROMIUM E2E TESTS PASSED!");
