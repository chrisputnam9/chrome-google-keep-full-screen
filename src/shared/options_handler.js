/* global chrome */

const optionsHandler = {
	root: null,
	body: null,
	form: null,
	inputsInitialized: false,
	customBgUrl: "",
	customBgData: "",

	// Initialize the options handler
	init: function () {
		const self = optionsHandler;

		self.root = document.querySelector(":root");
		self.body = document.querySelector("body");

		self.initForm();
		self.initShortcutControl();

		/* Listen for changes to options (sync & local for uploaded backdrop image) */
		chrome.storage.onChanged.addListener(function (changes, area) {
			if (area === "sync") {
				if ("options" in changes && changes.options.newValue) {
					self.updateOptionsOnPage(changes.options.newValue);
				}

				if ("app_selections" in changes && changes.app_selections.newValue) {
					self.updateOptionsOnPage(changes.app_selections.newValue);
				}
			}

			if (area === "local" && "custom_bg_data" in changes) {
				self.customBgData = changes.custom_bg_data.newValue || "";
				self.applyCustomBackground();
			}
		});

		/* On load, get initial options */
		chrome.storage.sync.get("options", function (data) {
			if (data && "options" in data && data.options) {
				self.updateOptionsOnPage(data.options);
			}

			// Always initialize inputs & close controls, even on first run
			self.initInputs();
		});

		/* On load, get initial app selections */
		chrome.storage.sync.get("app_selections", function (data) {
			if (!data || !("app_selections" in data) || !data.app_selections) {
				return;
			}

			self.updateOptionsOnPage(data.app_selections);
		});

		/* On load, get optional locally uploaded background image */
		if (chrome.storage.local) {
			chrome.storage.local.get("custom_bg_data", function (data) {
				if (data && data.custom_bg_data) {
					self.customBgData = data.custom_bg_data;
					self.applyCustomBackground();
				}
			});
		}
	},

	/**
	 * Validate a custom backdrop image value (strict HTTPS URL or data:image base64)
	 */
	sanitizeBgSource: function (raw) {
		if (!raw || typeof raw !== "string") {
			return "";
		}
		const trimmed = raw.trim();
		if (/^https:\/\/[^\s"'()<>\\]+$/i.test(trimmed)) {
			return trimmed;
		}
		if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
			return trimmed;
		}
		return "";
	},

	/**
	 * Apply custom backdrop image CSS variable if configured (issue #48)
	 */
	applyCustomBackground: function () {
		const self = optionsHandler;
		if (!self.root || !self.body) {
			return;
		}
		const src =
			self.sanitizeBgSource(self.customBgData) ||
			self.sanitizeBgSource(self.customBgUrl);

		if (src) {
			self.root.style.setProperty("--setting_backdrop_image", `url("${src}")`);
			self.body.classList.add("gkfs-has-custom-bg");
		} else {
			self.root.style.removeProperty("--setting_backdrop_image");
			self.body.classList.remove("gkfs-has-custom-bg");
		}
	},

	/**
	 * Resize an uploaded local image to max 1920px so it stays lightweight in storage.local
	 */
	compressUploadedImage: function (file, callback) {
		const reader = new FileReader();
		reader.onload = function () {
			const img = new Image();
			img.onload = function () {
				const maxDim = 1920;
				let w = img.naturalWidth || img.width;
				let h = img.naturalHeight || img.height;
				if (w > maxDim || h > maxDim) {
					const scale = Math.min(maxDim / w, maxDim / h);
					w = Math.round(w * scale);
					h = Math.round(h * scale);
				}
				try {
					const canvas = document.createElement("canvas");
					canvas.width = w;
					canvas.height = h;
					const ctx = canvas.getContext("2d");
					ctx.drawImage(img, 0, 0, w, h);
					callback(canvas.toDataURL("image/jpeg", 0.85));
				} catch (e) {
					callback(typeof reader.result === "string" ? reader.result : "");
				}
			};
			img.onerror = function () {
				callback("");
			};
			img.src = reader.result;
		};
		reader.readAsDataURL(file);
	},

	/**
	 * Display current browser keyboard shortcut and open browser shortcuts page on click
	 */
	initShortcutControl: function () {
		const elDisplay = document.getElementById("shortcut_display");
		const elBtn = document.getElementById("shortcut_configure_btn");
		if (!elDisplay && !elBtn) {
			return;
		}

		const refresh = function () {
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
				if (elDisplay) {
					elDisplay.textContent = shortcut || notSetLabel;
					elDisplay.classList.toggle("shortcut-unset", !shortcut);
				}
			});
		};

		refresh();
		window.addEventListener("focus", refresh);

		if (elBtn) {
			elBtn.addEventListener("click", function () {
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
			});
		}
	},

	/**
	 * Init form and input handling on options page
	 */
	initForm: function () {
		const self = optionsHandler;
		self.form = document.querySelector("form#gkfs-options-form");
		if (self.form) {
			self.form.addEventListener("submit", function (event) {
				event.preventDefault();
				const options = {};
				this.querySelectorAll("input[name]").forEach((input) => {
					if (input.type === "checkbox") {
						options[input.name] = Boolean(input.checked);
					} else if (input.type === "url" || input.type === "text") {
						options[input.name] = self.sanitizeBgSource(input.value);
					} else {
						options[input.name] = parseInt(input.value, 10);
					}
				});
				if (options.custom_bg_url && chrome.storage.local) {
					// Explicit URL overrides any previously uploaded local image
					self.customBgData = "";
					chrome.storage.local.remove("custom_bg_data");
				}
				self.changeOptions(options);
				self.snapshotInitialValues();
			});
			self.form.addEventListener("reset", function () {
				self.customBgData = "";
				self.customBgUrl = "";
				if (chrome.storage.local) {
					chrome.storage.local.remove("custom_bg_data");
				}
				self.applyCustomBackground();
				window.setTimeout(function () {
					self.form.querySelector("input[type=submit]").click();
				}, 1);
			});

			// Local custom background upload & clear controls (issue #48)
			const elUploadBtn = document.getElementById("custom_bg_upload_btn");
			const elFileInput = document.getElementById("custom_bg_file");
			const elClearBtn = document.getElementById("custom_bg_clear_btn");
			const elUrlInput = document.getElementById("custom_bg_url");

			if (elUploadBtn && elFileInput) {
				elUploadBtn.addEventListener("click", function () {
					elFileInput.click();
				});
				elFileInput.addEventListener("change", function () {
					const file = elFileInput.files && elFileInput.files[0];
					if (!file) {
						return;
					}
					self.compressUploadedImage(file, function (dataUrl) {
						const safe = self.sanitizeBgSource(dataUrl);
						if (!safe) {
							return;
						}
						self.customBgData = safe;
						if (elUrlInput) {
							elUrlInput.value = "";
						}
						self.customBgUrl = "";
						self.applyCustomBackground();
						if (chrome.storage.local) {
							chrome.storage.local.set({ custom_bg_data: safe });
						}
						self.changeOptions({ custom_bg_url: "" });
					});
				});
			}

			if (elClearBtn) {
				elClearBtn.addEventListener("click", function () {
					if (elUrlInput) {
						elUrlInput.value = "";
					}
					if (elFileInput) {
						elFileInput.value = "";
					}
					self.customBgUrl = "";
					self.customBgData = "";
					self.applyCustomBackground();
					if (chrome.storage.local) {
						chrome.storage.local.remove("custom_bg_data");
					}
					self.changeOptions({ custom_bg_url: "" });
					self.snapshotInitialValues();
				});
			}
		}
	},

	/**
	 * Snapshot current input values so unsaved-change warnings track from last save
	 */
	snapshotInitialValues: function () {
		const self = optionsHandler;
		if (!self.form) {
			return;
		}
		const inputs = self.form.querySelectorAll("input[name]");
		inputs.forEach((input) => {
			input.dataset.gkfsInitial =
				input.type === "checkbox" ? String(input.checked) : input.value;
			input.classList.remove("gkfs-options-unsaved-changes");
		});
	},

	/**
	 * Initialize inputs in options form (binds listeners once)
	 */
	initInputs: function () {
		const self = optionsHandler;

		if (!self.form) {
			return;
		}

		self.snapshotInitialValues();

		if (self.inputsInitialized) {
			return;
		}
		self.inputsInitialized = true;

		const inputs = self.form.querySelectorAll("input[name]");
		inputs.forEach((input) => {
			const evt = input.type === "checkbox" ? "change" : "input";
			input.addEventListener(evt, function (event) {
				const changed_input = event.target;
				const currentVal =
					changed_input.type === "checkbox"
						? String(changed_input.checked)
						: changed_input.value;
				changed_input.classList.toggle(
					"gkfs-options-unsaved-changes",
					changed_input.dataset.gkfsInitial !== currentVal
				);
			});
		});

		// Close Warning if there are unsaved changes
		window.addEventListener("beforeunload", function (event) {
			if (self.form.querySelector(".gkfs-options-unsaved-changes")) {
				event.preventDefault();
				event.returnValue = "";
			}
		});

		// Close Button and Clicking Backdrop both attempt to close window
		document
			.querySelectorAll(
				"#close-button, .VIpgJd-TUo6Hb-xJ5Hnf.XKSfm-L9AdLc-AHe6Kc"
			)
			.forEach((el) => {
				el.addEventListener("click", function () {
					window.close();
				});
			});
	},

	/**
	 * Update options when they change
	 */
	updateOptionsOnPage: function (options) {
		const self = optionsHandler;

		/* Support old single padding option that might be saved for some */
		if ("note_padding" in options) {
			if (!("note_padding_horizontal" in options)) {
				options["note_padding_horizontal"] = options["note_padding"];
			}
			if (!("note_padding_vertical" in options)) {
				options["note_padding_vertical"] = options["note_padding"];
			}
			delete options["note_padding"];
		}

		for (const option_name in options) {
			const option_value = options[option_name];

			// Toggle dark mode
			if (option_name === "dark_mode") {
				self.body.classList.toggle("gkfs-dark-mode", Boolean(option_value));
				continue;
			}

			// Custom backdrop image URL (issue #48)
			if (option_name === "custom_bg_url") {
				self.customBgUrl = self.sanitizeBgSource(option_value);
				self.applyCustomBackground();
				if (self.form) {
					const input = self.form.querySelector('input[name="custom_bg_url"]');
					if (input) {
						input.value = self.customBgUrl;
					}
				}
				continue;
			}

			// Toggle custom size based on note_size
			if (option_name === "note_size") {
				self.body.classList.toggle(
					"gkfs-fullscreen-custom-size",
					option_value < 100
				);
			}

			// Set the CSS variable for numeric/style options
			if (typeof option_value !== "boolean") {
				const variable = `--setting_${option_name}`;
				self.root.style.setProperty(variable, option_value);
			}

			// Set the input value
			if (self.form) {
				const input = self.form.querySelector(
					`input[name="${option_name}"]`
				);
				if (input) {
					if (input.type === "checkbox") {
						input.checked = Boolean(option_value);
					} else {
						input.value = option_value;
					}
				}
			}
		}
	},

	/**
	 * Change some options without impacting any that are not specified
	 */
	changeOptions: function (newOptions) {
		chrome.storage.sync.get("options", function (data) {
			let oldOptions = {};
			if (data && "options" in data && data.options) {
				oldOptions = data.options;
			}

			const mergedOptions = Object.assign({}, oldOptions, newOptions);

			// Remove old padding option if it exists
			if ("note_padding" in mergedOptions) {
				delete mergedOptions["note_padding"];
			}

			chrome.storage.sync.set({ options: mergedOptions });
		});
	},
};

document.addEventListener("DOMContentLoaded", () => {
	optionsHandler.init();
});
