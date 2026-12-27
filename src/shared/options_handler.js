/* global chrome */

const optionsHandler = {
	root: null,
	body: null,
	form: null,
	inputsInitialized: false,

	// Initialize the options handler
	init: function () {
		const self = optionsHandler;

		self.root = document.querySelector(":root");
		self.body = document.querySelector("body");

		self.initForm();

		/* Listen for changes to options */
		chrome.storage.onChanged.addListener(function (changes, area) {
			if (area !== "sync") {
				return;
			}

			if ("options" in changes && changes.options.newValue) {
				const options = changes.options.newValue;
				self.updateOptionsOnPage(options);
			}

			if ("app_selections" in changes && changes.app_selections.newValue) {
				const app_selections = changes.app_selections.newValue;
				self.updateOptionsOnPage(app_selections);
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
					} else {
						options[input.name] = parseInt(input.value, 10);
					}
				});
				self.changeOptions(options);
				self.snapshotInitialValues();
			});
			self.form.addEventListener("reset", function () {
				window.setTimeout(function () {
					self.form.querySelector("input[type=submit]").click();
				}, 1);
			});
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
