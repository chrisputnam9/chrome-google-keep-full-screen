#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");

function makeElement(tag, classes = [], attrs = {}) {
	const classSet = new Set(classes);
	const children = [];
	const listeners = {};
	const el = {
		tagName: tag.toUpperCase(),
		children,
		parentElement: null,
		dataset: {},
		style: {
			props: {},
			setProperty(k, v) {
				this.props[k] = v;
			},
			removeProperty(k) {
				delete this.props[k];
			},
		},
		textContent: "",
		innerText: "",
		value: "",
		checked: false,
		type: attrs.type || "",
		name: attrs.name || "",
		id: attrs.id || "",
		focused: false,
		attributes: { ...attrs },
		classList: {
			add(...cs) {
				cs.forEach((c) => classSet.add(c));
			},
			remove(...cs) {
				cs.forEach((c) => classSet.delete(c));
			},
			contains(c) {
				return classSet.has(c);
			},
			toggle(c, force) {
				if (force === undefined) {
					if (classSet.has(c)) {
						classSet.delete(c);
						return false;
					}
					classSet.add(c);
					return true;
				}
				if (force) classSet.add(c);
				else classSet.delete(c);
				return !!force;
			},
		},
		setAttribute(k, v) {
			this.attributes[k] = String(v);
			if (k === "id") this.id = String(v);
			if (k === "name") this.name = String(v);
			if (k === "type") this.type = String(v);
		},
		getAttribute(k) {
			return this.attributes[k] ?? null;
		},
		appendChild(child) {
			child.parentElement = this;
			children.push(child);
			return child;
		},
		get firstElementChild() {
			return children[0] || null;
		},
		insertAdjacentElement(pos, node) {
			if (pos === "beforeend") {
				node.parentElement = this;
				children.push(node);
			} else if (pos === "afterbegin") {
				node.parentElement = this;
				children.unshift(node);
			} else if (pos === "beforebegin" && this.parentElement) {
				const idx = this.parentElement.children.indexOf(this);
				node.parentElement = this.parentElement;
				this.parentElement.children.splice(idx, 0, node);
			}
			return node;
		},
		addEventListener(type, fn) {
			(listeners[type] = listeners[type] || []).push(fn);
		},
		dispatchEvent(type, extra = {}) {
			const evt = { target: this, preventDefault() {}, ...extra };
			(listeners[type] || []).forEach((fn) => fn(evt));
		},
		focus() {
			this.focused = true;
		},
		matchesSelector(sel) {
			const parts = sel.split(",").map((s) => s.trim());
			for (const p of parts) {
				if (p.includes(" ")) continue;
				let ok = true;
				let rest = p;
				const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
				let m;
				while ((m = attrRe.exec(p))) {
					const [, k, v] = m;
					const actual = this.attributes[k];
					if (v === undefined) {
						if (actual === undefined) ok = false;
					} else if (actual !== v) {
						ok = false;
					}
				}
				rest = rest.replace(attrRe, "");
				const idMatch = rest.match(/#([A-Za-z0-9_-]+)/);
				if (idMatch && this.id !== idMatch[1]) ok = false;
				rest = rest.replace(/#[A-Za-z0-9_-]+/g, "");
				const classesNeeded = rest.match(/\.[A-Za-z0-9_-]+/g) || [];
				for (const c of classesNeeded) {
					if (!classSet.has(c.slice(1))) ok = false;
				}
				const tagPart = rest.replace(/\.[A-Za-z0-9_-]+/g, "").trim();
				if (tagPart && tagPart !== "*" && tagPart.toUpperCase() !== this.tagName) {
					ok = false;
				}
				if (ok) return true;
			}
			return false;
		},
		querySelectorAll(sel) {
			const out = [];
			const subSels = sel.split(",").map((s) => s.trim());
			const matchChain = (node, tokens) => {
				if (!node.matchesSelector(tokens[tokens.length - 1])) return false;
				let cur = node.parentElement;
				for (let i = tokens.length - 2; i >= 0; i--) {
					let found = false;
					while (cur) {
						if (cur.matchesSelector(tokens[i])) {
							found = true;
							cur = cur.parentElement;
							break;
						}
						cur = cur.parentElement;
					}
					if (!found) return false;
				}
				return true;
			};
			const walk = (node) => {
				for (const child of node.children) {
					for (const sub of subSels) {
						const tokens = sub
							.replace(/\s*>\s*/g, " ")
							.split(/\s+/)
							.filter(Boolean);
						if (matchChain(child, tokens)) {
							out.push(child);
							break;
						}
					}
					walk(child);
				}
			};
			walk(this);
			return out;
		},
		querySelector(sel) {
			return this.querySelectorAll(sel)[0] || null;
		},
	};
	return el;
}

function makeChromeMock(initialSync = {}) {
	const store = JSON.parse(JSON.stringify(initialSync));
	const changeListeners = [];
	const messageListeners = [];
	const commandListeners = [];
	let optionsOpened = 0;

	return {
		_store: store,
		_optionsOpened: () => optionsOpened,
		_triggerCommand: (cmd) => commandListeners.forEach((fn) => fn(cmd)),
		i18n: {
			getMessage: (key) => key,
		},
		storage: {
			sync: {
				get(keys, cb) {
					const out = {};
					const list = Array.isArray(keys) ? keys : [keys];
					for (const k of list) {
						if (k in store) out[k] = JSON.parse(JSON.stringify(store[k]));
					}
					cb(out);
				},
				set(obj, cb) {
					const changes = {};
					for (const [k, v] of Object.entries(obj)) {
						changes[k] = {
							oldValue: store[k],
							newValue: JSON.parse(JSON.stringify(v)),
						};
						store[k] = JSON.parse(JSON.stringify(v));
					}
					changeListeners.forEach((fn) => fn(changes, "sync"));
					if (cb) cb();
				},
			},
			onChanged: {
				addListener(fn) {
					changeListeners.push(fn);
				},
			},
		},
		runtime: {
			lastError: null,
			onMessage: {
				addListener(fn) {
					messageListeners.push(fn);
				},
			},
			sendMessage() {},
			openOptionsPage() {
				optionsOpened++;
			},
		},
		commands: {
			onCommand: {
				addListener(fn) {
					commandListeners.push(fn);
				},
			},
		},
		tabs: {
			query(_q, cb) {
				cb([{ id: 1 }]);
			},
			sendMessage(_id, _msg, cb) {
				if (cb) cb();
			},
		},
	};
}

async function testContentScript() {
	const chrome = makeChromeMock({
		settings: { fullscreen: true },
		options: { note_tab_title: true },
	});
	const root = makeElement("html");
	const head = makeElement("head");
	const body = makeElement("body");
	const notesGroup = makeElement("div", ["gkA7Yd-sKfxWe", "ma6Yeb-r8s4j-gkA7Yd"]);
	notesGroup.appendChild(makeElement("div"));
	body.appendChild(notesGroup);
	root.appendChild(head);
	root.appendChild(body);

	const container = makeElement("div", ["IZ65Hb-n0tgWb", "IZ65Hb-QQhtn"]);
	const note = makeElement("div", ["IZ65Hb-TBnied"]);
	const content = makeElement("div", ["IZ65Hb-s2gQvd"]);
	const titleWrap = makeElement("div", ["IZ65Hb-r4nke-haAclf"]);
	const titleEl = makeElement("div", ["r4nke-YPqjbf"]);
	titleEl.textContent = "Test Note";
	titleWrap.appendChild(titleEl);
	const bodyWrap = makeElement("div", ["IZ65Hb-qJTHM-haAclf"]);
	const editor = makeElement("div", [], { role: "textbox", contenteditable: "true" });
	bodyWrap.appendChild(editor);
	content.appendChild(titleWrap);
	content.appendChild(bodyWrap);

	const toolbar = makeElement("div", ["IZ65Hb-yePe5c"]);
	const btnMore = makeElement(
		"div",
		["Q0hgme-LgbsSe", "Q0hgme-Bz112c-LgbsSe", "xl07Ob", "INgbqf-LgbsSe", "VIpgJd-LgbsSe"],
		{ role: "button", "aria-haspopup": "true" }
	);
	toolbar.appendChild(btnMore);
	note.appendChild(content);
	note.appendChild(toolbar);
	container.appendChild(note);
	body.appendChild(container);

	class FakeMutationObserver {
		observe(target) {
			if (!target) throw new TypeError("observe target is null");
		}
		disconnect() {}
	}
	const winListeners = {};
	const sandbox = {
		chrome,
		console,
		URLSearchParams,
		MutationObserver: FakeMutationObserver,
		getComputedStyle: () => ({ "background-color": "rgb(255, 255, 255)" }),
		document: {
			title: "Google Keep",
			querySelector: (s) => (s === "body" ? body : s === "head" ? head : root.querySelector(s)),
			querySelectorAll: (s) => root.querySelectorAll(s),
			createElement: (tag) => makeElement(tag),
			createRange: () => ({ selectNodeContents() {}, collapse() {} }),
		},
		window: {
			location: { search: "" },
			addEventListener: (t, fn) => {
				(winListeners[t] = winListeners[t] || []).push(fn);
			},
			requestAnimationFrame: (fn) => {
				fn();
				return 1;
			},
			setTimeout,
			getSelection: () => ({ removeAllRanges() {}, addRange() {} }),
		},
	};

	vm.runInNewContext(fs.readFileSync(path.join(ROOT, "src/content/script.js"), "utf8"), sandbox);
	winListeners.load[0]();
	await new Promise((r) => setTimeout(r, 15));

	assert.strictEqual(body.classList.contains("gkfs-fullscreen"), true);
	assert.strictEqual(body.classList.contains("gkfs-has-open-note"), true);
	assert.ok(toolbar.querySelector(".gkfs-toggle"), "toggle button must be injected");
}

function testServiceWorker() {
	const chrome = makeChromeMock();
	vm.runInNewContext(fs.readFileSync(path.join(ROOT, "src/service_worker.js"), "utf8"), { chrome });
	chrome._triggerCommand("toggle-fullscreen");
}

function testPopupIfPresent() {
	const popupPath = path.join(ROOT, "src/popup/popup.js");
	if (!fs.existsSync(popupPath)) {
		return;
	}
	const chrome = makeChromeMock({
		settings: { fullscreen: true },
		app_selections: { dark_mode: true },
	});
	const body = makeElement("body");
	const elToggle = makeElement("input", [], { id: "toggle-fullscreen", type: "checkbox" });
	const elStatus = makeElement("span", [], { id: "toggle-status" });
	const elShortcut = makeElement("kbd", [], { id: "shortcut-hint" });
	const elOptions = makeElement("button", [], { id: "btn-options" });
	const byId = {
		"toggle-fullscreen": elToggle,
		"toggle-status": elStatus,
		"shortcut-hint": elShortcut,
		"btn-options": elOptions,
	};
	const docListeners = {};
	const sandbox = {
		chrome,
		navigator: { platform: "Linux" },
		document: {
			body,
			getElementById: (id) => byId[id] || null,
			querySelectorAll: () => [],
			addEventListener: (t, fn) => {
				(docListeners[t] = docListeners[t] || []).push(fn);
			},
		},
	};
	vm.runInNewContext(fs.readFileSync(popupPath, "utf8"), sandbox);
	docListeners.DOMContentLoaded[0]();
	assert.strictEqual(elToggle.checked, true);
	elToggle.checked = false;
	elToggle.dispatchEvent("change");
	assert.strictEqual(chrome._store.settings.fullscreen, false);
	elOptions.dispatchEvent("click");
	assert.strictEqual(chrome._optionsOpened(), 1);
}

(async () => {
	await testContentScript();
	testServiceWorker();
	testPopupIfPresent();
	console.log("Smoke tests passed.");
})();
