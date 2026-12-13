import {beforeEach, describe, expect, it, vi} from "vitest";
import {finalizeEvent, generateSecretKey, getPublicKey} from "nostr-tools";
import type {Event, EventTemplate, VerifiedEvent} from "nostr-tools";
import * as nip44 from "nostr-tools/nip44";
import {makeAuthEvent} from "nostr-tools/nip42";

// The relays are faked: what was sent where is recorded, and stored events are served back.
type OnAuth = (template: EventTemplate) => Promise<VerifiedEvent>;
const network = {
	sent: [] as { relays: string[]; event: Event; onauth?: OnAuth }[],
	stored: [] as Event[],
	reachable: true,
	refuse: false,
};

vi.mock("nostr-tools", async (importOriginal) => {
	const original = await importOriginal<typeof import("nostr-tools")>();
	class FakePool {
		publish(relays: string[], event: Event, params?: { onauth?: OnAuth }) {
			network.sent.push({relays, event, onauth: params?.onauth});
			return relays.map(() => (network.refuse ? Promise.reject(new Error("blocked")) : Promise.resolve("")));
		}
		async ensureRelay() {
			if (!network.reachable) throw new Error("connection failed");
			return {
				subscribe(_filters: unknown, params: { onevent(event: Event): void; oneose(): void }) {
					queueMicrotask(() => {
						network.stored.forEach((event) => params.onevent(event));
						params.oneose();
					});
					return {close() {}};
				},
			};
		}
		destroy() {}
	}
	return {...original, SimplePool: FakePool};
});

import NostrService from "../src/services/NostrService";
import {KIND_DRAFT_WRAP, KIND_PRIVATE_RELAYS} from "../src/services/drafts";
import {KIND_LONG_FORM} from "../src/services/signer/events";
import type {PublishSigner} from "../src/services/signer/PublishSigner";

const secret = generateSecretKey();
const pubkey = getPublicKey(secret);
const conversationKey = nip44.getConversationKey(secret, pubkey);
const WRITE_RELAYS = ["wss://write.example/"];
const PRIVATE_RELAYS = ["wss://private.example/"];
const article = {content: "# Secret plans", summary: "Not ready", image: "", title: "Secret plans", tags: ["nostr"], identifier: "abc12345"};

/** A signer holding a real key, as a remote signer would, with switches to make it refuse. */
function fakeSigner(refuse: { encrypt?: boolean; decrypt?: boolean; sign?: boolean } = {}) {
	const calls = {encrypt: 0, decrypt: 0, signed: [] as number[]};
	const signer: PublishSigner = {
		getPublicKey: async () => pubkey,
		signEvent: async (template) => {
			if (refuse.sign) throw new Error("signer refused to sign");
			calls.signed.push(template.kind);
			return finalizeEvent(template, secret);
		},
		nip44EncryptToSelf: async (plaintext) => {
			if (refuse.encrypt) throw new Error("signer refused to encrypt");
			calls.encrypt++;
			return nip44.encrypt(plaintext, conversationKey);
		},
		nip44DecryptFromSelf: async (ciphertext) => {
			if (refuse.decrypt) throw new Error("signer refused to decrypt");
			calls.decrypt++;
			return nip44.decrypt(ciphertext, conversationKey);
		},
		close: async () => {},
	};
	return {signer, calls};
}

function serviceWith(signer: PublishSigner): NostrService {
	const plugin = {signerManager: {requireSigner: () => signer, status: () => ({kind: "none"})}};
	return new NostrService(plugin as never);
}

function privateRelayList(relays: string[], overrides: { secret?: Uint8Array; created_at?: number; content?: string } = {}): Event {
	const key = overrides.secret ?? secret;
	const content = overrides.content ?? nip44.encrypt(
		JSON.stringify(relays.map((url) => ["relay", url])),
		nip44.getConversationKey(key, getPublicKey(key)),
	);
	return finalizeEvent({kind: KIND_PRIVATE_RELAYS, created_at: overrides.created_at ?? 1_765_000_000, tags: [], content}, key);
}

beforeEach(() => {
	network.sent = [];
	network.stored = [];
	network.reachable = true;
	network.refuse = false;
	vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("saveDraft", () => {
	it("publishes one kind 31234 wrap, to the given relays only, and no kind 30023", async () => {
		const {signer} = fakeSigner();
		const outcome = await serviceWith(signer).saveDraft(article, PRIVATE_RELAYS);

		expect(outcome.success).toBe(true);
		expect(outcome.accepted).toEqual(PRIVATE_RELAYS);
		expect(network.sent).toHaveLength(1);
		expect(network.sent[0].relays).toEqual(PRIVATE_RELAYS);
		expect(network.sent[0].event.kind).toBe(KIND_DRAFT_WRAP);
		expect(network.sent.some((sent) => sent.event.kind === KIND_LONG_FORM)).toBe(false);
		expect(outcome.event.id).toBe(network.sent[0].event.id);
	});

	it("sends d, k and expiration, with content only the writer can decrypt to the unsigned article", async () => {
		const {signer} = fakeSigner();
		await serviceWith(signer).saveDraft(article, PRIVATE_RELAYS);
		const wrap = network.sent[0].event;

		expect(wrap.pubkey).toBe(pubkey);
		expect(wrap.tags).toContainEqual(["d", "abc12345"]);
		expect(wrap.tags).toContainEqual(["k", "30023"]);
		expect(wrap.tags.some((tag) => tag[0] === "expiration")).toBe(true);
		expect(JSON.stringify(wrap)).not.toContain("Secret plans");

		const draft = JSON.parse(nip44.decrypt(wrap.content, conversationKey));
		expect(draft.kind).toBe(KIND_LONG_FORM);
		expect(draft.pubkey).toBe(pubkey);
		expect(draft.content).toBe("# Secret plans");
		expect(draft.tags).toContainEqual(["d", "abc12345"]);
		expect(draft).not.toHaveProperty("sig");
	});

	it("publishes nothing when the signer refuses to encrypt", async () => {
		const {signer, calls} = fakeSigner({encrypt: true});
		await expect(serviceWith(signer).saveDraft(article, PRIVATE_RELAYS)).rejects.toThrow("refused to encrypt");
		expect(network.sent).toEqual([]);
		expect(calls.signed).toEqual([]);
	});

	it("publishes nothing when the signer refuses to sign", async () => {
		const {signer} = fakeSigner({sign: true});
		await expect(serviceWith(signer).saveDraft(article, PRIVATE_RELAYS)).rejects.toThrow("refused to sign");
		expect(network.sent).toEqual([]);
	});

	it("reports failure when no relay accepts the draft", async () => {
		network.refuse = true;
		const outcome = await serviceWith(fakeSigner().signer).saveDraft(article, PRIVATE_RELAYS);
		expect(outcome.success).toBe(false);
		expect(outcome.failed).toEqual(PRIVATE_RELAYS);
	});

	it("refuses to save with no relays or no identifier, before asking the signer", async () => {
		const {signer, calls} = fakeSigner();
		await expect(serviceWith(signer).saveDraft(article, [])).rejects.toThrow();
		await expect(serviceWith(signer).saveDraft({...article, identifier: ""}, PRIVATE_RELAYS)).rejects.toThrow();
		expect(calls.encrypt).toBe(0);
		expect(network.sent).toEqual([]);
	});
});

describe("relay login while saving a draft", () => {
	it("signs a login for a relay the draft is going to", async () => {
		const {signer, calls} = fakeSigner();
		await serviceWith(signer).saveDraft(article, PRIVATE_RELAYS);
		const onauth = network.sent[0].onauth as OnAuth;

		const login = await onauth(makeAuthEvent("wss://private.example/", "challenge-1"));
		expect(login.kind).toBe(22242);
		expect(login.pubkey).toBe(pubkey);
		expect(calls.signed).toEqual([KIND_DRAFT_WRAP, 22242]);
	});

	it("refuses a login for any other relay, and anything that is not a login", async () => {
		const {signer, calls} = fakeSigner();
		await serviceWith(signer).saveDraft(article, PRIVATE_RELAYS);
		const onauth = network.sent[0].onauth as OnAuth;

		await expect(onauth(makeAuthEvent("wss://elsewhere.example/", "challenge-1"))).rejects.toThrow(/will not sign/);
		await expect(onauth({kind: 1, created_at: 1, tags: [], content: "hello"})).rejects.toThrow(/will not sign/);
		expect(calls.signed).toEqual([KIND_DRAFT_WRAP]);
	});

	it("is not offered when publishing an article", async () => {
		await serviceWith(fakeSigner().signer).publish(article, WRITE_RELAYS);
		expect(network.sent).toHaveLength(1);
		expect(network.sent[0].event.kind).toBe(KIND_LONG_FORM);
		expect(network.sent[0].onauth).toBeUndefined();
	});
});

describe("clearDraft", () => {
	it("publishes a blank wrap under the same identifier", async () => {
		const outcome = await serviceWith(fakeSigner().signer).clearDraft("abc12345", PRIVATE_RELAYS);
		const wrap = network.sent[0].event;

		expect(outcome.success).toBe(true);
		expect(network.sent).toHaveLength(1);
		expect(network.sent[0].relays).toEqual(PRIVATE_RELAYS);
		expect(wrap.kind).toBe(KIND_DRAFT_WRAP);
		expect(wrap.content).toBe("");
		expect(wrap.tags).toContainEqual(["d", "abc12345"]);
		expect(wrap.tags).toContainEqual(["k", "30023"]);
	});
});

describe("fetchPrivateRelays", () => {
	it("returns the relays of the writer's kind 10013 list", async () => {
		network.stored = [privateRelayList(["wss://private.example", "wss://vault.example"])];
		const result = await serviceWith(fakeSigner().signer).fetchPrivateRelays(pubkey, WRITE_RELAYS);
		expect(result).toEqual({kind: "ok", relays: ["wss://private.example/", "wss://vault.example/"]});
	});

	it("uses the newest list and ignores lists by other authors", async () => {
		const stranger = generateSecretKey();
		network.stored = [
			privateRelayList(["wss://old.example"], {created_at: 100}),
			privateRelayList(["wss://new.example"], {created_at: 200}),
			privateRelayList(["wss://forged.example"], {secret: stranger, created_at: 999}),
		];
		const result = await serviceWith(fakeSigner().signer).fetchPrivateRelays(pubkey, WRITE_RELAYS);
		expect(result).toEqual({kind: "ok", relays: ["wss://new.example/"]});
	});

	it("reports no list when the writer has none, or it is empty", async () => {
		const service = serviceWith(fakeSigner().signer);
		expect(await service.fetchPrivateRelays(pubkey, WRITE_RELAYS)).toEqual({kind: "none"});
		network.stored = [privateRelayList([])];
		expect(await service.fetchPrivateRelays(pubkey, WRITE_RELAYS)).toEqual({kind: "none"});
		network.stored = [privateRelayList([], {content: ""})];
		expect(await service.fetchPrivateRelays(pubkey, WRITE_RELAYS)).toEqual({kind: "none"});
	});

	it("reports unreadable, not none, when the signer refuses to decrypt the list", async () => {
		network.stored = [privateRelayList(["wss://private.example"])];
		const result = await serviceWith(fakeSigner({decrypt: true}).signer).fetchPrivateRelays(pubkey, WRITE_RELAYS);
		expect(result.kind).toBe("unreadable");
	});

	it("reports unreadable when the list does not decrypt to a list of tags", async () => {
		network.stored = [privateRelayList([], {content: nip44.encrypt("not json", conversationKey)})];
		const result = await serviceWith(fakeSigner().signer).fetchPrivateRelays(pubkey, WRITE_RELAYS);
		expect(result.kind).toBe("unreadable");
	});

	it("reports unreadable when no relay can be reached", async () => {
		network.reachable = false;
		const result = await serviceWith(fakeSigner().signer).fetchPrivateRelays(pubkey, WRITE_RELAYS);
		expect(result.kind).toBe("unreadable");
	});

	it("decrypts a list once per session", async () => {
		network.stored = [privateRelayList(["wss://private.example"])];
		const {signer, calls} = fakeSigner();
		const service = serviceWith(signer);
		await service.fetchPrivateRelays(pubkey, WRITE_RELAYS);
		await service.fetchPrivateRelays(pubkey, WRITE_RELAYS);
		expect(calls.decrypt).toBe(1);
	});
});
