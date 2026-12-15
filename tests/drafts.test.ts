import {describe, expect, it} from "vitest";
import {finalizeEvent, generateSecretKey, getPublicKey, verifyEvent} from "nostr-tools";
import type {Event} from "nostr-tools";
import * as nip44 from "nostr-tools/nip44";
import {makeAuthEvent} from "nostr-tools/nip42";
import {
	buildBlankDraftWrap,
	buildDraftEvent,
	buildDraftWrap,
	DRAFT_TTL_SECONDS,
	isRelayLogin,
	KIND_DRAFT_WRAP,
	KIND_PRIVATE_RELAYS,
	KIND_RELAY_AUTH,
	latestBy,
	laterThan,
	parsePrivateRelays,
} from "../src/services/drafts";
import {KIND_LONG_FORM} from "../src/services/signer/events";

const NOW = 1_765_000_000;
const WRITER = "a".repeat(64);
const OTHER = "b".repeat(64);
const article = {
	content: "# Secret plans",
	summary: "Not ready yet",
	image: "https://img.example/a.png",
	title: "Secret plans",
	tags: ["nostr"],
	identifier: "abc12345",
};

describe("buildDraftEvent", () => {
	it("is the unsigned kind 30023 article, with the writer's pubkey and no signature", () => {
		const draft = buildDraftEvent(article, WRITER, NOW);
		expect(draft.kind).toBe(KIND_LONG_FORM);
		expect(draft.pubkey).toBe(WRITER);
		expect(draft.created_at).toBe(NOW);
		expect(draft.content).toBe("# Secret plans");
		expect(draft.tags).toContainEqual(["d", "abc12345"]);
		expect(draft.tags).toContainEqual(["title", "Secret plans"]);
		expect(draft.tags.filter((tag) => tag[0] === "client")).toEqual([["client", "nostrlish"]]);
		expect(draft).not.toHaveProperty("id");
		expect(draft).not.toHaveProperty("sig");
	});

	it("has no published_at for an article that has never been published", () => {
		expect(buildDraftEvent(article, WRITER, NOW).tags.some((tag) => tag[0] === "published_at")).toBe(false);
		expect(buildDraftEvent({...article, publishedAt: null}, WRITER, NOW).tags.some((tag) => tag[0] === "published_at")).toBe(false);
	});

	it("keeps the original published_at for a draft of changes to a published article", () => {
		const draft = buildDraftEvent({...article, publishedAt: NOW - 5000}, WRITER, NOW);
		expect(draft.tags).toContainEqual(["published_at", String(NOW - 5000)]);
		expect(draft.created_at).toBe(NOW);
	});
});

describe("buildDraftWrap", () => {
	it("builds a kind 31234 event with d, k and a 90-day expiration (NIP-37)", () => {
		expect(buildDraftWrap("abc12345", "ciphertext", NOW)).toEqual({
			kind: KIND_DRAFT_WRAP,
			created_at: NOW,
			content: "ciphertext",
			tags: [
				["d", "abc12345"],
				["k", "30023"],
				["expiration", String(NOW + 90 * 24 * 60 * 60)],
			],
		});
		expect(KIND_DRAFT_WRAP).toBe(31234);
		expect(DRAFT_TTL_SECONDS).toBe(7_776_000);
	});

	it("uses the article's identifier, so saving again replaces the earlier draft", () => {
		const first = buildDraftWrap("abc12345", "one", NOW);
		const second = buildDraftWrap("abc12345", "two", NOW + 60);
		expect(second.tags[0]).toEqual(first.tags[0]);
		expect(second.kind).toBe(first.kind);
		expect(second.created_at).toBeGreaterThan(first.created_at);
	});

	it("refuses blank content, which would mark the draft as deleted", () => {
		expect(() => buildDraftWrap("abc12345", "", NOW)).toThrow();
	});

	it("refuses a missing identifier", () => {
		expect(() => buildDraftWrap("", "ciphertext", NOW)).toThrow();
		expect(() => buildDraftWrap("  ", "ciphertext", NOW)).toThrow();
	});
});

describe("buildBlankDraftWrap", () => {
	it("is the same wrap with blank content, which signals the draft is deleted (NIP-37)", () => {
		expect(buildBlankDraftWrap("abc12345", NOW)).toEqual({
			kind: KIND_DRAFT_WRAP,
			created_at: NOW,
			content: "",
			tags: [
				["d", "abc12345"],
				["k", "30023"],
				["expiration", String(NOW + DRAFT_TTL_SECONDS)],
			],
		});
	});

	it("refuses a missing identifier", () => {
		expect(() => buildBlankDraftWrap("", NOW)).toThrow();
	});
});

describe("a draft wrap encrypted to the writer's own key", () => {
	// What a signer does for nip44_encrypt to the user's own pubkey, with a real key pair.
	const secret = generateSecretKey();
	const pubkey = getPublicKey(secret);
	const conversationKey = nip44.getConversationKey(secret, pubkey);

	const draft = buildDraftEvent(article, pubkey, NOW);
	const wrap = finalizeEvent(buildDraftWrap(article.identifier, nip44.encrypt(JSON.stringify(draft), conversationKey), NOW), secret);

	it("is a valid signed kind 31234 event with d, k and expiration", () => {
		expect(verifyEvent(wrap)).toBe(true);
		expect(wrap.kind).toBe(31234);
		expect(wrap.tags).toContainEqual(["d", "abc12345"]);
		expect(wrap.tags).toContainEqual(["k", "30023"]);
		expect(wrap.tags.find((tag) => tag[0] === "expiration")?.[1]).toBe(String(NOW + DRAFT_TTL_SECONDS));
	});

	it("decrypts with the writer's key to the unsigned article event", () => {
		expect(JSON.parse(nip44.decrypt(wrap.content, conversationKey))).toEqual(draft);
	});

	it("does not show the article's text, title or summary to anyone else", () => {
		const published = JSON.stringify(wrap);
		expect(published).not.toContain("Secret plans");
		expect(published).not.toContain("Not ready yet");
		expect(published).not.toContain("img.example");
	});

	it("cannot be decrypted with another key", () => {
		const stranger = generateSecretKey();
		const wrongKey = nip44.getConversationKey(stranger, getPublicKey(stranger));
		expect(() => nip44.decrypt(wrap.content, wrongKey)).toThrow();
	});
});

describe("laterThan", () => {
	it("is the current time when nothing is being replaced, or the clock has moved on", () => {
		expect(laterThan(NOW, null)).toBe(NOW);
		expect(laterThan(NOW, undefined)).toBe(NOW);
		expect(laterThan(NOW, NOW - 60)).toBe(NOW);
	});

	it("is one second after the replaced event when saved in the same second", () => {
		expect(laterThan(NOW, NOW)).toBe(NOW + 1);
	});

	it("stays after the replaced event when the clock has gone backwards", () => {
		expect(laterThan(NOW, NOW + 300)).toBe(NOW + 301);
	});
});

describe("parsePrivateRelays", () => {
	it("reads the relay entries of a decrypted kind 10013 list", () => {
		const content = JSON.stringify([["relay", "wss://private.example"], ["relay", "wss://vault.example/"]]);
		expect(parsePrivateRelays(content)).toEqual(["wss://private.example/", "wss://vault.example/"]);
		expect(KIND_PRIVATE_RELAYS).toBe(10013);
	});

	it("skips other tags, unusable URLs and duplicates", () => {
		const content = JSON.stringify([
			["relay", "wss://private.example"],
			["relay", "wss://private.example/"],
			["relay", "https://web.example"],
			["relay", "ws:private.example"],
			["r", "wss://public.example"],
			"not a tag",
			["relay"],
		]);
		expect(parsePrivateRelays(content)).toEqual(["wss://private.example/"]);
	});

	it("returns nothing for an empty list", () => {
		expect(parsePrivateRelays("[]")).toEqual([]);
	});

	it("throws when the content cannot be read, so it is never taken for an empty list", () => {
		expect(() => parsePrivateRelays("not json")).toThrow();
		expect(() => parsePrivateRelays('{"relay":"wss://private.example"}')).toThrow();
		expect(() => parsePrivateRelays("")).toThrow();
	});
});

describe("latestBy", () => {
	const event = (overrides: Partial<Event>): Event => ({
		id: "1".repeat(64), sig: "2".repeat(128), kind: KIND_PRIVATE_RELAYS, pubkey: WRITER, created_at: NOW, content: "x", tags: [], ...overrides,
	});

	it("picks the newest event of the kind by the author", () => {
		const older = event({created_at: NOW});
		const newer = event({created_at: NOW + 10});
		expect(latestBy([older, newer], KIND_PRIVATE_RELAYS, WRITER)).toBe(newer);
	});

	it("ignores other authors and other kinds", () => {
		const forged = event({pubkey: OTHER, created_at: NOW + 99});
		const otherKind = event({kind: 10002, created_at: NOW + 99});
		expect(latestBy([forged, otherKind], KIND_PRIVATE_RELAYS, WRITER)).toBeNull();
	});
});

describe("isRelayLogin", () => {
	const targets = ["wss://private.example/", "wss://vault.example/"];

	it("accepts the NIP-42 login nostr-tools builds for a relay we are sending to", () => {
		expect(isRelayLogin(makeAuthEvent("wss://private.example/", "challenge-1"), targets)).toBe(true);
		expect(isRelayLogin(makeAuthEvent("wss://private.example", "challenge-1"), targets)).toBe(true);
		expect(KIND_RELAY_AUTH).toBe(22242);
	});

	it("refuses a login for a relay we are not sending to", () => {
		expect(isRelayLogin(makeAuthEvent("wss://elsewhere.example/", "challenge-1"), targets)).toBe(false);
		expect(isRelayLogin(makeAuthEvent("wss://private.example/", "challenge-1"), [])).toBe(false);
	});

	it("refuses anything that is not exactly a login", () => {
		const login = makeAuthEvent("wss://private.example/", "challenge-1");
		expect(isRelayLogin({...login, kind: 1}, targets)).toBe(false);
		expect(isRelayLogin({...login, kind: 30023}, targets)).toBe(false);
		expect(isRelayLogin({...login, content: "hello"}, targets)).toBe(false);
		expect(isRelayLogin({...login, tags: [...login.tags, ["p", OTHER]]}, targets)).toBe(false);
		expect(isRelayLogin({...login, tags: [["relay", "wss://private.example/"]]}, targets)).toBe(false);
		expect(isRelayLogin({...login, tags: [["relay", "wss://private.example/"], ["challenge", ""]]}, targets)).toBe(false);
	});
});
