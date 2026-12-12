import NostrArticlePublishPlugin from "../../main";
import {SimplePool, verifyEvent} from "nostr-tools";
import type {Event} from "nostr-tools";
import {v4 as uuidv4} from "uuid";
import {buildArticleEvent} from "./signer/events";
import {DISCOVERY_RELAYS, KIND_RELAY_LIST, RelayListResult, relayListResult, uniqueRelays} from "./relayList";

/** How long to wait for a relay to connect when looking up the relay list. */
const LOOKUP_CONNECT_TIMEOUT_MS = 4_000;
/** How long to wait for relays to answer the relay list query. */
const LOOKUP_QUERY_TIMEOUT_MS = 4_000;
/** How long to wait for one relay to accept an article. */
const PUBLISH_TIMEOUT_MS = 15_000;

/** Which relays accepted a published article. */
export interface PublishOutcome {
	/** True when at least one relay accepted the article. */
	success: boolean;
	accepted: string[];
	failed: string[];
}

/**
 * Talks to Nostr relays. Articles go only to the write relays in the writer's NIP-65 relay list
 * (kind 10002). Obstrlish keeps no publishing relay list of its own and holds no connection open
 * between lookups and publishes.
 */
export default class NostrService {
	private readonly pool = new SimplePool();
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
			result = await this.lookUp(pubkey);
		} catch (error) {
			console.error("Obstrlish: looking up the relay list failed", error);
			result = {kind: "unreachable"};
		}
		this.lastLookup = {pubkey, result};
		return result;
	}

	private async lookUp(pubkey: string): Promise<RelayListResult> {
		const status = this.plugin.signerManager.status();
		const signerRelays = status.kind === "remote" ? status.relays : [];
		const lookupRelays = uniqueRelays([...signerRelays, ...DISCOVERY_RELAYS]);

		const connected = await Promise.all(
			lookupRelays.map((url) => succeeded(this.pool.ensureRelay(url, {connectionTimeout: LOOKUP_CONNECT_TIMEOUT_MS}))),
		);
		const reachable = lookupRelays.filter((_, i) => connected[i]);
		if (reachable.length === 0) {
			return {kind: "unreachable"};
		}

		try {
			const events: Event[] = await this.pool.querySync(
				reachable,
				{kinds: [KIND_RELAY_LIST], authors: [pubkey]},
				{maxWait: LOOKUP_QUERY_TIMEOUT_MS},
			);
			return relayListResult(events.filter((event) => verifyEvent(event)), pubkey);
		} catch (error) {
			console.error("Obstrlish: looking up the relay list failed", error);
			return {kind: "unreachable"};
		} finally {
			this.pool.close(lookupRelays);
		}
	}

	/**
	 * Signs the article and sends it to `relays`, the write relays from the writer's relay list.
	 * Nothing is signed when `relays` is empty.
	 */
	async publish(
		content: string,
		summary: string,
		image: string,
		title: string,
		tags: string[],
		relays: string[],
	): Promise<PublishOutcome> {
		const targets = uniqueRelays(relays);
		if (targets.length === 0) {
			throw new Error("There are no relays to publish to. Set your relay list in a Nostr client first.");
		}

		const signer = this.plugin.signerManager.requireSigner();
		const template = buildArticleEvent(
			{content, summary, image, title, tags, identifier: uuidv4().substring(0, 8)},
			Math.floor(Date.now() / 1000),
		);
		const event = await signer.signEvent(template);

		try {
			const results = await Promise.all(
				this.pool
					.publish(targets, event, {maxWait: PUBLISH_TIMEOUT_MS})
					.map((sending, i) => succeeded(withTimeout(sending, PUBLISH_TIMEOUT_MS), (reason) => {
						console.error(`Obstrlish: ${targets[i]} did not accept the article`, reason);
					})),
			);
			const accepted = targets.filter((_, i) => results[i]);
			const failed = targets.filter((_, i) => !results[i]);
			return {success: accepted.length > 0, accepted, failed};
		} finally {
			this.pool.close(targets);
		}
	}

	/** Closes every relay connection, for plugin unload. */
	close(): void {
		this.pool.destroy();
	}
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
