import {describe, expect, it, vi} from "vitest";

// Obsidian ships types only: the pending notice needs a Notice that can be hidden.
vi.mock("obsidian", () => ({
	Notice: class {
		hide() {}
	},
}));

// The manager builds its bunker with BunkerSigner.fromBunker; hand it a fake that refuses or signs.
const bunkerBehaviour = vi.hoisted(() => {
	const behaviour: {signEvent: (t: unknown) => Promise<unknown>} = {signEvent: () => Promise.resolve()};
	return behaviour;
});
vi.mock("nostr-tools/nip46", () => ({
	BunkerSigner: {
		fromBunker: () => ({
			signEvent: (t: unknown) => bunkerBehaviour.signEvent(t),
			logout: async () => {},
			close: async () => {},
			bp: {pubkey: "b".repeat(64), relays: ["wss://bunker.example"]},
		}),
	},
	createNostrConnectURI: () => "nostrconnect://fake",
	parseBunkerInput: async () => null,
}));

import {finalizeEvent, generateSecretKey, getPublicKey} from "nostr-tools";
import type NostrArticlePublishPlugin from "../main";
import {
	isConnectionEndedRefusal,
	isReplyMissed,
	isSignerProblem,
	SIGNER_ENDED_NOTICE,
	SIGNER_REPLY_MISSED_NOTICE,
	SignerConnectionEndedError,
	SignerReplyMissedError,
} from "../src/services/signer/errors";
import {SignerManager} from "../src/services/signer/SignerManager";
import {buildBlossomUploadAuth} from "../src/services/signer/events";

const NOT_CONNECTED = "Not connected: connect with a connection token first";
const EXPIRED = "This connection has expired";
const SUBSCRIPTION_CLOSED = "nostr-tools/nip46: subscription to the remote signer was closed";
const TIMED_OUT = 'nostr-tools/nip46: timeout after 60000ms waiting for "sign_event"';

describe("isConnectionEndedRefusal", () => {
	it("recognises Bancwr's refusals for an ended connection", () => {
		expect(isConnectionEndedRefusal(NOT_CONNECTED)).toBe(true);
		expect(isConnectionEndedRefusal(EXPIRED)).toBe(true);
		expect(isConnectionEndedRefusal(`  ${NOT_CONNECTED}\n`)).toBe(true);
	});

	it("leaves other refusals and failures alone", () => {
		for (const message of [
			"permission denied",
			"Too many new apps this hour: try again later",
			"This identity is not available in this bunker yet: it loads when the bunker restarts",
			"connection timed out",
			"Upload failed with status 401",
			"",
		]) {
			expect(isConnectionEndedRefusal(message)).toBe(false);
		}
	});
});

describe("SignerConnectionEndedError", () => {
	it("tells the writer what happened and what to do, and quotes the signer", () => {
		const error = new SignerConnectionEndedError(NOT_CONNECTED);
		expect(error.message).toContain(SIGNER_ENDED_NOTICE);
		expect(error.message).toContain("Settings → Nostrlish");
		expect(error.message).toContain(NOT_CONNECTED);
		expect(error.signerMessage).toBe(NOT_CONNECTED);
	});
});

describe("isReplyMissed", () => {
	it("recognises nostr-tools reporting an answer that never arrived", () => {
		expect(isReplyMissed(SUBSCRIPTION_CLOSED)).toBe(true);
		expect(isReplyMissed(TIMED_OUT)).toBe(true);
	});

	it("leaves refusals and other failures alone", () => {
		for (const message of [
			NOT_CONNECTED,
			"permission denied",
			'nostr-tools/nip46: failed to send "sign_event" to any relay: offline',
			"nostr-tools/nip46: signer was closed",
			"connection timed out",
			"",
		]) {
			expect(isReplyMissed(message)).toBe(false);
		}
	});
});

describe("SignerReplyMissedError", () => {
	it("tells the writer to try again, and keeps what nostr-tools said", () => {
		const error = new SignerReplyMissedError(TIMED_OUT);
		expect(error.message).toBe(SIGNER_REPLY_MISSED_NOTICE);
		expect(error.message).toContain("background");
		expect(error.signerMessage).toBe(TIMED_OUT);
		expect(isSignerProblem(error)).toBe(true);
		expect(isSignerProblem(new SignerConnectionEndedError(NOT_CONNECTED))).toBe(true);
		expect(isSignerProblem(new Error(TIMED_OUT))).toBe(false);
	});
});

describe("SignerManager after the signer ends the connection", () => {
	const session = {
		sessionId: "c".repeat(32),
		bunkerPubkey: "b".repeat(64),
		relays: ["wss://bunker.example"],
		userPubkey: "a".repeat(64),
		perms: [],
	};

	function managerWithSession(userPubkey = session.userPubkey) {
		const plugin = {
			configuration: {signer: {...session, userPubkey}},
			saveConfiguration: vi.fn(async () => {}),
			app: {
				secretStorage: {
					getSecret: () => "d".repeat(64),
					setSecret: vi.fn(),
				},
			},
		} as unknown as NostrArticlePublishPlugin;
		return {manager: new SignerManager(plugin), plugin};
	}

	const template = buildBlossomUploadAuth("e".repeat(64), 1_765_000_000, "a.png");

	it("reports remote-ended once the signer refuses, and keeps the session details", async () => {
		bunkerBehaviour.signEvent = async () => {
			throw new Error(NOT_CONNECTED);
		};
		const {manager} = managerWithSession();
		await manager.restore();
		expect(manager.status().kind).toBe("remote");

		await expect(manager.requireSigner().signEvent(template)).rejects.toBeInstanceOf(SignerConnectionEndedError);
		expect(manager.status()).toEqual({kind: "remote-ended", userPubkey: session.userPubkey, relays: session.relays});
		// The signer stays usable: a writer who reconnected in the signer itself can carry on.
		expect(manager.isReady()).toBe(true);
	});

	it("does not mark the connection ended for other failures", async () => {
		bunkerBehaviour.signEvent = async () => {
			throw new Error("permission denied");
		};
		const {manager} = managerWithSession();
		await manager.restore();
		await expect(manager.requireSigner().signEvent(template)).rejects.toThrow("permission denied");
		expect(manager.status().kind).toBe("remote");
	});

	it("reports a missed answer as that, without marking the connection ended", async () => {
		for (const message of [SUBSCRIPTION_CLOSED, TIMED_OUT]) {
			bunkerBehaviour.signEvent = async () => {
				throw new Error(message);
			};
			const {manager} = managerWithSession();
			await manager.restore();
			const failure = manager.requireSigner().signEvent(template);
			await expect(failure).rejects.toBeInstanceOf(SignerReplyMissedError);
			await expect(failure).rejects.toThrow(SIGNER_REPLY_MISSED_NOTICE);
			expect(manager.status().kind).toBe("remote");
			expect(manager.isReady()).toBe(true);
		}
	});

	it("keeps the ended state when a later answer goes missing", async () => {
		let failure = NOT_CONNECTED;
		bunkerBehaviour.signEvent = async () => {
			throw new Error(failure);
		};
		const {manager} = managerWithSession();
		await manager.restore();
		await expect(manager.requireSigner().signEvent(template)).rejects.toBeInstanceOf(SignerConnectionEndedError);
		failure = TIMED_OUT;
		await expect(manager.requireSigner().signEvent(template)).rejects.toBeInstanceOf(SignerReplyMissedError);
		expect(manager.status().kind).toBe("remote-ended");
	});

	it("clears the ended state once the signer answers again, after the writer reconnected in it", async () => {
		const userKey = generateSecretKey();
		let refuse = true;
		bunkerBehaviour.signEvent = async (t) => {
			if (refuse) throw new Error(NOT_CONNECTED);
			return finalizeEvent(t as Parameters<typeof finalizeEvent>[0], userKey);
		};
		const {manager} = managerWithSession(getPublicKey(userKey));
		await manager.restore();
		await expect(manager.requireSigner().signEvent(template)).rejects.toBeInstanceOf(SignerConnectionEndedError);
		expect(manager.status().kind).toBe("remote-ended");

		refuse = false;
		await manager.requireSigner().signEvent(template);
		expect(manager.status().kind).toBe("remote");
	});

	it("ignores a signer that was replaced since", async () => {
		const userKey = generateSecretKey();
		bunkerBehaviour.signEvent = async () => {
			throw new Error(NOT_CONNECTED);
		};
		const {manager} = managerWithSession(getPublicKey(userKey));
		await manager.restore();
		const old = manager.requireSigner();
		await manager.restore();
		await expect(old.signEvent(template)).rejects.toBeInstanceOf(SignerConnectionEndedError);
		expect(manager.status().kind).toBe("remote");
	});

	it("clears the ended state when the session is restored or disconnected", async () => {
		bunkerBehaviour.signEvent = async () => {
			throw new Error(EXPIRED);
		};
		const {manager, plugin} = managerWithSession();
		await manager.restore();
		await expect(manager.requireSigner().signEvent(template)).rejects.toThrow(SIGNER_ENDED_NOTICE);
		expect(manager.status().kind).toBe("remote-ended");

		await manager.restore();
		expect(manager.status().kind).toBe("remote");

		await expect(manager.requireSigner().signEvent(template)).rejects.toThrow(SIGNER_ENDED_NOTICE);
		await manager.disconnect();
		expect(plugin.configuration.signer).toBeNull();
		expect(manager.status().kind).toBe("none");
	});
});
