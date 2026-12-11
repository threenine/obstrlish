import {describe, expect, it} from "vitest";
import {migrateLegacyKey} from "../src/migration";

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
