import {describe, expect, it, vi} from "vitest";

// Obsidian ships types only. The definitions are plain data, so the base class needs no behaviour.
vi.mock("obsidian", () => ({
	PluginSettingTab: class {
		constructor(public app: unknown, public plugin: unknown) {}
		update() {}
	},
	Modal: class {},
	Notice: class {},
	Setting: class {},
}));

import type {App, SettingDefinition, SettingDefinitionItem} from "obsidian";
import type NostrArticlePublishPlugin from "../main";
import type {SignerStatus} from "../src/services/signer/SignerManager";
import type {RelayListResult} from "../src/services/relayList";
import {SettingsTab} from "../src/tabs/SettingsTab";
import {BUNKER_URI_HELP, SIGNER_RELAYS_HELP} from "../src/tabs/signerHelp";

const PUBKEY = "a".repeat(64);

function tabWith(status: SignerStatus, options: {canSaveDrafts?: boolean; relays?: RelayListResult | null} = {}) {
	const plugin = {
		configuration: {signer: null, signerRelays: [], blossomServerURL: "", articleIdentifier: "random", statusBarEnabled: true},
		signerManager: {
			status: () => status,
			canSaveDrafts: () => options.canSaveDrafts ?? true,
		},
		nostrService: {
			lastRelayList: () => options.relays ?? null,
			fetchWriteRelays: () => Promise.resolve(),
		},
	} as unknown as NostrArticlePublishPlugin;
	return new SettingsTab({} as App, plugin);
}

/** The definitions flattened, with each `visible` predicate evaluated. */
function rows(tab: SettingsTab): { name: string; visible: boolean; searchable: boolean }[] {
	return tab.getSettingDefinitions().map((item: SettingDefinitionItem) => {
		const def = item as SettingDefinition;
		const visible = typeof def.visible === "function" ? def.visible() : def.visible ?? true;
		const searchable = typeof def.searchable === "function" ? def.searchable() : def.searchable ?? true;
		return {name: def.name, visible, searchable};
	});
}

const shown = (tab: SettingsTab) => rows(tab).filter((row) => row.visible).map((row) => row.name);

describe("SettingsTab.getSettingDefinitions", () => {
	it("offers the connect options when no signer is connected", () => {
		expect(shown(tabWith({kind: "none"}))).toEqual([
			"Remote signer",
			"Connect with a bunker URI",
			"Connect with a code",
			"Signer relays",
			"Blossom server URL",
			"Article identifier",
			"Publishing relays",
			"No signer connected",
		]);
	});

	it("says a signer from another device needs connecting here", () => {
		expect(shown(tabWith({kind: "remote-unavailable"}))).toEqual([
			"Remote signer",
			"Not connected on this device",
			"Connect with a bunker URI",
			"Connect with a code",
			"Signer relays",
			"Blossom server URL",
			"Article identifier",
			"Publishing relays",
			"No signer connected",
		]);
	});

	it("says the signer ended the connection, offers Disconnect and the connect options", () => {
		const tab = tabWith(
			{kind: "remote-ended", userPubkey: PUBKEY, relays: ["wss://relay.nsec.app"]},
			{relays: {kind: "ok", relays: ["wss://one.example/"]}},
		);
		expect(shown(tab)).toEqual([
			"Remote signer",
			"Connection ended",
			"Connect with a bunker URI",
			"Connect with a code",
			"Signer relays",
			"Blossom server URL",
			"Article identifier",
			"Publishing relays",
			"1 relay",
			"wss://one.example",
		]);
		expect(shown(tab)).not.toContain("Connected");
	});

	it("shows the connection and the publishing relays when connected", () => {
		const tab = tabWith(
			{kind: "remote", userPubkey: PUBKEY, relays: ["wss://relay.nsec.app"]},
			{relays: {kind: "ok", relays: ["wss://one.example/", "wss://two.example/"]}},
		);
		expect(shown(tab)).toEqual([
			"Remote signer",
			"Connected",
			"Blossom server URL",
			"Article identifier",
			"Publishing relays",
			"2 relays",
			"wss://one.example",
			"wss://two.example",
		]);
	});

	it("asks to reconnect when the connection cannot save drafts", () => {
		const tab = tabWith(
			{kind: "remote", userPubkey: PUBKEY, relays: ["wss://relay.nsec.app"]},
			{canSaveDrafts: false, relays: {kind: "ok", relays: ["wss://one.example/"]}},
		);
		expect(shown(tab)).toContain("Reconnect to save drafts");
		expect(shown(tab)).toContain("1 relay");
	});

	it("shows a lookup in progress before the relay list is known", () => {
		const tab = tabWith({kind: "remote", userPubkey: PUBKEY, relays: ["wss://relay.nsec.app"]});
		expect(shown(tab).slice(-2)).toEqual(["Publishing relays", "Looking up your relay list…"]);
	});

	it("keeps the main settings searchable and leaves out rows that only show state", () => {
		const tab = tabWith(
			{kind: "remote", userPubkey: PUBKEY, relays: ["wss://relay.nsec.app"]},
			{relays: {kind: "ok", relays: ["wss://one.example/"]}},
		);
		const searchable = rows(tab).filter((row) => row.searchable).map((row) => row.name);
		expect(searchable).toEqual(expect.arrayContaining([
			"Remote signer",
			"Connect with a bunker URI",
			"Connect with a code",
			"Signer relays",
			"Blossom server URL",
			"Article identifier",
			"Publishing relays",
		]));
		expect(searchable).not.toContain("1 relay");
		expect(searchable).not.toContain("wss://one.example");
	});
});

/**
 * A stand-in for Obsidian's `Setting`, enough for the rows' `render` callbacks. Like Obsidian, it
 * starts with the definition's `desc` already drawn beside the controls, then runs `render` the
 * given number of times on the same row, as Obsidian does each time the tab updates.
 */
function renderRow(def: SettingDefinition, times = 1) {
	let desc = "";
	const below: {text: string; setText(text: string): void}[] = [];
	const component = {
		setPlaceholder: () => component, setValue: () => component, getValue: () => "",
		setButtonText: () => component, setCta: () => component, onClick: () => component,
		inputEl: {addEventListener: () => undefined},
	};
	const setting = {
		settingEl: {
			querySelector: () => below[0] ?? null,
			createDiv: () => {
				const div = {text: "", setText(text: string) { div.text = text; }};
				below.push(div);
				return div;
			},
		},
		setName: () => setting,
		setClass: () => setting,
		setDesc: (value: string) => { desc = value; return setting; },
		addText: (build: (text: unknown) => void) => { build(component); return setting; },
		addButton: (build: (button: unknown) => void) => { build(component); return setting; },
	};
	for (let i = 0; i < times; i++) {
		desc = typeof def.desc === "string" ? def.desc : "";
		(def as unknown as {render: (setting: unknown) => void}).render(setting);
	}
	return {desc, below: below.map((div) => div.text)};
}

describe("SettingsTab help text below the controls", () => {
	const definition = (name: string) => tabWith({kind: "none"}).getSettingDefinitions()
		.map((item) => item as SettingDefinition)
		.find((def) => def.name === name) as SettingDefinition;

	it.each([
		["Connect with a bunker URI", BUNKER_URI_HELP],
		["Signer relays", SIGNER_RELAYS_HELP],
	])("shows the %s help once, below, and keeps it searchable", (name, help) => {
		const def = definition(name);
		expect(def.desc).toBe(help);
		expect(renderRow(def)).toEqual({desc: "", below: [help]});
	});

	it.each([
		["Connect with a bunker URI", BUNKER_URI_HELP],
		["Signer relays", SIGNER_RELAYS_HELP],
	])("does not add the %s help again when the tab updates", (name, help) => {
		expect(renderRow(definition(name), 3)).toEqual({desc: "", below: [help]});
	});
});
