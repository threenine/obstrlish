// Pure helpers for the writer's NIP-65 relay list (kind 10002). No Obsidian or network access here,
// so they can be unit tested.

import type {Event} from "nostr-tools";
import {normalizeURL} from "nostr-tools/utils";
import {isRelayUrl} from "./signer/session";

/** NIP-65 relay list metadata. */
export const KIND_RELAY_LIST = 10002;

/**
 * Relays asked for the writer's relay list, alongside the signer relays. They are used only to find
 * the list. Articles are never published to them unless the writer's own list names them.
 */
export const DISCOVERY_RELAYS = [
	"wss://purplepag.es",
	"wss://relay.damus.io",
	"wss://relay.primal.net",
	"wss://nos.lol",
];

/** What a lookup of the writer's relay list found. */
export type RelayListResult =
	/** The relays an article will be published to. Never empty. */
	| { kind: "ok"; relays: string[] }
	/** The lookup worked, but there is no relay list, or it names no write relays. */
	| { kind: "none" }
	/** No relay could be reached, so the list could not be looked up. */
	| { kind: "unreachable" };

/**
 * The newest kind 10002 event written by `pubkey`, or null when there is none. Events of another
 * kind or by another author are ignored, so a relay cannot substitute someone else's list.
 */
export function latestRelayList(events: Event[], pubkey: string): Event | null {
	let latest: Event | null = null;
	for (const event of events) {
		if (event.kind !== KIND_RELAY_LIST || event.pubkey !== pubkey) continue;
		if (latest === null || event.created_at > latest.created_at) {
			latest = event;
		}
	}
	return latest;
}

/**
 * The write relays in a kind 10002 event: `r` tags with no marker or the `write` marker. URLs are
 * normalised, duplicates are dropped and anything that is not a ws:// or wss:// URL is skipped.
 */
export function selectWriteRelays(event: Pick<Event, "tags">): string[] {
	const relays: string[] = [];
	for (const tag of event.tags) {
		if (tag[0] !== "r") continue;
		const marker = tag[2];
		if (marker !== undefined && marker !== "" && marker !== "write") continue;
		const url = typeof tag[1] === "string" ? tag[1].trim() : "";
		if (!isRelayUrl(url)) continue;
		const normalised = normalizeURL(url);
		if (!relays.includes(normalised)) {
			relays.push(normalised);
		}
	}
	return relays;
}

/** Relay URLs without duplicates, normalised, keeping only ws:// and wss:// URLs. */
export function uniqueRelays(urls: string[]): string[] {
	const relays: string[] = [];
	for (const url of urls) {
		if (!isRelayUrl(url)) continue;
		const normalised = normalizeURL(url);
		if (!relays.includes(normalised)) {
			relays.push(normalised);
		}
	}
	return relays;
}

/** The result for a set of events fetched for `pubkey`, given the lookup reached a relay. */
export function relayListResult(events: Event[], pubkey: string): RelayListResult {
	const list = latestRelayList(events, pubkey);
	const relays = list ? selectWriteRelays(list) : [];
	return relays.length > 0 ? {kind: "ok", relays} : {kind: "none"};
}

/** What to tell the writer when publishing is refused because of their relay list. */
export function relayListProblem(result: RelayListResult): string | null {
	switch (result.kind) {
		case "ok":
			return null;
		case "none":
			return "Obstrlish found no publishing relays for your Nostr identity. " +
				"Set your relay list in a Nostr client, then try again.";
		case "unreachable":
			return "Obstrlish could not look up your Nostr relay list. Check your connection and try again. " +
				"If you have not set a relay list yet, set one in a Nostr client first.";
	}
}

/** A relay URL as shown to the writer: the normalised URL without its trailing slash. */
export function relayLabel(url: string): string {
	return url.endsWith("/") ? url.slice(0, -1) : url;
}

/** One line naming the relays that accepted an article and those that did not. */
export function describePublishOutcome(accepted: string[], failed: string[]): string {
	const parts: string[] = [];
	if (accepted.length > 0) parts.push(`Accepted by ${accepted.map(relayLabel).join(", ")}.`);
	if (failed.length > 0) parts.push(`Not accepted by ${failed.map(relayLabel).join(", ")}.`);
	return parts.join(" ");
}
