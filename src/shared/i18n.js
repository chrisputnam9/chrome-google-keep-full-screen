/* global chrome */

function gkfsMsg(key, fallback) {
	try {
		if (
			typeof chrome !== "undefined" &&
			chrome.i18n &&
			typeof chrome.i18n.getMessage === "function"
		) {
			const msg = chrome.i18n.getMessage(key);
			if (msg) {
				return msg;
			}
		}
	} catch (e) {
		// Fall back to English default string
	}
	return fallback !== undefined ? fallback : key;
}

function gkfsApplyI18n(root) {
	const scope = root || document;
	scope.querySelectorAll("[data-i18n]").forEach((el) => {
		const key = el.getAttribute("data-i18n");
		const translated = gkfsMsg(key, el.textContent);
		if (translated) {
			el.textContent = translated;
		}
	});
	scope.querySelectorAll("[data-i18n-value]").forEach((el) => {
		const key = el.getAttribute("data-i18n-value");
		const translated = gkfsMsg(key, el.value);
		if (translated) {
			el.value = translated;
		}
	});
	scope.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
		const key = el.getAttribute("data-i18n-placeholder");
		const translated = gkfsMsg(key, el.getAttribute("placeholder") || "");
		if (translated) {
			el.setAttribute("placeholder", translated);
		}
	});
}

if (typeof document !== "undefined") {
	document.addEventListener("DOMContentLoaded", () => {
		gkfsApplyI18n(document);
	});
}
