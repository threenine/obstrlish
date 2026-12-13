import {describe, expect, it} from "vitest";
import {
	canSaveDrafts,
	DEFAULT_SIGNER_RELAYS,
	describeRequestedPerms,
	DRAFT_PERMS,
	isRelayUrl,
	newSessionId,
	parseClientSecret,
	parseSession,
	REQUESTED_PERMS,
	secretIdFor,
	signerRelaysOrDefault,
	toHexString,
} from "../src/services/signer/session";

const PUBKEY_A = "a".repeat(64);
const PUBKEY_B = "b".repeat(64);
const SESSION_ID = "0123456789abcdef0123456789abcdef";

describe("REQUESTED_PERMS", () => {
	it("asks to sign articles, Blossom uploads, drafts and relay logins, and to encrypt to the user's own key", () => {
		expect(REQUESTED_PERMS).toEqual([
			"sign_event:30023",
			"sign_event:24242",
			"sign_event:31234",
			"nip44_encrypt",
			"nip44_decrypt",
			"sign_event:22242",
		]);
	});

	it("asks for nothing that signs notes, messages or profile changes", () => {
		for (const kind of [0, 1, 3, 4, 5, 6, 7, 14, 10002, 10013]) {
			expect(REQUESTED_PERMS).not.toContain(`sign_event:${kind}`);
		}
		expect(REQUESTED_PERMS).not.toContain("sign_event");
		expect(REQUESTED_PERMS).not.toContain("nip04_encrypt");
		expect(REQUESTED_PERMS).not.toContain("nip04_decrypt");
	});
});

describe("describeRequestedPerms", () => {
	it("names what every requested permission is for", () => {
		expect(describeRequestedPerms()).toBe(
			"sign articles, sign image uploads, sign private drafts, encrypt drafts to your own key, " +
			"read your private relay list and log in to a private relay that asks",
		);
	});

	it("has a purpose for every requested permission, so none is shown by its raw name", () => {
		const described = describeRequestedPerms();
		for (const perm of REQUESTED_PERMS) {
			expect(described).not.toContain(perm);
		}
	});

	it("shows a permission with no recorded purpose by its name, not silently", () => {
		expect(describeRequestedPerms(["sign_event:30023", "sign_event:1"])).toBe("sign articles and sign_event:1");
	});

	it("handles one permission and none", () => {
		expect(describeRequestedPerms(["sign_event:30023"])).toBe("sign articles");
		expect(describeRequestedPerms([])).toBe("");
	});
});

describe("canSaveDrafts", () => {
	const session = {sessionId: SESSION_ID, bunkerPubkey: PUBKEY_A, relays: ["wss://relay.example.com"], userPubkey: PUBKEY_B};

	it("is true for a session connected with the draft permissions", () => {
		expect(canSaveDrafts({...session, perms: [...REQUESTED_PERMS]})).toBe(true);
		expect(canSaveDrafts({...session, perms: [...DRAFT_PERMS]})).toBe(true);
	});

	it("is false for a session saved before drafts were added, which recorded no permissions", () => {
		expect(canSaveDrafts(session)).toBe(false);
		expect(canSaveDrafts(parseSession(session))).toBe(false);
	});

	it("is false when a draft permission is missing", () => {
		expect(canSaveDrafts({...session, perms: ["sign_event:30023", "sign_event:24242"]})).toBe(false);
		expect(canSaveDrafts({...session, perms: ["sign_event:31234", "nip44_encrypt"]})).toBe(false);
		expect(canSaveDrafts({...session, perms: []})).toBe(false);
	});

	it("is false with no session", () => {
		expect(canSaveDrafts(null)).toBe(false);
	});
});

describe("secretIdFor", () => {
	it("names the session's secret with a SecretStorage-safe id", () => {
		expect(secretIdFor(SESSION_ID)).toBe(`obstrlish-signer-${SESSION_ID}`);
		expect(secretIdFor(SESSION_ID)).toMatch(/^[a-z0-9-]+$/);
	});

	it("rejects ids that are not lowercase hex", () => {
		expect(() => secretIdFor("../other")).toThrow();
		expect(() => secretIdFor("ABCDEF0123456789")).toThrow();
		expect(() => secretIdFor("")).toThrow();
	});
});

describe("newSessionId", () => {
	it("returns 32 hex characters from 16 random bytes", () => {
		const id = newSessionId(() => new Uint8Array(16).fill(0xab));
		expect(id).toBe("ab".repeat(16));
	});

	it("is different each time by default", () => {
		expect(newSessionId()).not.toBe(newSessionId());
	});
});

describe("parseSession", () => {
	const valid = {sessionId: SESSION_ID, bunkerPubkey: PUBKEY_A, relays: ["wss://relay.example.com"], userPubkey: PUBKEY_B};

	it("accepts a complete session", () => {
		expect(parseSession(valid)).toEqual(valid);
	});

	it("keeps the permissions the session was connected with", () => {
		const withPerms = {...valid, perms: [...REQUESTED_PERMS]};
		expect(parseSession(withPerms)).toEqual(withPerms);
	});

	it("drops permission entries that are not well formed", () => {
		const parsed = parseSession({...valid, perms: ["sign_event:31234", 42, "bad perm!", "nip44_encrypt", null]});
		expect(parsed?.perms).toEqual(["sign_event:31234", "nip44_encrypt"]);
	});

	it("drops unknown fields, so no secret can ride along", () => {
		expect(parseSession({...valid, secret: "abc", clientKey: "def"})).toEqual(valid);
	});

	it.each([
		["null", null],
		["a string", "session"],
		["a bad session id", {...valid, sessionId: "nope"}],
		["a short bunker pubkey", {...valid, bunkerPubkey: "abc"}],
		["an uppercase user pubkey", {...valid, userPubkey: "B".repeat(64)}],
		["no relays", {...valid, relays: []}],
		["an http relay", {...valid, relays: ["https://relay.example.com"]}],
	])("rejects %s", (_label, value) => {
		expect(parseSession(value)).toBeNull();
	});
});

describe("parseClientSecret", () => {
	it("decodes a 64-character hex key", () => {
		const key = parseClientSecret("0f".repeat(32));
		expect(key).toEqual(new Uint8Array(32).fill(0x0f));
	});

	it.each([null, undefined, "", "0f".repeat(16), "zz".repeat(32)])("rejects %s", (value) => {
		expect(parseClientSecret(value)).toBeNull();
	});
});

describe("relay helpers", () => {
	it("accepts ws and wss URLs only", () => {
		expect(isRelayUrl("wss://relay.example.com")).toBe(true);
		expect(isRelayUrl("ws://localhost:7777")).toBe(true);
		expect(isRelayUrl("https://relay.example.com")).toBe(false);
		expect(isRelayUrl("not a url")).toBe(false);
		expect(isRelayUrl(42)).toBe(false);
	});

	it("falls back to the default signer relays", () => {
		expect(signerRelaysOrDefault(undefined)).toEqual(DEFAULT_SIGNER_RELAYS);
		expect(signerRelaysOrDefault(["https://nope"])).toEqual(DEFAULT_SIGNER_RELAYS);
		expect(signerRelaysOrDefault(["wss://a.example", "https://nope"])).toEqual(["wss://a.example"]);
	});
});

describe("toHexString", () => {
	it("pads each byte", () => {
		expect(toHexString(new Uint8Array([0, 1, 255]))).toBe("0001ff");
	});
});
