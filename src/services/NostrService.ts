import NostrArticlePublishPlugin from "../../main";
import {SimplePool, verifyEvent} from "nostr-tools";
import type {Event, Filter, VerifiedEvent} from "nostr-tools";
import {ArticleFields, buildArticleEvent} from "./signer/events";
import {DISCOVERY_RELAYS, KIND_RELAY_LIST, lookupResult, RelayListResult, uniqueRelays} from "./relayList";

/** How long to wait for a relay to connect when looking up the relay list. */
const LOOKUP_CONNECT_TIMEOUT_MS = 4_000;
/** How long to wait for a relay to answer the relay list query. */
const LOOKUP_QUERY_TIMEOUT_MS = 4_000;
/** How long to wait for one relay to accept an article. */
const PUBLISH_TIMEOUT_MS = 15_000;

type PoolRelay = Awaited<ReturnType<SimplePool["ensureRelay"]>>;

/** Which relays accepted a published article. */
export interface PublishOutcome {
	/** True when at least one relay accepted the article. */
	success: boolean;
	accepted: string[];
	failed: string[];
	/** The signed article event that was sent. */
	event: VerifiedEvent;
}

/**
 * Talks to Nostr relays. Articles go only to the write relays in the writer's NIP-65 relay list
 * (kind 10002). Obstrlish keeps no publishing relay list of its own and holds no connection open
 * between lookups and publishes.
 *
 * Every lookup and every publish uses its own pool, so one operation never closes a connection
 * another is still waiting on.
 */
export default class NostrService {
	private readonly pools = new Set<SimplePool>();
	private lastLookup: { pubkey: string; result: RelayListResult } | null = null;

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
			console.error("Obstrlish: looking up the relay list failed", error);
			result = {kind: "unreachable"};
		}
		this.lastLookup = {pubkey, result};
		return result;
	}

	private async lookUp(pool: SimplePool, pubkey: string): Promise<RelayListResult> {
		const status = this.plugin.signerManager.status();
		const signerRelays = status.kind === "remote" ? status.relays : [];
		const lookupRelays = uniqueRelays([...signerRelays, ...DISCOVERY_RELAYS]);
		const filter: Filter = {kinds: [KIND_RELAY_LIST], authors: [pubkey]};

		const answers = await Promise.all(
			lookupRelays.map(async (url) => {
				let relay: PoolRelay;
				try {
					relay = await pool.ensureRelay(url, {connectionTimeout: LOOKUP_CONNECT_TIMEOUT_MS});
				} catch {
					return {answered: false, events: [] as Event[]};
				}
				return queryRelay(relay, filter, LOOKUP_QUERY_TIMEOUT_MS);
			}),
		);

		const events = answers.flatMap((answer) => answer.events).filter((event) => verifyEvent(event));
		return lookupResult(events, pubkey, answers.some((answer) => answer.answered));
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

		return this.withPool(async (pool) => {
			const results = await Promise.all(
				pool
					.publish(targets, event, {maxWait: PUBLISH_TIMEOUT_MS})
					.map((sending, i) => succeeded(withTimeout(sending, PUBLISH_TIMEOUT_MS), (reason) => {
						console.error(`Obstrlish: ${targets[i]} did not accept the article`, reason);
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
			clearTimeout(timer);
			resolve({answered, events});
			try {
				subscription?.close();
			} catch {
				// The relay connection is already gone.
			}
		};
		const timer = setTimeout(() => finish(false), maxWait);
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
		const timer = setTimeout(() => reject(new Error("timed out")), ms);
		work.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(error) => {
				clearTimeout(timer);
				reject(error);
			},
		);
	});
}
