import {describe, expect, it} from "vitest";
import {migrateLegacyKey, migrateLegacyRelays, migrateSettings} from "../src/migration";

describe("migrateLegacyKey", () => {
	it("removes a saved nsec and flags it so the user is told", () => {
		const result = migrateLegacyKey({privateKey: "nsec1abc", blossomServerURL: "https://b.example"});
		expect(result).toEqual({data: {blossomServerURL: "https://b.example"}, changed: true, removedKey: true});
	});

	it("removes an empty key without telling the user", () => {
		const result = migrateLegacyKey({privateKey: "", relayURLs: ["wss://r.example"]});
		expect(result).toEqual({data: {relayURLs: ["wss://r.example"]}, changed: true, removedKey: false});
	});

	it("treats a whitespace-only key as empty", () => {
		expect(migrateLegacyKey({privateKey: "  "}).removedKey).toBe(false);
	});

	it("leaves settings without a key untouched", () => {
		const data = {signer: null, signerRelays: ["wss://relay.nsec.app"]};
		expect(migrateLegacyKey(data)).toEqual({data, changed: false, removedKey: false});
	});

	it("handles a fresh install with no saved settings", () => {
		expect(migrateLegacyKey(null)).toEqual({data: null, changed: false, removedKey: false});
		expect(migrateLegacyKey(undefined)).toEqual({data: null, changed: false, removedKey: false});
	});
});

describe("migrateLegacyRelays", () => {
	it("removes the plugin's own relay list and its toggle", () => {
		const result = migrateLegacyRelays({
			relayConfigurationEnabled: true,
			relayURLs: ["wss://old.example"],
			blossomServerURL: "https://b.example",
		});
		expect(result).toEqual({data: {blossomServerURL: "https://b.example"}, changed: true});
	});

	it("removes one field when only one is present", () => {
		expect(migrateLegacyRelays({relayURLs: []})).toEqual({data: {}, changed: true});
		expect(migrateLegacyRelays({relayConfigurationEnabled: false})).toEqual({data: {}, changed: true});
	});

	it("keeps the signer relays, which are a different setting", () => {
		const result = migrateLegacyRelays({relayURLs: ["wss://old.example"], signerRelays: ["wss://relay.nsec.app"]});
		expect(result).toEqual({data: {signerRelays: ["wss://relay.nsec.app"]}, changed: true});
	});

	it("leaves settings without the fields untouched", () => {
		const data = {signer: null, signerRelays: ["wss://relay.nsec.app"]};
		expect(migrateLegacyRelays(data)).toEqual({data, changed: false});
	});

	it("handles a fresh install with no saved settings", () => {
		expect(migrateLegacyRelays(null)).toEqual({data: null, changed: false});
		expect(migrateLegacyRelays(undefined)).toEqual({data: null, changed: false});
	});
});

describe("migrateSettings", () => {
	it("removes a saved nsec and the relay list together", () => {
		const result = migrateSettings({
			privateKey: "nsec1abc",
			relayConfigurationEnabled: true,
			relayURLs: ["wss://old.example"],
			blossomServerURL: "https://b.example",
		});
		expect(result).toEqual({data: {blossomServerURL: "https://b.example"}, changed: true, removedKey: true});
	});

	it("removes the relay list without a notice when there is no key", () => {
		const result = migrateSettings({relayURLs: ["wss://old.example"], signer: null});
		expect(result).toEqual({data: {signer: null}, changed: true, removedKey: false});
	});

	it("leaves current settings untouched", () => {
		const data = {signer: null, signerRelays: ["wss://relay.nsec.app"], blossomServerURL: ""};
		expect(migrateSettings(data)).toEqual({data, changed: false, removedKey: false});
	});

	it("handles a fresh install with no saved settings", () => {
		expect(migrateSettings(null)).toEqual({data: null, changed: false, removedKey: false});
	});
});
