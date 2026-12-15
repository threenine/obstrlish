import {describe, expect, it, vi} from "vitest";
import {finalizeEvent, generateSecretKey, getPublicKey, verifyEvent} from "nostr-tools";
import type {EventTemplate} from "nostr-tools";
import type {BunkerSigner} from "nostr-tools/nip46";
import {PendingRunner, RemoteSigner} from "../src/services/signer/RemoteSigner";
import {buildBlossomUploadAuth} from "../src/services/signer/events";
import {SignerConnectionEndedError} from "../src/services/signer/errors";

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

	it("rejects an event the signer re-dated", async () => {
		const signer = new RemoteSigner(
			fakeBunker(async (t) => finalizeEvent({...t, created_at: t.created_at + 60}, userKey)),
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

	it("encrypts to the user's own key through the remote signer, and shows the pending notice", async () => {
		const messages: string[] = [];
		const pending: PendingRunner = (message, work) => {
			messages.push(message);
			return work();
		};
		const nip44Encrypt = vi.fn(async (_pubkey: string, plaintext: string) => `encrypted(${plaintext})`);
		const signer = new RemoteSigner({nip44Encrypt} as unknown as BunkerSigner, userPubkey, pending);

		expect(await signer.nip44EncryptToSelf("draft")).toBe("encrypted(draft)");
		expect(nip44Encrypt).toHaveBeenCalledWith(userPubkey, "draft");
		expect(messages).toEqual([expect.stringContaining("encrypt the draft")]);
	});

	it("refuses a signer that hands the draft back unencrypted or empty", async () => {
		const echo = new RemoteSigner({nip44Encrypt: async (_p: string, t: string) => t} as unknown as BunkerSigner, userPubkey, passThrough);
		await expect(echo.nip44EncryptToSelf("draft")).rejects.toThrow(/did not encrypt/);
		const empty = new RemoteSigner({nip44Encrypt: async () => ""} as unknown as BunkerSigner, userPubkey, passThrough);
		await expect(empty.nip44EncryptToSelf("draft")).rejects.toThrow(/did not encrypt/);
	});

	it("passes on a refusal to encrypt", async () => {
		const refusing = new RemoteSigner({
			nip44Encrypt: async () => {
				throw new Error("permission denied");
			},
		} as unknown as BunkerSigner, userPubkey, passThrough);
		await expect(refusing.nip44EncryptToSelf("draft")).rejects.toThrow("permission denied");
	});

	it("decrypts from the user's own key through the remote signer", async () => {
		const nip44Decrypt = vi.fn(async () => '[["relay","wss://private.example"]]');
		const signer = new RemoteSigner({nip44Decrypt} as unknown as BunkerSigner, userPubkey, passThrough);
		expect(await signer.nip44DecryptFromSelf("ciphertext")).toBe('[["relay","wss://private.example"]]');
		expect(nip44Decrypt).toHaveBeenCalledWith(userPubkey, "ciphertext");
	});

	it("turns a refusal because the signer ended the connection into SignerConnectionEndedError", async () => {
		const ended = vi.fn();
		const refusing = new RemoteSigner(
			fakeBunker(async () => {
				throw new Error("Not connected: connect with a connection token first");
			}),
			userPubkey,
			passThrough,
			ended,
		);
		const error = await refusing.signEvent(template).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(SignerConnectionEndedError);
		expect((error as Error).message).toContain("Settings → Nostrlish");
		expect(ended).toHaveBeenCalledTimes(1);

		const encrypting = new RemoteSigner({
			nip44Encrypt: async () => {
				throw new Error("This connection has expired");
			},
		} as unknown as BunkerSigner, userPubkey, passThrough, ended);
		await expect(encrypting.nip44EncryptToSelf("draft")).rejects.toBeInstanceOf(SignerConnectionEndedError);
		expect(ended).toHaveBeenCalledTimes(2);
	});

	it("passes other refusals through without reporting an ended connection", async () => {
		const ended = vi.fn();
		const refusing = new RemoteSigner(
			fakeBunker(async () => {
				throw new Error("permission denied");
			}),
			userPubkey,
			passThrough,
			ended,
		);
		await expect(refusing.signEvent(template)).rejects.toThrow("permission denied");
		expect(ended).not.toHaveBeenCalled();
	});

	it("reports the connected user's pubkey without asking the signer", async () => {
		const sign = vi.fn();
		const signer = new RemoteSigner(fakeBunker(sign), userPubkey, passThrough);
		expect(await signer.getPublicKey()).toBe(userPubkey);
		expect(sign).not.toHaveBeenCalled();
	});
});
