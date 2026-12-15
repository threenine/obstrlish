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
				["client", "nostrlish"],
			],
		});
	});
});

describe("buildArticleEvent for an edit", () => {
	const fields = {content: "# Hello", summary: "A summary", image: "https://img", title: "Hello", tags: [], identifier: "abc12345"};
	const tag = (event: { tags: string[][] }, name: string) => event.tags.find((t) => t[0] === name)?.[1];

	it("keeps the original published_at and uses the current time as created_at", () => {
		const event = buildArticleEvent({...fields, publishedAt: NOW - 1000, previousCreatedAt: NOW - 500}, NOW);
		expect(tag(event, "d")).toBe("abc12345");
		expect(tag(event, "published_at")).toBe(String(NOW - 1000));
		expect(event.created_at).toBe(NOW);
	});

	it("dates the edit after the version it replaces when the clock has not moved on", () => {
		expect(buildArticleEvent({...fields, publishedAt: NOW - 1000, previousCreatedAt: NOW}, NOW).created_at).toBe(NOW + 1);
		expect(buildArticleEvent({...fields, publishedAt: NOW - 1000, previousCreatedAt: NOW + 30}, NOW).created_at).toBe(NOW + 31);
	});

	it("names Nostrlish in exactly one client tag (NIP-89)", () => {
		const event = buildArticleEvent({...fields, publishedAt: NOW - 1000, previousCreatedAt: NOW - 500}, NOW);
		expect(event.tags.filter((t) => t[0] === "client")).toEqual([["client", "nostrlish"]]);
	});

	it("uses the edit's time as published_at when the first publication time is unknown", () => {
		const event = buildArticleEvent({...fields, publishedAt: null, previousCreatedAt: null}, NOW);
		expect(tag(event, "published_at")).toBe(String(NOW));
		expect(event.created_at).toBe(NOW);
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
