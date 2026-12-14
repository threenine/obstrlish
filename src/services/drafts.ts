// Pure helpers for private drafts (NIP-37 draft wraps). No Obsidian or network access here, so
// they can be unit tested.
//
// A draft wrap is a kind 31234 event whose content is the unsigned article event, JSON-stringified
// and NIP-44 encrypted to the writer's own key. Only the writer can read it.

import type {Event, EventTemplate} from "nostr-tools";
import {ArticleFields, buildArticleEvent} from "./signer/events";
import {canonicalRelayUrl, uniqueRelays} from "./relayList";
import {NOSTR_D_TAG, NOSTR_PUBLISHED_AT_TAG} from "../utilities";

/** NIP-37 draft wrap. */
export const KIND_DRAFT_WRAP = 31234;
/** NIP-37 relay list for private content. */
export const KIND_PRIVATE_RELAYS = 10013;
/** NIP-42 relay login. */
export const KIND_RELAY_AUTH = 22242;
/** How long a draft wrap is kept: the 90 days NIP-37 recommends. */
export const DRAFT_TTL_SECONDS = 90 * 24 * 60 * 60;

/**
 * The `created_at` for an event that replaces one dated `previous`: the current time, or one second
 * after the event it replaces if the clock has not moved past it. Relays keep the newest version
 * of a replaceable event, and break a tie by event id, so a replacement must be strictly newer.
 */
export function laterThan(nowSeconds: number, previous: number | null | undefined): number {
	return previous != null && previous >= nowSeconds ? previous + 1 : nowSeconds;
}

/** The unsigned article event a draft wrap carries. */
export interface DraftEvent extends EventTemplate {
	pubkey: string;
}

/**
 * The unsigned kind 30023 event for a draft. A draft of an article that has never been published
 * has no `published_at`: that date is set when it is published. A draft of changes to a published
 * article keeps the article's original `published_at`.
 */
export function buildDraftEvent(article: ArticleFields, pubkey: string, nowSeconds: number): DraftEvent {
	const event = buildArticleEvent({...article, previousCreatedAt: null}, nowSeconds);
	const tags = article.publishedAt != null
		? event.tags
		: event.tags.filter((tag) => tag[0] !== NOSTR_PUBLISHED_AT_TAG);
	return {...event, tags, pubkey};
}

/**
 * The kind 31234 wrap around an encrypted draft: the article's `d` identifier, the kind of the
 * draft in `k`, and an `expiration` (NIP-40) 90 days ahead.
 */
export function buildDraftWrap(identifier: string, encryptedDraft: string, nowSeconds: number): EventTemplate {
	if (encryptedDraft === "") {
		throw new Error("A draft wrap needs the encrypted draft.");
	}
	return wrap(identifier, encryptedDraft, nowSeconds);
}

/** The wrap that marks a draft as deleted: the same identifier with blank content (NIP-37). */
export function buildBlankDraftWrap(identifier: string, nowSeconds: number): EventTemplate {
	return wrap(identifier, "", nowSeconds);
}

function wrap(identifier: string, content: string, nowSeconds: number): EventTemplate {
	if (identifier.trim() === "") {
		throw new Error("A draft wrap needs the article's identifier.");
	}
	return {
		kind: KIND_DRAFT_WRAP,
		created_at: nowSeconds,
		tags: [
			[NOSTR_D_TAG, identifier],
			["k", "30023"],
			["expiration", (nowSeconds + DRAFT_TTL_SECONDS).toString()],
		],
		content,
	};
}

/** The newest event of `kind` written by `pubkey`, or null. Other kinds and authors are ignored. */
export function latestBy(events: Event[], kind: number, pubkey: string): Event | null {
	let latest: Event | null = null;
	for (const event of events) {
		if (event.kind !== kind || event.pubkey !== pubkey) continue;
		if (latest === null || event.created_at > latest.created_at) {
			latest = event;
		}
	}
	return latest;
}

/**
 * The relays in the decrypted content of a kind 10013 event: a JSON array of tags, of which the
 * `relay` entries count. Throws when the content is not such an array, so a list that cannot be
 * read is never mistaken for an empty one.
 */
export function parsePrivateRelays(decryptedContent: string): string[] {
	let tags: unknown;
	try {
		tags = JSON.parse(decryptedContent);
	} catch {
		throw new Error("The private relay list is not valid JSON.");
	}
	if (!Array.isArray(tags)) {
		throw new Error("The private relay list is not a list of tags.");
	}
	const relays: string[] = [];
	for (const tag of tags) {
		if (!Array.isArray(tag) || tag[0] !== "relay") continue;
		const url = canonicalRelayUrl(tag[1]);
		if (url !== null) relays.push(url);
	}
	return uniqueRelays(relays);
}

/**
 * True when `template` is a NIP-42 login for one of `allowedRelays` and nothing else: kind 22242,
 * no content, a `relay` tag naming a relay we are sending to, and a `challenge`. Nostrlish signs a
 * relay login only for a relay it is saving a draft to.
 */
export function isRelayLogin(template: EventTemplate, allowedRelays: string[]): boolean {
	if (template.kind !== KIND_RELAY_AUTH || template.content !== "") return false;
	if (template.tags.length !== 2) return false;
	const relay = template.tags.find((tag) => tag[0] === "relay");
	const challenge = template.tags.find((tag) => tag[0] === "challenge");
	if (!relay || !challenge || typeof challenge[1] !== "string" || challenge[1] === "") return false;
	const url = canonicalRelayUrl(relay[1]);
	return url !== null && uniqueRelays(allowedRelays).includes(url);
}
