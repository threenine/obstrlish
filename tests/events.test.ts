import {describe, expect, it} from "vitest";
import {
	BLOSSOM_AUTH_TTL_SECONDS,
	blossomAuthorizationHeader,
	buildArticleEvent,
	buildBlossomUploadAuth,
	KIND_BLOSSOM_AUTH,
	KIND_LONG_FORM,
} from "../src/services/signer/events";

const NOW = 1_765_000_000;
const SHA = "c".repeat(64);

describe("buildArticleEvent", () => {
	it("builds a NIP-23 long-form event", () => {
		const event = buildArticleEvent(
			{content: "# Hello", summary: "A summary", image: "https://img", title: "Hello", tags: ["nostr", "obsidian"], identifier: "abc12345"},
			NOW,
		);
		expect(event).toEqual({
			kind: KIND_LONG_FORM,
			created_at: NOW,
			content: "# Hello",
			tags: [
				["d", "abc12345"],
				["summary", "A summary"],
				["title", "Hello"],
				["image", "https://img"],
				["t", "nostr"],
				["t", "obsidian"],
				["published_at", String(NOW)],
			],
		});
	});
});

describe("buildBlossomUploadAuth", () => {
	it("authorises one upload of one blob, for a few minutes (BUD-11)", () => {
		const event = buildBlossomUploadAuth(SHA, NOW, "photo.png");
		expect(event.kind).toBe(KIND_BLOSSOM_AUTH);
		expect(event.created_at).toBe(NOW);
		expect(event.tags).toEqual([
			["t", "upload"],
			["x", SHA],
			["expiration", String(NOW + BLOSSOM_AUTH_TTL_SECONDS)],
		]);
		expect(event.content).toBe("Upload photo.png");
	});

	it("expires within the 6 minutes Bancwr allows", () => {
		expect(BLOSSOM_AUTH_TTL_SECONDS).toBeGreaterThan(0);
		expect(BLOSSOM_AUTH_TTL_SECONDS).toBeLessThanOrEqual(6 * 60);
	});

	it("rejects anything but a SHA-256 hex digest", () => {
		expect(() => buildBlossomUploadAuth("abc", NOW)).toThrow();
		expect(() => buildBlossomUploadAuth("C".repeat(64), NOW)).toThrow();
	});
});

describe("blossomAuthorizationHeader", () => {
	it("base64-encodes the event JSON as UTF-8", () => {
		const event = {content: "Upload café.png"};
		const header = blossomAuthorizationHeader(event);
		expect(header.startsWith("Nostr ")).toBe(true);
		const decoded = new TextDecoder().decode(Uint8Array.from(atob(header.slice(6)), (c) => c.charCodeAt(0)));
		expect(JSON.parse(decoded)).toEqual(event);
	});
});
