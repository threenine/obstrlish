import {describe, expect, it} from "vitest";
import {
	DEFAULT_SIGNER_RELAYS,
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
	it("asks only to sign articles and Blossom uploads", () => {
		expect(REQUESTED_PERMS).toEqual(["sign_event:30023", "sign_event:24242"]);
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
