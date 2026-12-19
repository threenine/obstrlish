import NostrArticlePublishPlugin from "../../main";
import {SimplePool, verifyEvent} from "nostr-tools";
import type {Event, EventTemplate, Filter, VerifiedEvent} from "nostr-tools";
import {ArticleFields, buildArticleEvent, KIND_LONG_FORM} from "./signer/events";
import {DISCOVERY_RELAYS, KIND_RELAY_LIST, lookupResult, relayLabel, RelayListResult, uniqueRelays} from "./relayList";
import {
	buildBlankDraftWrap,
	buildDraftEvent,
	buildDraftWrap,
	isRelayLogin,
	KIND_PRIVATE_RELAYS,
	laterThan,
	latestBy,
	parsePrivateRelays,
} from "./drafts";

/** How long to wait for a relay to connect when looking up the relay list. */
const LOOKUP_CONNECT_TIMEOUT_MS = 4_000;
/** How long to wait for a relay to answer the relay list query. */
const LOOKUP_QUERY_TIMEOUT_MS = 4_000;
/** How long to wait for one relay to accept an article. */
const PUBLISH_TIMEOUT_MS = 15_000;
/** How long to wait when a relay may ask for a login, which the writer approves in their signer. */
const LOGIN_PUBLISH_TIMEOUT_MS = 90_000;

type PoolRelay = Awaited<ReturnType<SimplePool["ensureRelay"]>>;

/** What a lookup of the writer's private relay list (NIP-37, kind 10013) found. */
export type PrivateRelaysResult =
	/** The relays private drafts go to. Never empty. */
	| { kind: "ok"; relays: string[] }
	/** The writer has no private relay list, or it names no relays. */
	| { kind: "none" }
	/** There may be a list, but it could not be looked up or read. Drafts are not sent anywhere. */
	| { kind: "unreadable"; reason: string };

/** What a check for an article already published at an address found. */
export interface ExistingArticleCheck {
	/** True when a relay holds a kind 30023 from the writer with the identifier. */
	found: boolean;
	/** The relays that finished the query. When none did, `found` says nothing. */
	answeredBy: string[];
}

/** Which relays accepted a published event. */
export interface PublishOutcome {
	/** True when at least one relay accepted the event. */
	success: boolean;
	accepted: string[];
	failed: string[];
	/** The signed event that was sent. */
	event: VerifiedEvent;
}

/**
 * Talks to Nostr relays. Articles go only to the write relays in the writer's NIP-65 relay list
 * (kind 10002). Nostrlish keeps no publishing relay list of its own and holds no connection open
 * between lookups and publishes.
 *
 * Every lookup and every publish uses its own pool, so one operation never closes a connection
 * another is still waiting on.
 */
export default class NostrService {
	private readonly pools = new Set<SimplePool>();
	private lastLookup: { pubkey: string; result: RelayListResult } | null = null;
	/** Private relay lists already decrypted in this session, by event id, to spare a signer prompt. */
	private readonly privateRelays = new Map<string, string[]>();

	constructor(private readonly plugin: NostrArticlePublishPlugin) {}

	/** The result of the last lookup for `pubkey` in this session, or null if there was none. */
	lastRelayList(pubkey: string): RelayListResult | null {
		return this.lastLookup && this.lastLookup.pubkey === pubkey ? this.lastLookup.result : null;
	}

	/**
	 * Looks up the write relays in the relay list of `pubkey`. The list is asked for on the signer
	 * relays and the discovery relays; those are never published to unless the list names them.
	 */
	async fetchWriteRelays(pubkey: string): Promise<RelayListResult> {
		let result: RelayListResult;
		try {
			result = await this.withPool((pool) => this.lookUp(pool, pubkey));
		} catch (error) {
			console.error("Nostrlish: looking up the relay list failed", error);
			result = {kind: "unreachable"};
		}
		this.lastLookup = {pubkey, result};
		return result;
	}

	private async lookUp(pool: SimplePool, pubkey: string): Promise<RelayListResult> {
		const lookupRelays = uniqueRelays([...this.signerRelays(), ...DISCOVERY_RELAYS]);
		const found = await this.query(pool, lookupRelays, {kinds: [KIND_RELAY_LIST], authors: [pubkey]});
		return lookupResult(found.events, pubkey, found.answeredBy.length > 0);
	}

	private signerRelays(): string[] {
		const status = this.plugin.signerManager.status();
		return status.kind === "remote" || status.kind === "remote-ended" ? status.relays : [];
	}

	/** Asks every relay for the events matching `filter`. `answeredBy` names the relays that finished the query. */
	private async query(pool: SimplePool, relays: string[], filter: Filter): Promise<{ answeredBy: string[]; events: Event[] }> {
		const answers = await Promise.all(
			relays.map(async (url) => {
				let relay: PoolRelay;
				try {
					relay = await pool.ensureRelay(url, {connectionTimeout: LOOKUP_CONNECT_TIMEOUT_MS});
				} catch {
					return {answered: false, events: [] as Event[]};
				}
				return queryRelay(relay, filter, LOOKUP_QUERY_TIMEOUT_MS);
			}),
		);
		return {
			answeredBy: relays.filter((_, i) => answers[i].answered),
			events: answers.flatMap((answer) => answer.events).filter((event) => verifyEvent(event)),
		};
	}

	/**
	 * Looks up the relays the writer keeps private content on (kind 10013). The list is encrypted to
	 * the writer's own key, so reading it asks the signer to decrypt it. It is published to the
	 * writer's write relays, so those are asked first, with the lookup relays.
	 *
	 * When a list exists but cannot be read, the result is "unreadable", never "none": a draft must
	 * not fall back to other relays because the private list could not be opened.
	 *
	 * The list is kept on the write relays, so only they can say the writer has none. "none" needs
	 * every write relay to have answered. An empty answer from some other relay proves nothing: the
	 * write relay holding the list may simply not have answered in time.
	 */
	async fetchPrivateRelays(pubkey: string, writeRelays: string[]): Promise<PrivateRelaysResult> {
		try {
			const lookupRelays = uniqueRelays([...writeRelays, ...this.signerRelays(), ...DISCOVERY_RELAYS]);
			const found = await this.withPool((pool) =>
				this.query(pool, lookupRelays, {kinds: [KIND_PRIVATE_RELAYS], authors: [pubkey]}));
			const list = latestBy(found.events, KIND_PRIVATE_RELAYS, pubkey);
			if (list === null) {
				const required = uniqueRelays(writeRelays);
				const silent = required.filter((url) => !found.answeredBy.includes(url));
				if (required.length === 0 || silent.length > 0) {
					const which = silent.length > 0 ? ` ${silent.map(relayLabel).join(", ")} did not answer.` : "";
					return {
						kind: "unreadable",
						reason: `Nostrlish could not check all of your write relays for a private relay list.${which} Try again.`,
					};
				}
				return {kind: "none"};
			}
			if (list.content === "") {
				return {kind: "none"};
			}
			let relays = this.privateRelays.get(list.id);
			if (relays === undefined) {
				const signer = this.plugin.signerManager.requireSigner();
				relays = parsePrivateRelays(await signer.nip44DecryptFromSelf(list.content));
				this.privateRelays.set(list.id, relays);
			}
			return relays.length > 0 ? {kind: "ok", relays} : {kind: "none"};
		} catch (error) {
			console.error("Nostrlish: reading the private relay list failed", error);
			return {kind: "unreadable", reason: error instanceof Error ? error.message : String(error)};
		}
	}

	/**
	 * Asks `relays`, the writer's write relays, whether `pubkey` already has a kind 30023 article
	 * with the `d` identifier `identifier`. Publishing a new article there would replace it. Events
	 * that do not match the address exactly are ignored, whatever the relay sends.
	 */
	async findArticle(pubkey: string, identifier: string, relays: string[]): Promise<ExistingArticleCheck> {
		const targets = uniqueRelays(relays);
		if (targets.length === 0) {
			return {found: false, answeredBy: []};
		}
		try {
			const result = await this.withPool((pool) =>
				this.query(pool, targets, {kinds: [KIND_LONG_FORM], authors: [pubkey], "#d": [identifier]}));
			const found = result.events.some((event) => event.kind === KIND_LONG_FORM && event.pubkey === pubkey
				&& event.tags.some((tag) => tag[0] === "d" && tag[1] === identifier));
			return {found, answeredBy: result.answeredBy};
		} catch (error) {
			console.error("Nostrlish: checking for an existing article failed", error);
			return {found: false, answeredBy: []};
		}
	}

	/**
	 * Signs the article and sends it to `relays`, the write relays from the writer's relay list.
	 * `article` carries the `d` identifier: a new one for a new article, or the stored one, with the
	 * first publication time, to publish an edit. Nothing is signed when `relays` is empty.
	 */
	async publish(article: ArticleFields, relays: string[]): Promise<PublishOutcome> {
		const targets = uniqueRelays(relays);
		if (targets.length === 0) {
			throw new Error("There are no relays to publish to. Set your relay list in a Nostr client first.");
		}
		if (article.identifier.trim() === "") {
			throw new Error("The article has no identifier.");
		}

		const signer = this.plugin.signerManager.requireSigner();
		const template = buildArticleEvent(article, Math.floor(Date.now() / 1000));
		const event = await signer.signEvent(template);

		return this.send(targets, event, false);
	}

	/**
	 * Saves the article as a private draft (NIP-37): the unsigned article event, encrypted by the
	 * signer to the writer's own key, inside a kind 31234 wrap. No kind 30023 event is published.
	 * Nothing is sent if the signer refuses to encrypt or sign.
	 *
	 * `previousSavedAt` is when the draft this one replaces was saved, if there is one, so the new
	 * wrap is always dated after it.
	 */
	async saveDraft(article: ArticleFields, relays: string[], previousSavedAt: number | null = null): Promise<PublishOutcome> {
		const targets = this.draftTargets(relays, article.identifier);
		const signer = this.plugin.signerManager.requireSigner();
		const now = laterThan(Math.floor(Date.now() / 1000), previousSavedAt);
		const draft = buildDraftEvent(article, await signer.getPublicKey(), now);
		const encrypted = await signer.nip44EncryptToSelf(JSON.stringify(draft));
		const event = await signer.signEvent(buildDraftWrap(article.identifier, encrypted, now));
		return this.send(targets, event, true);
	}

	/**
	 * Marks the draft `identifier` as deleted, by replacing its wrap with a blank one (NIP-37), dated
	 * after the wrap it replaces. `failed` in the outcome names the relays that still hold the draft.
	 */
	async clearDraft(identifier: string, relays: string[], savedAt: number | null = null): Promise<PublishOutcome> {
		const targets = this.draftTargets(relays, identifier);
		const signer = this.plugin.signerManager.requireSigner();
		const now = laterThan(Math.floor(Date.now() / 1000), savedAt);
		const event = await signer.signEvent(buildBlankDraftWrap(identifier, now));
		return this.send(targets, event, true);
	}

	private draftTargets(relays: string[], identifier: string): string[] {
		const targets = uniqueRelays(relays);
		if (targets.length === 0) {
			throw new Error("There are no relays to save the draft to.");
		}
		if (identifier.trim() === "") {
			throw new Error("The draft has no identifier.");
		}
		return targets;
	}

	/**
	 * Sends a signed event to `targets` and reports which accepted it. With `login`, a relay that
	 * asks the writer to log in first (NIP-42) is answered: private relays usually do. The login is
	 * signed only for a relay in `targets`.
	 */
	private send(targets: string[], event: VerifiedEvent, login: boolean): Promise<PublishOutcome> {
		const onauth = login
			? async (template: EventTemplate) => {
				if (!isRelayLogin(template, targets)) {
					throw new Error("A relay asked for a login Nostrlish will not sign.");
				}
				return this.plugin.signerManager.requireSigner().signEvent(template);
			}
			: undefined;
		return this.withPool(async (pool) => {
			const results = await Promise.all(
				pool
					.publish(targets, event, {maxWait: PUBLISH_TIMEOUT_MS, onauth})
					.map((sending, i) => succeeded(withTimeout(sending, login ? LOGIN_PUBLISH_TIMEOUT_MS : PUBLISH_TIMEOUT_MS), (reason) => {
						console.error(`Nostrlish: ${targets[i]} did not accept the event`, reason);
					})),
			);
			const accepted = targets.filter((_, i) => results[i]);
			const failed = targets.filter((_, i) => !results[i]);
			return {success: accepted.length > 0, accepted, failed, event};
		});
	}

	/** Closes every relay connection, for plugin unload. */
	close(): void {
		for (const pool of this.pools) {
			pool.destroy();
		}
		this.pools.clear();
	}

	/** Runs one operation with a pool of its own and closes that pool's connections afterwards. */
	private async withPool<T>(work: (pool: SimplePool) => Promise<T>): Promise<T> {
		const pool = new SimplePool();
		this.pools.add(pool);
		try {
			return await work(pool);
		} finally {
			this.pools.delete(pool);
			pool.destroy();
		}
	}
}

/**
 * Asks one relay for the events matching `filter`. `answered` is true only when the relay finished
 * the query (EOSE). A relay that closes the subscription or does not answer in time has not told
 * us the list is empty, so it does not count as an answer.
 */
function queryRelay(relay: PoolRelay, filter: Filter, maxWait: number): Promise<{ answered: boolean; events: Event[] }> {
	return new Promise((resolve) => {
		const events: Event[] = [];
		let done = false;
		let subscription: { close(): void } | undefined;
		const finish = (answered: boolean) => {
			if (done) return;
			done = true;
			window.clearTimeout(timer);
			resolve({answered, events});
			try {
				subscription?.close();
			} catch {
				// The relay connection is already gone.
			}
		};
		const timer = window.setTimeout(() => finish(false), maxWait);
		try {
			subscription = relay.subscribe([filter], {
				onevent: (event) => events.push(event),
				oneose: () => finish(true),
				onclose: () => finish(false),
				// nostr-tools reports its own EOSE timeout as an EOSE. Keep it out of the way so a
				// silent relay is not mistaken for one that answered.
				eoseTimeout: maxWait * 2,
			});
			if (done) subscription.close();
		} catch {
			finish(false);
		}
	});
}

/** Resolves to true when `work` resolves and false when it rejects. */
function succeeded(work: Promise<unknown>, onFailure?: (reason: unknown) => void): Promise<boolean> {
	return work.then(
		() => true,
		(reason) => {
			onFailure?.(reason);
			return false;
		},
	);
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = window.setTimeout(() => reject(new Error("timed out")), ms);
		work.then(
			(value) => {
				window.clearTimeout(timer);
				resolve(value);
			},
			(error) => {
				window.clearTimeout(timer);
				reject(error instanceof Error ? error : new Error(String(error)));
			},
		);
	});
}
