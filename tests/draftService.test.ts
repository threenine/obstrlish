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
	/** Relays that cannot be reached, while the rest can. */
	down: [] as string[],
	/** Relays that answer with nothing, whatever is stored elsewhere. */
	empty: [] as string[],
	refuse: false,
	/** Relays that refuse what is sent to them, while the rest accept. */
	refusing: [] as string[],
};

vi.mock("nostr-tools", async (importOriginal) => {
	const original = await importOriginal<typeof import("nostr-tools")>();
	class FakePool {
		publish(relays: string[], event: Event, params?: { onauth?: OnAuth }) {
			network.sent.push({relays, event, onauth: params?.onauth});
			return relays.map((url) => (network.refuse || network.refusing.includes(url) ? Promise.reject(new Error("blocked")) : Promise.resolve("")));
		}
		async ensureRelay(url: string) {
			if (!network.reachable || network.down.includes(url)) throw new Error("connection failed");
			return {
				subscribe(_filters: unknown, params: { onevent(event: Event): void; oneose(): void }) {
					queueMicrotask(() => {
						if (!network.empty.includes(url)) network.stored.forEach((event) => params.onevent(event));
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
	network.down = [];
	network.empty = [];
	network.refuse = false;
	network.refusing = [];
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

		const draft = JSON.parse(nip44.decrypt(wrap.content, conversationKey)) as EventTemplate & {pubkey: string};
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

	it("dates a draft that replaces another after the one it replaces", async () => {
		const future = Math.floor(Date.now() / 1000) + 600;
		await serviceWith(fakeSigner().signer).saveDraft(article, PRIVATE_RELAYS, future);
		const wrap = network.sent[0].event;
		expect(wrap.created_at).toBe(future + 1);
		expect((JSON.parse(nip44.decrypt(wrap.content, conversationKey)) as EventTemplate).created_at).toBe(future + 1);
	});

	it("uses the current time for a first save", async () => {
		const before = Math.floor(Date.now() / 1000);
		await serviceWith(fakeSigner().signer).saveDraft(article, PRIVATE_RELAYS);
		expect(network.sent[0].event.created_at).toBeGreaterThanOrEqual(before);
		expect(network.sent[0].event.created_at).toBeLessThanOrEqual(before + 5);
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

describe("clearDraft on several relays", () => {
	const HOLDERS = ["wss://private.example/", "wss://vault.example/"];

	it("names the relays that still hold the draft when one refuses the blank wrap", async () => {
		network.refusing = ["wss://vault.example/"];
		const outcome = await serviceWith(fakeSigner().signer).clearDraft("abc12345", HOLDERS);
		expect(outcome.accepted).toEqual(["wss://private.example/"]);
		expect(outcome.failed).toEqual(["wss://vault.example/"]);
	});

	it("has no failed relays when every holder takes the blank wrap", async () => {
		const outcome = await serviceWith(fakeSigner().signer).clearDraft("abc12345", HOLDERS);
		expect(outcome.failed).toEqual([]);
	});

	it("dates the blank wrap after the draft it removes", async () => {
		const savedAt = Math.floor(Date.now() / 1000) + 600;
		await serviceWith(fakeSigner().signer).clearDraft("abc12345", HOLDERS, savedAt);
		expect(network.sent[0].event.created_at).toBe(savedAt + 1);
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

	it("does not take an empty answer from another relay as proof there is no list, when a write relay is silent", async () => {
		// The write relay holding the list cannot be reached; discovery relays answer with nothing.
		network.stored = [privateRelayList(["wss://private.example"])];
		network.down = ["wss://write.example/"];
		network.empty = ["wss://purplepag.es/", "wss://relay.damus.io/", "wss://relay.primal.net/", "wss://nos.lol/"];
		const result = await serviceWith(fakeSigner().signer).fetchPrivateRelays(pubkey, WRITE_RELAYS);
		expect(result.kind).toBe("unreadable");
		expect(result.kind === "unreadable" && result.reason).toContain("wss://write.example");
	});

	it("needs every write relay to answer before it reports no list", async () => {
		const writeRelays = ["wss://write.example/", "wss://second.example/"];
		network.down = ["wss://second.example/"];
		const service = serviceWith(fakeSigner().signer);
		expect((await service.fetchPrivateRelays(pubkey, writeRelays)).kind).toBe("unreadable");
		network.down = [];
		expect(await service.fetchPrivateRelays(pubkey, writeRelays)).toEqual({kind: "none"});
	});

	it("still uses a list it found, even if another write relay is silent", async () => {
		network.stored = [privateRelayList(["wss://private.example"])];
		network.down = ["wss://second.example/"];
		const result = await serviceWith(fakeSigner().signer).fetchPrivateRelays(pubkey, ["wss://write.example/", "wss://second.example/"]);
		expect(result).toEqual({kind: "ok", relays: ["wss://private.example/"]});
	});

	it("cannot report no list without any write relay to ask", async () => {
		expect((await serviceWith(fakeSigner().signer).fetchPrivateRelays(pubkey, [])).kind).toBe("unreadable");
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

describe("findArticle", () => {
	const articleAt = (identifier: string, key = secret, kind = KIND_LONG_FORM): Event =>
		finalizeEvent({kind, created_at: 1_765_000_000, tags: [["d", identifier]], content: "# Earlier"}, key);

	it("finds the writer's article with the identifier on the write relays", async () => {
		network.stored = [articleAt("web-of-trust")];
		const check = await serviceWith(fakeSigner().signer).findArticle(pubkey, "web-of-trust", WRITE_RELAYS);
		expect(check).toEqual({found: true, answeredBy: WRITE_RELAYS});
	});

	it("ignores articles at another address, whatever the relay sends", async () => {
		network.stored = [
			articleAt("other-article"),
			articleAt("web-of-trust", generateSecretKey()),
			articleAt("web-of-trust", secret, KIND_DRAFT_WRAP),
		];
		const check = await serviceWith(fakeSigner().signer).findArticle(pubkey, "web-of-trust", WRITE_RELAYS);
		expect(check).toEqual({found: false, answeredBy: WRITE_RELAYS});
	});

	it("says no relay answered when none could be reached", async () => {
		network.stored = [articleAt("web-of-trust")];
		network.reachable = false;
		const check = await serviceWith(fakeSigner().signer).findArticle(pubkey, "web-of-trust", WRITE_RELAYS);
		expect(check).toEqual({found: false, answeredBy: []});
	});

	it("names only the relays that answered", async () => {
		network.down = ["wss://down.example/"];
		const check = await serviceWith(fakeSigner().signer).findArticle(pubkey, "web-of-trust", [...WRITE_RELAYS, "wss://down.example/"]);
		expect(check).toEqual({found: false, answeredBy: WRITE_RELAYS});
	});

	it("signs nothing and sends nothing", async () => {
		const {signer, calls} = fakeSigner();
		await serviceWith(signer).findArticle(pubkey, "web-of-trust", WRITE_RELAYS);
		expect(calls.signed).toEqual([]);
		expect(network.sent).toEqual([]);
	});
});
