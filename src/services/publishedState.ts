// What a note records about its published article. No Obsidian or network access here, so it can
// be unit tested. The state lives in the note's frontmatter and travels with the note.

import {nip19} from "nostr-tools";
import {v4 as uuidv4} from "uuid";
import {KIND_LONG_FORM} from "./signer/events";
import {KIND_DRAFT_WRAP} from "./drafts";
import {uniqueRelays} from "./relayList";
import {NOSTR_D_TAG, NOSTR_PUBLISHED_AT_TAG} from "../utilities";

/** The frontmatter properties Nostrlish writes after publishing. Prefixed so they do not collide. */
export const PUBLISHED_PROPERTIES = {
	identifier: "nostr-d",
	eventId: "nostr-event-id",
	naddr: "nostr-naddr",
	publishedAt: "nostr-published-at",
	updatedAt: "nostr-updated-at",
	image: "nostr-image",
} as const;

/** Whether the note is a draft or a published article. */
export const STATUS_PROPERTY = "nostr-status";

/** The properties that record a private draft saved to Nostr (NIP-37). */
export const DRAFT_PROPERTIES = {
	eventId: "nostr-draft-event-id",
	savedAt: "nostr-draft-saved-at",
	naddr: "nostr-draft-naddr",
	image: "nostr-draft-image",
} as const;

/** A draft wrap saved for the note. */
export interface DraftState {
	/** The id of the latest draft wrap, when known. */
	eventId: string | null;
	/** When the draft was last saved, in Unix seconds, when known. */
	savedAt: number | null;
	/** The draft wrap's `d` identifier. */
	identifier: string;
	/** The pubkey (hex) that saved the draft, when known. Only that identity can remove it. */
	author: string | null;
	/** The relays that accepted the draft and so still hold it, when known. */
	relays: string[];
	/**
	 * The feature image saved with the draft: a URL, an empty string when the draft has none, or
	 * null when it was not recorded.
	 */
	image: string | null;
}

/** How many relays an naddr names as hints. */
const NADDR_RELAY_HINTS = 3;

export interface PublishedState {
	/** The article's `d` identifier. */
	identifier: string;
	/** The id of the latest published event, when known. */
	eventId: string | null;
	/** The article's naddr, when known. */
	naddr: string | null;
	/** The pubkey (hex) the article was published under, read from the naddr. */
	author: string | null;
	/** First publication time in Unix seconds, when known. */
	publishedAt: number | null;
	/** Latest publication time in Unix seconds, when known. */
	updatedAt: number | null;
	/** The feature image URL, when known. */
	image: string | null;
	/**
	 * `draft` when the note has only been saved as a draft; `published` once the article is public.
	 * A note with an identifier and no status was published before drafts existed.
	 */
	status: "draft" | "published";
	/** The draft saved for the note, or null. A published article can have a draft of changes. */
	draft: DraftState | null;
	/**
	 * True when the note records only `nostr-d`: the writer chose the identifier by hand for an
	 * article that has never been published or saved as a draft. Nostrlish always writes `nostr-d`
	 * with the rest of the state, so a note like this cannot have come from a publish.
	 */
	preset: boolean;
}

/** The parts of a signed article event the published state is taken from. */
export interface PublishedEvent {
	id: string;
	pubkey: string;
	created_at: number;
	tags: string[][];
}

/** What the next publication of a note is. */
export type PublishPlan =
	/** The note has not been published: a new article. */
	| { mode: "new"; identifier: string }
	/** The note was published by the connected identity: an edit of the same article. */
	| { mode: "update"; identifier: string; publishedAt: number | null; previousCreatedAt: number | null }
	/** The note was published by another identity, so this one publishes a new article of its own. */
	| { mode: "new-identity"; identifier: string };

/** How a new article's `d` identifier is chosen by default. */
export type ArticleIdentifierMode = "random" | "file-name";

/** The longest `d` identifier Nostrlish accepts. NIP-23 sets no limit; this keeps URLs readable. */
export const MAX_IDENTIFIER_LENGTH = 100;

/** Values YAML reads back as a number, such as `12345678` or `1e234567`. */
const YAML_NUMBER = /^[0-9]+(e[0-9]+)?$/;

/** A new `d` identifier: eight hex characters that YAML cannot read back as a number. */
export function newArticleIdentifier(random: () => string = uuidv4): string {
	for (;;) {
		const candidate = random().replace(/-/g, "").substring(0, 8).toLowerCase();
		if (!YAML_NUMBER.test(candidate)) {
			return candidate;
		}
	}
}

/**
 * A file name as a `d` identifier: lowercase kebab-case, letters and digits only, accents
 * removed. The result may still be unusable, such as empty or only digits: check it with
 * `identifierProblem`.
 */
export function slugifyIdentifier(name: string): string {
	return name
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.substring(0, MAX_IDENTIFIER_LENGTH)
		.replace(/-+$/, "");
}

/** Why `identifier` cannot be a new article's `d` identifier, or null when it can. */
export function identifierProblem(identifier: string): string | null {
	if (identifier === "") {
		return "The identifier is empty.";
	}
	if (!/^[a-z0-9-]+$/.test(identifier)) {
		return "Use only lowercase letters, digits and hyphens in the identifier.";
	}
	if (YAML_NUMBER.test(identifier)) {
		return "An identifier of only digits is read back as a number. Add a letter or a hyphen.";
	}
	if (identifier.length > MAX_IDENTIFIER_LENGTH) {
		return `Keep the identifier to ${MAX_IDENTIFIER_LENGTH} characters or fewer.`;
	}
	return null;
}

/**
 * The identifier a new article starts with: the file name, slugified, when `mode` is
 * `file-name` and the slug is usable; otherwise a random one.
 */
export function defaultIdentifier(mode: ArticleIdentifierMode, fileName: string, random: () => string = newArticleIdentifier): string {
	if (mode === "file-name") {
		const slug = slugifyIdentifier(fileName);
		if (identifierProblem(slug) === null) {
			return slug;
		}
	}
	return random();
}

/**
 * The published state stored in a note's frontmatter, or null when the note has no `nostr-d`.
 * A note published with a version before 0.2.0 has none, so it is treated as new. A missing or
 * unreadable date, event id, naddr or image is dropped without discarding the identifier.
 */
export function readPublishedState(frontmatter: unknown): PublishedState | null {
	if (!frontmatter || typeof frontmatter !== "object") return null;
	const values = frontmatter as Record<string, unknown>;
	const identifier = text(values[PUBLISHED_PROPERTIES.identifier]);
	if (identifier === null) return null;

	const naddr = text(values[PUBLISHED_PROPERTIES.naddr]);
	const address = naddr === null ? null : decodeAddress(naddr);
	// An naddr for another article says nothing about this one.
	const ownAddress = address !== null && address.identifier === identifier && address.kind === KIND_LONG_FORM;

	const eventId = text(values[PUBLISHED_PROPERTIES.eventId]);
	const status = text(values[STATUS_PROPERTY]) === "draft" ? "draft" : "published";
	const draftEventId = text(values[DRAFT_PROPERTIES.eventId]);
	const draftSavedAt = seconds(values[DRAFT_PROPERTIES.savedAt]);
	const draftNaddr = text(values[DRAFT_PROPERTIES.naddr]);
	const draftAddress = draftNaddr === null ? null : decodeAddress(draftNaddr);
	const ownDraftAddress = draftAddress !== null && draftAddress.kind === KIND_DRAFT_WRAP ? draftAddress : null;
	const hasDraft = status === "draft" || draftEventId !== null || draftSavedAt !== null || ownDraftAddress !== null;
	const rawDraftImage = values[DRAFT_PROPERTIES.image];
	// Any other property Nostrlish writes shows that the note was published or saved as a draft.
	const recorded = [...Object.values(PUBLISHED_PROPERTIES), ...Object.values(DRAFT_PROPERTIES), STATUS_PROPERTY]
		.some((key) => key !== PUBLISHED_PROPERTIES.identifier && values[key] !== undefined && values[key] !== null && values[key] !== "");
	return {
		identifier,
		eventId: eventId !== null && /^[0-9a-f]{64}$/.test(eventId) ? eventId : null,
		naddr: ownAddress ? naddr : null,
		author: ownAddress ? address.pubkey : null,
		publishedAt: seconds(values[PUBLISHED_PROPERTIES.publishedAt]),
		updatedAt: seconds(values[PUBLISHED_PROPERTIES.updatedAt]),
		image: httpUrl(values[PUBLISHED_PROPERTIES.image]),
		status,
		draft: hasDraft
			? {
				eventId: draftEventId !== null && /^[0-9a-f]{64}$/.test(draftEventId) ? draftEventId : null,
				savedAt: draftSavedAt,
				identifier: ownDraftAddress?.identifier ?? identifier,
				author: ownDraftAddress?.pubkey ?? null,
				relays: uniqueRelays(ownDraftAddress?.relays ?? []),
				image: typeof rawDraftImage === "string" && rawDraftImage.trim() === "" ? "" : httpUrl(rawDraftImage),
			}
			: null,
		preset: !recorded,
	};
}

/**
 * Decides what publishing a note does, given its stored state and the connected identity.
 * An article is addressed by author and identifier, so only its own author can edit it.
 * A note that has only been saved as a draft publishes as a new article under the draft's
 * identifier, when the connected identity saved the draft. Another identity cannot replace or
 * remove that draft, so it starts an article of its own. A note whose only Nostrlish property is
 * a `nostr-d` set by hand is a new article under that identifier.
 */
export function planPublish(state: PublishedState | null, signerPubkey: string, newIdentifier: () => string = newArticleIdentifier): PublishPlan {
	if (state === null) {
		return {mode: "new", identifier: newIdentifier()};
	}
	if (state.preset) {
		return {mode: "new", identifier: state.identifier};
	}
	if (state.status === "draft") {
		const draftAuthor = state.draft?.author ?? null;
		return draftAuthor !== null && draftAuthor !== signerPubkey
			? {mode: "new-identity", identifier: newIdentifier()}
			: {mode: "new", identifier: state.identifier};
	}
	if (state.author !== null && state.author !== signerPubkey) {
		return {mode: "new-identity", identifier: newIdentifier()};
	}
	return {
		mode: "update",
		identifier: state.identifier,
		publishedAt: state.publishedAt,
		previousCreatedAt: state.updatedAt,
	};
}

/**
 * The state to store after `event` was accepted. The identifier and first publication time come
 * from the event itself, so they stay as they were for an update. Pass `draft` to keep a draft
 * that could not be removed, so the next publish tries again; leave it out once it is gone.
 */
export function nextPublishedState(event: PublishedEvent, image: string, acceptedRelays: string[], draft: DraftState | null = null): PublishedState {
	const identifier = tagValue(event, NOSTR_D_TAG);
	if (identifier === null || identifier === "") {
		throw new Error("The published event has no d identifier.");
	}
	const publishedAt = seconds(Number(tagValue(event, NOSTR_PUBLISHED_AT_TAG)));
	return {
		identifier,
		eventId: event.id,
		naddr: nip19.naddrEncode({
			identifier,
			pubkey: event.pubkey,
			kind: KIND_LONG_FORM,
			relays: acceptedRelays.slice(0, NADDR_RELAY_HINTS),
		}),
		author: event.pubkey,
		publishedAt: publishedAt ?? event.created_at,
		updatedAt: event.created_at,
		image: httpUrl(image),
		status: "published",
		draft,
		preset: false,
	};
}

/**
 * The state to store after the draft wrap `wrap` was accepted by `acceptedRelays`. The draft
 * records who saved it, where, and with which feature image, so it can be found and removed later.
 * A note that is already published stays published, with its published image, and gains the draft.
 * Any other note becomes a draft under the wrap's identifier.
 */
export function nextDraftState(previous: PublishedState | null, wrap: PublishedEvent, image: string, acceptedRelays: string[]): PublishedState {
	const identifier = tagValue(wrap, NOSTR_D_TAG);
	if (identifier === null || identifier === "") {
		throw new Error("The draft has no d identifier.");
	}
	const draft: DraftState = {
		eventId: wrap.id,
		savedAt: wrap.created_at,
		identifier,
		author: wrap.pubkey,
		relays: uniqueRelays(acceptedRelays),
		image: httpUrl(image) ?? "",
	};
	// A note with only a hand-set identifier has never been published, so it becomes a draft.
	if (previous !== null && previous.status === "published" && !previous.preset && previous.identifier === identifier) {
		return {...previous, draft};
	}
	return {
		identifier,
		eventId: null,
		naddr: null,
		author: null,
		publishedAt: null,
		updatedAt: null,
		image: null,
		status: "draft",
		draft,
		preset: false,
	};
}

/** The article properties written back with the published state, as they were published. */
export interface PublishedFields {
	title: string;
	summary: string;
	tags: string[];
}

/**
 * Writes the published or draft state, and the title, summary and tags as saved, into a note's
 * frontmatter object. Every other property is left alone. Used with Obsidian's processFrontMatter.
 */
export function applyPublishedState(frontmatter: Record<string, unknown>, state: PublishedState, fields: PublishedFields): void {
	frontmatter.title = fields.title;
	frontmatter.summary = fields.summary;
	frontmatter.tags = [...fields.tags];

	frontmatter[PUBLISHED_PROPERTIES.identifier] = state.identifier;
	set(frontmatter, PUBLISHED_PROPERTIES.eventId, state.eventId);
	set(frontmatter, PUBLISHED_PROPERTIES.naddr, state.naddr);
	set(frontmatter, PUBLISHED_PROPERTIES.publishedAt, state.publishedAt === null ? null : isoTime(state.publishedAt));
	set(frontmatter, PUBLISHED_PROPERTIES.updatedAt, state.updatedAt === null ? null : isoTime(state.updatedAt));
	set(frontmatter, PUBLISHED_PROPERTIES.image, state.image);

	frontmatter[STATUS_PROPERTY] = state.status;
	const draft = state.draft;
	set(frontmatter, DRAFT_PROPERTIES.eventId, draft?.eventId ?? null);
	set(frontmatter, DRAFT_PROPERTIES.savedAt, draft?.savedAt != null ? isoTime(draft.savedAt) : null);
	// One address records the draft's identifier, who saved it and which relays hold it.
	set(frontmatter, DRAFT_PROPERTIES.naddr, draft && draft.author !== null
		? nip19.naddrEncode({identifier: draft.identifier, pubkey: draft.author, kind: KIND_DRAFT_WRAP, relays: draft.relays})
		: null);
	if (draft && draft.image !== null) {
		// An empty string is kept: it says the draft was saved with no feature image.
		frontmatter[DRAFT_PROPERTIES.image] = draft.image;
	} else {
		delete frontmatter[DRAFT_PROPERTIES.image];
	}
}

/** Unix seconds as ISO 8601 UTC, such as 2026-12-13T10:15:00Z. */
export function isoTime(unixSeconds: number): string {
	return new Date(unixSeconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function set(frontmatter: Record<string, unknown>, key: string, value: string | null): void {
	if (value === null) {
		delete frontmatter[key];
	} else {
		frontmatter[key] = value;
	}
}

/** A non-empty string. A whole number counts, because YAML reads an unquoted `12345678` as one. */
function text(value: unknown): string | null {
	if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
		return String(value);
	}
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	return trimmed === "" ? null : trimmed;
}

/** Unix seconds from an ISO 8601 string, a Date, or a number of seconds. */
function seconds(value: unknown): number | null {
	if (typeof value === "number") {
		return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
	}
	const millis = value instanceof Date ? value.getTime() : typeof value === "string" ? Date.parse(value) : NaN;
	return Number.isFinite(millis) && millis > 0 ? Math.floor(millis / 1000) : null;
}

function httpUrl(value: unknown): string | null {
	const candidate = text(value);
	if (candidate === null) return null;
	try {
		const url = new URL(candidate);
		return url.protocol === "https:" || url.protocol === "http:" ? candidate : null;
	} catch {
		return null;
	}
}

function decodeAddress(naddr: string): { identifier: string; pubkey: string; kind: number; relays?: string[] } | null {
	try {
		const decoded = nip19.decode(naddr);
		return decoded.type === "naddr" ? decoded.data : null;
	} catch {
		return null;
	}
}

function tagValue(event: PublishedEvent, name: string): string | null {
	const tag = event.tags.find((t) => t[0] === name);
	return tag && typeof tag[1] === "string" ? tag[1] : null;
}
