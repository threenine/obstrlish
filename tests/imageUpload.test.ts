import {beforeEach, describe, expect, it, vi} from "vitest";
import {finalizeEvent, generateSecretKey} from "nostr-tools";
import type {EventTemplate} from "nostr-tools";

// Obsidian ships types only, so uploads go to a fake requestUrl that records what was sent.
const requests: { url: string; method: string; headers: Record<string, string> }[] = [];
vi.mock("obsidian", () => ({
	requestUrl: async (request: { url: string; method: string; headers: Record<string, string> }) => {
		requests.push(request);
		return {status: 200, json: {url: "https://blossom.example.com/abc.png"}, headers: {}};
	},
}));

import ImageUploadService, {blobDescriptorUrl} from "../src/services/ImageUploadService";

const key = generateSecretKey();

/** A plugin with a saved Blossom address and a signer that records what it is asked to sign. */
function service(blossomServerURL: string) {
	const signed: EventTemplate[] = [];
	const plugin = {
		configuration: {blossomServerURL},
		signerManager: {
			requireSigner: () => ({
				signEvent: async (template: EventTemplate) => {
					signed.push(template);
					return finalizeEvent(template, key);
				},
			}),
		},
	};
	return {upload: new ImageUploadService(plugin as never), signed};
}

const image = new Uint8Array([1, 2, 3]).buffer;

beforeEach(() => {
	requests.length = 0;
	vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("uploadBinary", () => {
	it("refuses a plain http address saved by an earlier version, before anything is signed or sent", async () => {
		const {upload, signed} = service("http://blossom.example.com");
		await expect(upload.uploadBinary(image, "a.png")).rejects.toThrow(/https:\/\/.*Change it in the Nostrlish settings/);
		expect(signed).toEqual([]);
		expect(requests).toEqual([]);
	});

	it("refuses an address with a username or password, before anything is signed", async () => {
		const {upload, signed} = service("https://user:secret@blossom.example.com");
		await expect(upload.uploadBinary(image, "a.png")).rejects.toThrow(/username or password/);
		expect(signed).toEqual([]);
		expect(requests).toEqual([]);
	});

	it("uploads to an https address, with one signed authorisation", async () => {
		const {upload, signed} = service("https://blossom.example.com");
		expect(await upload.uploadBinary(image, "a.png")).toBe("https://blossom.example.com/abc.png");
		expect(signed).toHaveLength(1);
		expect(signed[0].kind).toBe(24242);
		expect(requests).toHaveLength(1);
		expect(requests[0].url).toBe("https://blossom.example.com/upload");
		expect(requests[0].method).toBe("PUT");
		expect(requests[0].headers.Authorization).toMatch(/^Nostr /);
	});

	it("uploads to http on this computer", async () => {
		const {upload} = service("http://localhost:3000");
		await upload.uploadBinary(image, "a.png");
		expect(requests[0].url).toBe("http://localhost:3000/upload");
	});

	it("trims spaces an earlier version saved around the address", async () => {
		const {upload} = service("  https://blossom.example.com/  ");
		await upload.uploadBinary(image, "a.png");
		expect(requests[0].url).toBe("https://blossom.example.com/upload");
	});

	it("refuses when no address is saved", async () => {
		const {upload, signed} = service("");
		await expect(upload.uploadBinary(image, "a.png")).rejects.toThrow(/not configured/);
		expect(signed).toEqual([]);
	});
});

describe("blobDescriptorUrl", () => {
	it("reads the url from a Blossom blob descriptor", () => {
		expect(blobDescriptorUrl({url: "https://cdn.example.com/abc.png", sha256: "abc"})).toBe("https://cdn.example.com/abc.png");
	});

	it("gives undefined for a body without a usable url", () => {
		expect(blobDescriptorUrl({url: ""})).toBeUndefined();
		expect(blobDescriptorUrl({url: 42})).toBeUndefined();
		expect(blobDescriptorUrl({})).toBeUndefined();
		expect(blobDescriptorUrl(null)).toBeUndefined();
		expect(blobDescriptorUrl("https://cdn.example.com/abc.png")).toBeUndefined();
	});
});
