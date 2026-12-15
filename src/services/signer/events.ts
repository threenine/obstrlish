import type {EventTemplate} from "nostr-tools";
import {
	NOSTR_CLIENT_TAG,
	NOSTR_D_TAG,
	NOSTR_IMAGE_TAG,
	NOSTR_PUBLISHED_AT_TAG,
	NOSTR_SUMMARY_TAG,
	NOSTR_TAGS_TAG,
	NOSTR_TITLE_TAG,
	NOSTRLISH_CLIENT_NAME,
} from "../../utilities";

/** NIP-23 long-form article. */
export const KIND_LONG_FORM = 30023;
/** Blossom authorisation (BUD-11). */
export const KIND_BLOSSOM_AUTH = 24242;
/** How long a Blossom upload authorisation stays valid. */
export const BLOSSOM_AUTH_TTL_SECONDS = 5 * 60;

export interface ArticleFields {
	content: string;
	summary: string;
	image: string;
	title: string;
	tags: string[];
	/** The article's `d` identifier. An edit reuses the identifier of the article it replaces. */
	identifier: string;
	/** When the article was first published, in Unix seconds. Leave out for a new article. */
	publishedAt?: number | null;
	/** The `created_at` of the version this one replaces, in Unix seconds. Leave out for a new article. */
	previousCreatedAt?: number | null;
}

/**
 * Builds the unsigned kind 30023 event for an article.
 *
 * An edit keeps the article's `d` identifier and its original `published_at` (NIP-23). Relays keep
 * the version with the newest `created_at`, so an edit is always dated after the version it
 * replaces, even if the clock has not moved on. Every article names Nostrlish in a `client` tag
 * (NIP-89).
 */
export function buildArticleEvent(article: ArticleFields, nowSeconds: number): EventTemplate {
	const createdAt = article.previousCreatedAt != null && article.previousCreatedAt >= nowSeconds
		? article.previousCreatedAt + 1
		: nowSeconds;
	const publishedAt = article.publishedAt != null ? article.publishedAt : createdAt;
	const tags: string[][] = [
		[NOSTR_D_TAG, article.identifier],
		[NOSTR_SUMMARY_TAG, article.summary],
		[NOSTR_TITLE_TAG, article.title],
		[NOSTR_IMAGE_TAG, article.image],
	];
	for (const tag of article.tags) {
		tags.push([NOSTR_TAGS_TAG, tag]);
	}
	tags.push([NOSTR_PUBLISHED_AT_TAG, publishedAt.toString()]);
	tags.push([NOSTR_CLIENT_TAG, NOSTRLISH_CLIENT_NAME]);
	return {
		kind: KIND_LONG_FORM,
		created_at: createdAt,
		tags,
		content: article.content,
	};
}

/**
 * Builds the unsigned Blossom upload authorisation (BUD-11) for one blob: a `t` of `upload`, the
 * blob's SHA-256 as `x`, and an `expiration` a few minutes ahead.
 */
export function buildBlossomUploadAuth(sha256Hex: string, nowSeconds: number, fileName?: string): EventTemplate {
	if (!/^[0-9a-f]{64}$/.test(sha256Hex)) {
		throw new Error("Blossom upload needs a SHA-256 hex digest");
	}
	return {
		kind: KIND_BLOSSOM_AUTH,
		created_at: nowSeconds,
		tags: [
			["t", "upload"],
			["x", sha256Hex],
			["expiration", (nowSeconds + BLOSSOM_AUTH_TTL_SECONDS).toString()],
		],
		content: fileName ? `Upload ${fileName}` : "Upload image",
	};
}

/** The `Authorization` header for a signed Blossom event: `Nostr <base64 of the event JSON>`. */
export function blossomAuthorizationHeader(signedEvent: object): string {
	const bytes = new TextEncoder().encode(JSON.stringify(signedEvent));
	let binary = "";
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return `Nostr ${btoa(binary)}`;
}
