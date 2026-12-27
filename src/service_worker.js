/* global chrome */

// Listen for keyboard shortcuts
chrome.commands.onCommand.addListener(function (command) {
	// Pass the command to the content script on the active tab
	chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
		if (!tabs || !tabs.length || !tabs[0].id) {
			return;
		}
		chrome.tabs.sendMessage(tabs[0].id, { command: command }, function () {
			// Ignore errors when shortcut is pressed outside keep.google.com
			void chrome.runtime.lastError;
		});
	});
});

// Listen for messages
chrome.runtime.onMessage.addListener(function (request) {
	if (!request || !("action" in request)) {
		return;
	}
	if (request.action === "open-options") {
		chrome.runtime.openOptionsPage();
	}
});
