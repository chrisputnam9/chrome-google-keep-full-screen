/* global chrome */

const popup = {
	elToggle: null,
	elStatus: null,
	elShortcut: null,
	elBtnShortcuts: null,

	init: function () {
		popup.elToggle = document.getElementById("toggle-fullscreen");
		popup.elStatus = document.getElementById("toggle-status");
		popup.elShortcut = document.getElementById("shortcut-hint");
		popup.elBtnShortcuts = document.getElementById("btn-shortcuts");

		popup.loadShortcut();

		if (popup.elBtnShortcuts) {
			popup.elBtnShortcuts.addEventListener("click", function () {
				popup.openShortcutsPage();
			});
		}

		// Load current fullscreen state (default true, matching content script)
		chrome.storage.sync.get(["settings", "app_selections"], function (data) {
			const fullscreen =
				data &&
				data.settings &&
				"fullscreen" in data.settings
					? Boolean(data.settings.fullscreen)
					: true;
			popup.renderToggle(fullscreen);

			if (
				data &&
				data.app_selections &&
				"dark_mode" in data.app_selections
			) {
				popup.applyTheme(Boolean(data.app_selections.dark_mode));
			}
		});

		// Keep popup synced if changed from a Keep tab or another window
		chrome.storage.onChanged.addListener(function (changes, area) {
			if (area !== "sync") {
				return;
			}
			if (
				"settings" in changes &&
				changes.settings.newValue &&
				"fullscreen" in changes.settings.newValue
			) {
				popup.renderToggle(Boolean(changes.settings.newValue.fullscreen));
			}
			if (
				"app_selections" in changes &&
				changes.app_selections.newValue &&
				"dark_mode" in changes.app_selections.newValue
			) {
				popup.applyTheme(Boolean(changes.app_selections.newValue.dark_mode));
			}
		});

		// Toggle fullscreen setting
		popup.elToggle.addEventListener("change", function () {
			const enabled = popup.elToggle.checked;
			popup.renderToggle(enabled);
			chrome.storage.sync.set({
				settings: { fullscreen: enabled },
			});
		});

		// Open options page
		const elOptions = document.getElementById("btn-options");
		if (elOptions) {
			elOptions.addEventListener("click", function () {
				chrome.runtime.openOptionsPage();
			});
		}
	},

	loadShortcut: function () {
		if (!chrome.commands || typeof chrome.commands.getAll !== "function") {
			return;
		}
		chrome.commands.getAll(function (commands) {
			const cmd = (commands || []).find(
				(item) => item && item.name === "toggle-fullscreen"
			);
			const shortcut = cmd && cmd.shortcut ? cmd.shortcut.trim() : "";
			const notSetLabel =
				typeof gkfsMsg === "function"
					? gkfsMsg("shortcutNotSet", "Not set")
					: "Not set";
			const setLabel =
				typeof gkfsMsg === "function"
					? gkfsMsg("popupShortcutSet", "Set shortcut")
					: "Set shortcut";
			const changeLabel =
				typeof gkfsMsg === "function"
					? gkfsMsg("popupShortcutChange", "Change")
					: "Change";

			if (popup.elShortcut) {
				popup.elShortcut.textContent = shortcut || notSetLabel;
				popup.elShortcut.classList.toggle("shortcut-unset", !shortcut);
			}
			if (popup.elBtnShortcuts) {
				popup.elBtnShortcuts.textContent = shortcut ? changeLabel : setLabel;
			}
		});
	},

	openShortcutsPage: function () {
		const isEdge = /Edg\//i.test(navigator.userAgent || "");
		const isFirefox = /Firefox\//i.test(navigator.userAgent || "");
		const url = isFirefox
			? "about:addons"
			: isEdge
				? "edge://extensions/shortcuts"
				: "chrome://extensions/shortcuts";
		if (chrome.tabs && typeof chrome.tabs.create === "function") {
			chrome.tabs.create({ url: url }, function () {
				void chrome.runtime.lastError;
			});
		}
	},

	renderToggle: function (enabled) {
		popup.elToggle.checked = enabled;
		const onLabel =
			typeof gkfsMsg === "function" ? gkfsMsg("statusOn", "On") : "On";
		const offLabel =
			typeof gkfsMsg === "function" ? gkfsMsg("statusOff", "Off") : "Off";
		popup.elStatus.textContent = enabled ? onLabel : offLabel;
	},

	applyTheme: function (darkMode) {
		document.body.classList.toggle("gkfs-dark-mode", darkMode);
		document.body.classList.toggle("gkfs-light-mode", !darkMode);
	},
};

document.addEventListener("DOMContentLoaded", () => {
	popup.init();
});
