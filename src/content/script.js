/* global chrome */
const main = {
	SELECTOR_CREATED_NOTES_GROUP_CONTAINER:
		".gkA7Yd-sKfxWe.ma6Yeb-r8s4j-gkA7Yd>div",
	SELECTOR_NOTE_CONTAINER: ".IZ65Hb-n0tgWb",
	SELECTOR_OPEN_NOTE_CONTAINER: "", // dynamic
	SELECTOR_OPEN_NOTE: "", // dynamic
	SELECTOR_OPEN_NOTE_TOOLBAR: ".IZ65Hb-yePe5c",
	SELECTOR_NOTE_TITLE: ".IZ65Hb-r4nke-haAclf .r4nke-YPqjbf",
	SELECTOR_NOTE_CONTENT: ".IZ65Hb-s2gQvd",
	SELECTOR_NOTE_BODY_WRAPPER: ".IZ65Hb-qJTHM-haAclf",
	SELECTOR_NOTE_MENU: ".VIpgJd-xl07Ob.VIpgJd-xl07Ob-BvBYQ",

	fullscreen: true, // Default - full screen enabled
	noteTabTitle: true, // Default - show open note title in browser tab
	originalTitle: "",
	note: null,
	openNoteEl: null,

	elBody: null,
	elContainer: null,

	observerMenu: null,
	observerBody: null,
	observerNewNotes: null,
	observerNoteChanges: null,
	observerNoteTitle: null,
	pendingCheckRaf: null,

	init: async function () {
		main.SELECTOR_OPEN_NOTE_CONTAINER =
			main.SELECTOR_NOTE_CONTAINER + ".IZ65Hb-QQhtn";
		main.SELECTOR_OPEN_NOTE =
			main.SELECTOR_OPEN_NOTE_CONTAINER + " .IZ65Hb-TBnied";

		main.elBody = document.querySelector("body");
		main.originalTitle = document.title || "Google Keep";

		main.observerMenu = new MutationObserver(main.maybeInitMenu);
		main.observerNoteChanges = new MutationObserver(main.scheduleNoteCheck);
		main.observerNewNotes = new MutationObserver(main.scheduleNoteCheck);
		main.observerBody = new MutationObserver(main.scheduleNoteCheck);
		main.observerNoteTitle = new MutationObserver(main.updateTabTitle);

		// Load stored settings & options before applying fullscreen to any open note
		const storage = await promise_chrome_storage_sync_get([
			"settings",
			"options",
		]);

		if (
			storage &&
			"settings" in storage &&
			storage.settings &&
			"fullscreen" in storage.settings
		) {
			main.fullscreen = Boolean(storage.settings.fullscreen);
		}

		if (
			storage &&
			"options" in storage &&
			storage.options &&
			"note_tab_title" in storage.options
		) {
			main.noteTabTitle = Boolean(storage.options.note_tab_title);
		}

		// Optional URL param override (?fullscreen or ?fullscreen=0/false)
		const urlOverride = main.getFullscreenUrlOverride();
		if (urlOverride !== null) {
			main.fullscreen = urlOverride;
		}

		main.checkForDarkMode();
		main.initNoteObservers();
		main.checkForOpenNote();
		main.maybeInitMenu();

		// Observe body for menus and dynamically mounted note dialogs (e.g. direct #LIST/#NOTE links)
		main.initMenuObservers();
		main.observerBody.observe(main.elBody, {
			childList: true,
			subtree: true,
		});

		// Observe note group container for added/removed children if present
		const elCreatedNotesGroupContainer = document.querySelector(
			main.SELECTOR_CREATED_NOTES_GROUP_CONTAINER
		);
		if (elCreatedNotesGroupContainer) {
			main.observerNewNotes.observe(elCreatedNotesGroupContainer, {
				childList: true,
			});
		}

		// Listen for navigation changes (forward/back, direct hash links)
		window.addEventListener("popstate", main.scheduleNoteCheck);
		window.addEventListener("hashchange", main.scheduleNoteCheck);

		// Listen for child change in head (eg. script swap for normal/dark mode)
		const elHead = document.querySelector("head");
		if (elHead) {
			new MutationObserver(main.checkForDarkMode).observe(elHead, {
				childList: true,
			});
		}

		// Listen for storage updates (toolbar popup toggle, options changes, other tabs)
		chrome.storage.onChanged.addListener(function (changes, area) {
			if (area !== "sync") {
				return;
			}
			if (
				"settings" in changes &&
				changes.settings.newValue &&
				"fullscreen" in changes.settings.newValue
			) {
				const nextFullscreen = Boolean(
					changes.settings.newValue.fullscreen
				);
				if (nextFullscreen !== main.fullscreen) {
					main.fullscreen = nextFullscreen;
					main.elBody.classList.toggle(
						"gkfs-fullscreen",
						main.fullscreen
					);
					document
						.querySelectorAll(".gkfs-toggle")
						.forEach((elBtn) => {
							elBtn.classList.toggle("active", main.fullscreen);
						});
				}
			}
			if (
				"options" in changes &&
				changes.options.newValue &&
				"note_tab_title" in changes.options.newValue
			) {
				main.noteTabTitle = Boolean(
					changes.options.newValue.note_tab_title
				);
				main.updateTabTitle();
			}
		});

		// Listen for messages
		chrome.runtime.onMessage.addListener(function (request) {
			// Handle keyboard shortcuts
			if (
				request &&
				"command" in request &&
				request.command === "toggle-fullscreen"
			) {
				main.set({ fullscreen: !main.fullscreen });
				if (main.note) {
					main.note.toggle_fullscreen(main.fullscreen);
				} else {
					main.elBody.classList.toggle(
						"gkfs-fullscreen",
						main.fullscreen
					);
				}
			}
		});
	},

	/** Parse optional ?fullscreen URL parameter (issue #16) **/
	getFullscreenUrlOverride: function () {
		try {
			const params = new URLSearchParams(window.location.search);
			if (!params.has("fullscreen")) {
				return null;
			}
			const val = (params.get("fullscreen") || "").trim().toLowerCase();
			if (val === "0" || val === "false" || val === "off" || val === "no") {
				return false;
			}
			return true;
		} catch (e) {
			return null;
		}
	},

	/** Debounce DOM mutation checks into a single frame (falls back to setTimeout in background tabs) **/
	scheduleNoteCheck: function () {
		if (main.pendingCheckRaf) {
			return;
		}
		const useRaf =
			typeof window.requestAnimationFrame === "function" &&
			document.visibilityState === "visible";
		const schedule = useRaf
			? window.requestAnimationFrame.bind(window)
			: (fn) => window.setTimeout(fn, 16);
		main.pendingCheckRaf = schedule(function () {
			main.pendingCheckRaf = null;
			main.initNoteObservers();
			main.checkForOpenNote();
		});
	},

	/** Update one or more settings **/
	set: async function (settings) {
		for (const key in settings) {
			if (key in main) {
				main[key] = settings[key];
			}
		}
		return main.syncSettings();
	},

	/** Sync settings with storage **/
	syncSettings: async function () {
		return await promise_chrome_storage_sync_set({
			settings: {
				fullscreen: this.fullscreen,
			},
		});
	},

	initMenuObservers: function () {
		main.observerMenu.observe(main.elBody, {
			childList: true,
		});
	},

	initNoteObservers: function () {
		const elNoteContainers = document.querySelectorAll(
			main.SELECTOR_NOTE_CONTAINER
		);
		if (elNoteContainers) {
			elNoteContainers.forEach((elNoteContainer) => {
				if (!elNoteContainer.classList.contains("gkfs-observed")) {
					// Only listen for this specific element's attributes to change
					main.observerNoteChanges.observe(elNoteContainer, {
						attributes: true,
					});

					elNoteContainer.classList.add("gkfs-observed");
				}
			});
		}
	},

	checkForDarkMode: function () {
		const elBody = document.querySelector("body");
		if (!elBody) {
			return;
		}
		const bodyStyles = getComputedStyle(elBody),
			backgroundColor = bodyStyles["background-color"],
			darkMode = backgroundColor !== "rgb(255, 255, 255)";

		elBody.classList.toggle("gkfs-dark-mode", darkMode);

		promise_chrome_storage_sync_set({
			app_selections: {
				dark_mode: darkMode,
			},
		});
	},

	checkForOpenNote: function () {
		const elNote = document.querySelector(main.SELECTOR_OPEN_NOTE);
		if (elNote) {
			main.elBody.classList.add("gkfs-has-open-note");

			main.elContainer = document.querySelector(
				main.SELECTOR_OPEN_NOTE_CONTAINER
			);

			// Initialize container if needed
			if (
				main.elContainer &&
				!main.elContainer.classList.contains("gkfs-initialized")
			) {
				main.elContainer.classList.add("gkfs-initialized");

				if (main.fullscreen) {
					main.elBody.classList.add("gkfs-fullscreen");
				}
			}

			if (elNote.hasOwnProperty("gkfs") && elNote.gkfs && elNote.gkfs !== 1) {
				main.note = elNote.gkfs;
				main.note.ensure_toggle_button();
				main.note.toggle_fullscreen(main.fullscreen);
			} else if (!elNote.gkfs) {
				const noteInst = new Note(elNote, main.elContainer);
				if (noteInst.ready) {
					main.note = noteInst;
				}
			}

			if (main.openNoteEl !== elNote) {
				main.openNoteEl = elNote;
				main.observeOpenNoteTitle(elNote);
			}
			main.updateTabTitle();
		} else {
			main.elBody.classList.remove("gkfs-has-open-note");
			if (main.openNoteEl) {
				main.openNoteEl = null;
				if (main.observerNoteTitle) {
					main.observerNoteTitle.disconnect();
				}
				main.updateTabTitle();
			}
		}
	},

	getOpenNoteTitleElement: function (elNote) {
		if (!elNote) {
			return null;
		}
		return (
			elNote.querySelector(main.SELECTOR_NOTE_TITLE) ||
			elNote.querySelector('.IZ65Hb-r4nke-haAclf [role="textbox"]') ||
			elNote.querySelector('.IZ65Hb-r4nke-haAclf [contenteditable="true"]') ||
			elNote.querySelector('[aria-label="Title"]')
		);
	},

	observeOpenNoteTitle: function (elNote) {
		if (!main.observerNoteTitle) {
			return;
		}
		main.observerNoteTitle.disconnect();
		const elTitle = main.getOpenNoteTitleElement(elNote);
		if (elTitle) {
			main.observerNoteTitle.observe(elTitle, {
				characterData: true,
				childList: true,
				subtree: true,
			});
			if (!elTitle.dataset.gkfsTitleBound) {
				elTitle.dataset.gkfsTitleBound = "1";
				elTitle.addEventListener("input", main.updateTabTitle);
			}
		}
	},

	updateTabTitle: function () {
		const baseTitle = main.originalTitle || "Google Keep";
		if (!main.noteTabTitle || !main.openNoteEl) {
			if (document.title !== baseTitle) {
				document.title = baseTitle;
			}
			return;
		}
		const elTitle = main.getOpenNoteTitleElement(main.openNoteEl);
		const raw = elTitle ? (elTitle.textContent || "").replace(/\s+/g, " ").trim() : "";
		if (!raw) {
			if (document.title !== baseTitle) {
				document.title = baseTitle;
			}
			return;
		}
		const clipped = raw.length > 80 ? raw.slice(0, 77) + "..." : raw;
		const nextTitle = `${clipped} - ${baseTitle}`;
		if (document.title !== nextTitle) {
			document.title = nextTitle;
		}
	},

	maybeInitMenu: function () {
		const elMenus = document.querySelectorAll(main.SELECTOR_NOTE_MENU);

		elMenus.forEach(function (elMenu) {
			if (
				// Make sure it's one of the menus we care about
				!elMenu.querySelector('[id=":16"], [id=":1"]') ||
				// Skip if we already hit this menu
				elMenu.classList.contains("gkfs-menu-initialized")
			) {
				return;
			}

			// Add the help menu item link
			const helpLabel =
				typeof gkfsMsg === "function"
					? gkfsMsg("menuInfoHelp", "Fullscreen Info & Help")
					: "Fullscreen Info & Help";
			const optsLabel =
				typeof gkfsMsg === "function"
					? gkfsMsg("menuOptions", "Fullscreen Options")
					: "Fullscreen Options";
			main.addMenuItem(
				elMenu,
				helpLabel,
				"https://github.com/chrisputnam9/chrome-google-keep-full-screen/blob/master/README.md"
			);

			// Add the options menu item with click event
			const elMenuItemOptions = main.addMenuItem(
				elMenu,
				optsLabel,
				"#"
			);
			elMenuItemOptions.addEventListener("click", function (event) {
				event.preventDefault();
				chrome.runtime.sendMessage({ action: "open-options" });
			});

			// Mark as initialized
			elMenu.classList.add("gkfs-menu-initialized");
		});
	},

	addMenuItem: function (elMenu, text, url = "#") {
		const elMenuItem = document.createElement("a"),
			elMenuItemText = document.createElement("span");
		elMenuItem.setAttribute("role", "menuitem");
		elMenuItem.classList.add("gkfs-menu-item", "VIpgJd-j7LFlb");
		elMenuItem.setAttribute("href", url);
		elMenuItem.setAttribute("target", "_blank");
		elMenuItemText.classList.add(
			"gkfs-menu-item-text",
			"VIpgJd-j7LFlb-bN97Pc"
		);
		elMenuItemText.innerText = text;
		elMenu.insertAdjacentElement("beforeend", elMenuItem);
		elMenuItem.insertAdjacentElement("afterbegin", elMenuItemText);

		return elMenuItem;
	},
};

/* Note Object */
const Note = function (el, elContainer) {
	// Mark element init in progress
	el.gkfs = 1;

	const inst = this;
	inst.ready = false;
	inst.el = el;
	inst.elContainer = elContainer;
	inst.elBtnToggle = null;

	inst.find_more_button = function (elRoot) {
		if (!elRoot) {
			return null;
		}
		const selectors = [
			".Q0hgme-LgbsSe.Q0hgme-Bz112c-LgbsSe.xl07Ob.INgbqf-LgbsSe.VIpgJd-LgbsSe",
			'.xl07Ob[role="button"]',
			'[role="button"][aria-label="More"]',
		];
		for (const sel of selectors) {
			const match = elRoot.querySelector(sel);
			if (match) {
				return match;
			}
		}
		// Non-English Keep UIs localize aria-label="More"; the More menu is the rightmost
		// popup button inside the note toolbar.
		const scope = elRoot.querySelector('[role="toolbar"]') || elRoot;
		const popups = scope.querySelectorAll('[role="button"][aria-haspopup="true"]');
		if (popups && popups.length) {
			return popups[popups.length - 1];
		}
		return null;
	};

	inst.find_toolbar_bar = function () {
		const isInsideContent = (node) =>
			Boolean(node && node.closest && node.closest(main.SELECTOR_NOTE_CONTENT));
		const isVisible = (node) => {
			if (!node) {
				return false;
			}
			try {
				const style = getComputedStyle(node);
				return style.display !== "none" && style.visibility !== "hidden";
			} catch (e) {
				return true;
			}
		};

		const roots = [inst.el, inst.elContainer].filter(Boolean);

		// 1. Legacy toolbar class (if present and outside note content)
		for (const root of roots) {
			const legacy = root.querySelector(main.SELECTOR_OPEN_NOTE_TOOLBAR);
			if (legacy && !isInsideContent(legacy)) {
				legacy.classList.add("gkfs-toolbar");
				return legacy;
			}
		}

		// 2. Direct non-content children of .IZ65Hb-TBnied / open note container.
		// Google Keep renders a hidden rich-text formatting [role="toolbar"] inside
		// .IZ65Hb-s2gQvd; searching only outside .IZ65Hb-s2gQvd guarantees we target
		// the real bottom note action bar holding the "More" button.
		let fallbackBar = null;
		for (const root of roots) {
			const siblings = Array.from(root.children || []).filter(
				(child) =>
					!(child.matches && child.matches(main.SELECTOR_NOTE_CONTENT)) &&
					!child.querySelector(main.SELECTOR_NOTE_CONTENT)
			);

			for (const bar of siblings) {
				const moreBtn = inst.find_more_button(bar);
				if (moreBtn) {
					if (isVisible(bar) && isVisible(moreBtn)) {
						bar.classList.add("gkfs-toolbar");
						return bar;
					}
					if (!fallbackBar) {
						fallbackBar = bar;
					}
				}
			}

			for (const bar of siblings) {
				if (bar.querySelector('[role="toolbar"]') && isVisible(bar)) {
					bar.classList.add("gkfs-toolbar");
					return bar;
				}
			}
		}

		if (fallbackBar) {
			fallbackBar.classList.add("gkfs-toolbar");
			return fallbackBar;
		}

		// 3. Last-resort fallback: find visible More button anywhere outside .IZ65Hb-s2gQvd
		for (const root of roots) {
			const candidates = Array.from(
				root.querySelectorAll('[role="button"][aria-label="More"], .xl07Ob[role="button"]')
			).filter((btn) => !isInsideContent(btn));
			const moreBtn = candidates.find(isVisible) || candidates[0];
			if (moreBtn) {
				let bar = moreBtn.parentElement;
				while (bar && bar.parentElement && bar.parentElement !== root) {
					if (bar.parentElement.matches && bar.parentElement.matches(main.SELECTOR_NOTE_CONTENT)) {
						break;
					}
					bar = bar.parentElement;
				}
				if (bar) {
					bar.classList.add("gkfs-toolbar");
					return bar;
				}
			}
		}

		return null;
	};

	inst.ensure_toggle_button = function () {
		const elToolbar = inst.find_toolbar_bar();
		if (!elToolbar) {
			return false;
		}

		const existing = elToolbar.querySelector(".gkfs-toggle");
		if (existing) {
			inst.elBtnToggle = existing;
			existing.classList.toggle("active", main.fullscreen);
			return true;
		}

		// Set up toggle button with native-style tooltip (issue #18) and i18n (#29)
		const toggleLabel =
			typeof gkfsMsg === "function"
				? gkfsMsg("toggleTooltip", "Full-screen Toggle")
				: "Full-screen Toggle";
		const elBtnToggle = document.createElement("div");
		elBtnToggle.setAttribute("role", "button");
		elBtnToggle.setAttribute("tabindex", "0");
		elBtnToggle.setAttribute("aria-label", toggleLabel);
		elBtnToggle.setAttribute("data-tooltip", toggleLabel);
		elBtnToggle.classList.add(
			"gkfs-toggle",
			"Q0hgme-LgbsSe",
			"Q0hgme-Bz112c-LgbsSe",
			"INgbqf-LgbsSe",
			"VIpgJd-LgbsSe"
		);
		elBtnToggle.classList.toggle("active", main.fullscreen);

		const elIconSpan = document.createElement("span");
		elIconSpan.classList.add("gkfs-toggle-icon");
		elBtnToggle.insertAdjacentElement("beforeend", elIconSpan);

		const elBtnMore = inst.find_more_button(elToolbar);
		if (elBtnMore) {
			elBtnMore.insertAdjacentElement("beforebegin", elBtnToggle);
		} else {
			// Fallback: insert into [role="toolbar"], first button group, or toolbar itself
			const innerToolbar = elToolbar.querySelector('[role="toolbar"]');
			const firstGroup = innerToolbar || elToolbar.firstElementChild;
			if (firstGroup && firstGroup.querySelector('[role="button"]')) {
				firstGroup.insertAdjacentElement("beforeend", elBtnToggle);
			} else {
				elToolbar.insertAdjacentElement("afterbegin", elBtnToggle);
			}
		}

		elBtnToggle.addEventListener("click", inst.toggle_fullscreen);
		inst.elBtnToggle = elBtnToggle;
		return true;
	};

	inst.toggle_fullscreen = function (event_or_state) {
		if (event_or_state === true || event_or_state === false) {
			main.elBody.classList.toggle("gkfs-fullscreen", event_or_state);
		} else {
			main.elBody.classList.toggle("gkfs-fullscreen");
		}

		const active = main.elBody.classList.contains("gkfs-fullscreen");
		const elBtns = document.querySelectorAll(".gkfs-toggle");

		if (active !== main.fullscreen) {
			main.set({ fullscreen: active });
		}

		elBtns.forEach((elBtn) => {
			elBtn.classList.toggle("active", active);
		});
	};

	// Clicking empty space below note text focuses the editable note body (issue #50)
	inst.bind_full_height_click = function () {
		const elContent = inst.el.querySelector(main.SELECTOR_NOTE_CONTENT);
		if (!elContent || elContent.dataset.gkfsClickBound) {
			return;
		}
		elContent.dataset.gkfsClickBound = "1";
		elContent.addEventListener("click", function (event) {
			if (!main.elBody.classList.contains("gkfs-fullscreen")) {
				return;
			}
			const elBodyWrapper = inst.el.querySelector(
				main.SELECTOR_NOTE_BODY_WRAPPER
			);
			if (event.target !== elContent && event.target !== elBodyWrapper) {
				return;
			}
			const elEditor =
				(elBodyWrapper &&
					elBodyWrapper.querySelector(
						'[role="textbox"][contenteditable="true"]'
					)) ||
				(elBodyWrapper &&
					elBodyWrapper.querySelector('[contenteditable="true"]'));
			if (!elEditor) {
				return;
			}
			elEditor.focus();
			try {
				const range = document.createRange();
				range.selectNodeContents(elEditor);
				range.collapse(false);
				const sel = window.getSelection();
				if (sel) {
					sel.removeAllRanges();
					sel.addRange(range);
				}
			} catch (e) {
				// Fallback to simple focus
			}
		});
	};

	inst.update_buttons = function () {};

	if (!inst.ensure_toggle_button()) {
		// Toolbar not mounted yet; allow retry on next DOM mutation
		el.gkfs = null;
		return;
	}

	inst.bind_full_height_click();
	inst.toggle_fullscreen(main.fullscreen);

	// Fully initialized, set instance on element data
	inst.ready = true;
	inst.el.gkfs = inst;
};

/** Promisified Chrome API methods **/
function promise_chrome_storage_sync_set(data) {
	return new Promise((resolve) => {
		try {
			chrome.storage.sync.set(data, resolve);
		} catch (error) {
			// No need to worry, this happens from time to time when refreshing, etc.
			console.log("error: ", error);
			resolve();
		}
	});
}

function promise_chrome_storage_sync_get(data) {
	return new Promise((resolve, reject) => {
		try {
			chrome.storage.sync.get(data, resolve);
		} catch (error) {
			reject(error);
		}
	});
}

window.addEventListener("load", () => {
	main.init();
});
