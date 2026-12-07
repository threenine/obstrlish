import {describe, expect, it, vi} from "vitest";
import {finalizeEvent, generateSecretKey, getPublicKey, nip19, verifyEvent} from "nostr-tools";
import type {EventTemplate} from "nostr-tools";
import type {BunkerSigner} from "nostr-tools/nip46";
import {PendingRunner, RemoteSigner} from "../src/services/signer/RemoteSigner";
import {LocalKeySigner} from "../src/services/signer/LocalKeySigner";
import {buildBlossomUploadAuth} from "../src/services/signer/events";

const template: EventTemplate = buildBlossomUploadAuth("d".repeat(64), 1_765_000_000, "a.png");
const passThrough = <T>(_message: string, work: () => Promise<T>) => work();

function fakeBunker(sign: (t: EventTemplate) => ReturnType<BunkerSigner["signEvent"]>): BunkerSigner {
	return {signEvent: sign, close: vi.fn(async () => {})} as unknown as BunkerSigner;
}

describe("RemoteSigner", () => {
	const userKey = generateSecretKey();
	const userPubkey = getPublicKey(userKey);

	it("returns the event the remote signer signed, and shows the pending notice meanwhile", async () => {
		const messages: string[] = [];
		const pending: PendingRunner = (message, work) => {
			messages.push(message);
			return work();
		};
		const signer = new RemoteSigner(fakeBunker(async (t) => finalizeEvent(t, userKey)), userPubkey, pending);
		const signed = await signer.signEvent(template);
		expect(verifyEvent(signed)).toBe(true);
		expect(signed.pubkey).toBe(userPubkey);
		expect(messages).toEqual([expect.stringContaining("image upload")]);
	});

	it("rejects an event signed by another key", async () => {
		const other = generateSecretKey();
		const signer = new RemoteSigner(fakeBunker(async (t) => finalizeEvent(t, other)), userPubkey, passThrough);
		await expect(signer.signEvent(template)).rejects.toThrow(/different key/);
	});

	it("rejects an event the signer changed", async () => {
		const signer = new RemoteSigner(
			fakeBunker(async (t) => finalizeEvent({...t, tags: [["t", "delete"]]}, userKey)),
			userPubkey,
			passThrough,
		);
		await expect(signer.signEvent(template)).rejects.toThrow(/different event/);
	});

	it("passes on a refusal or timeout from the signer", async () => {
		const signer = new RemoteSigner(fakeBunker(async () => {
			throw new Error("timed out");
		}), userPubkey, passThrough);
		await expect(signer.signEvent(template)).rejects.toThrow("timed out");
	});

	it("reports the connected user's pubkey without asking the signer", async () => {
		const sign = vi.fn();
		const signer = new RemoteSigner(fakeBunker(sign), userPubkey, passThrough);
		expect(await signer.getPublicKey()).toBe(userPubkey);
		expect(sign).not.toHaveBeenCalled();
	});
});

describe("LocalKeySigner (deprecated)", () => {
	it("signs with a pasted nsec", async () => {
		const key = generateSecretKey();
		const signer = new LocalKeySigner(nip19.nsecEncode(key));
		const signed = await signer.signEvent(template);
		expect(verifyEvent(signed)).toBe(true);
		expect(await signer.getPublicKey()).toBe(getPublicKey(key));
	});
});
