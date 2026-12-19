import {describe, expect, it} from "vitest";
import {nip19} from "nostr-tools";
import {buildArticleEvent, KIND_LONG_FORM} from "../src/services/signer/events";
import {
	applyPublishedState,
	defaultIdentifier,
	DRAFT_PROPERTIES,
	identifierProblem,
	isoTime,
	newArticleIdentifier,
	nextDraftState,
	nextPublishedState,
	planPublish,
	PUBLISHED_PROPERTIES,
	PublishedEvent,
	readPublishedState,
	slugifyIdentifier,
	STATUS_PROPERTY,
} from "../src/services/publishedState";
import {buildDraftWrap} from "../src/services/drafts";

const WRITER = "a".repeat(64);
const OTHER = "b".repeat(64);
const EVENT_ID = "1".repeat(64);
const FIRST = 1_765_000_000;
const LATER = 1_765_086_400;
const RELAYS = ["wss://one.example/", "wss://two.example/", "wss://three.example/", "wss://four.example/"];

const naddrFor = (identifier: string, pubkey = WRITER, kind = KIND_LONG_FORM) =>
	nip19.naddrEncode({identifier, pubkey, kind, relays: []});

function signed(template: { created_at: number; tags: string[][] }, id = EVENT_ID, pubkey = WRITER): PublishedEvent {
	return {id, pubkey, created_at: template.created_at, tags: template.tags};
}

const article = {content: "# Hello", summary: "A summary", image: "https://img.example/a.png", title: "Hello", tags: ["nostr"]};

describe("readPublishedState", () => {
	it("reads the stored state", () => {
		const state = readPublishedState({
			title: "Hello",
			"nostr-d": "abc12345",
			"nostr-event-id": EVENT_ID,
			"nostr-naddr": naddrFor("abc12345"),
			"nostr-published-at": "2025-12-06T05:46:40Z",
			"nostr-updated-at": "2025-12-07T05:46:40Z",
			"nostr-image": "https://img.example/a.png",
		});
		expect(state).toEqual({
			identifier: "abc12345",
			eventId: EVENT_ID,
			naddr: naddrFor("abc12345"),
			author: WRITER,
			publishedAt: FIRST,
			updatedAt: LATER,
			image: "https://img.example/a.png",
			status: "published",
			draft: null,
			preset: false,
		});
	});

	it("treats a note with no identifier as not published, such as one published with 0.1.x", () => {
		expect(readPublishedState({title: "Hello", summary: "", tags: []})).toBeNull();
		expect(readPublishedState({"nostr-d": ""})).toBeNull();
		expect(readPublishedState({"nostr-d": "   "})).toBeNull();
		expect(readPublishedState({"nostr-d": null})).toBeNull();
		expect(readPublishedState({"nostr-event-id": EVENT_ID})).toBeNull();
		expect(readPublishedState(undefined)).toBeNull();
		expect(readPublishedState(null)).toBeNull();
	});

	it("keeps the identifier when the other properties are missing or unreadable", () => {
		const state = readPublishedState({
			"nostr-d": "abc12345",
			"nostr-event-id": "not an id",
			"nostr-naddr": "not an naddr",
			"nostr-published-at": "yesterday",
			"nostr-image": "javascript:alert(1)",
		});
		expect(state).toEqual({
			identifier: "abc12345",
			eventId: null,
			naddr: null,
			author: null,
			publishedAt: null,
			updatedAt: null,
			image: null,
			status: "published",
			draft: null,
			preset: false,
		});
	});

	it("reads an identifier that YAML turned into a number", () => {
		expect(readPublishedState({"nostr-d": 12345678})?.identifier).toBe("12345678");
	});

	it("reads times given as Unix seconds or as a Date", () => {
		expect(readPublishedState({"nostr-d": "abc12345", "nostr-published-at": FIRST})?.publishedAt).toBe(FIRST);
		expect(readPublishedState({"nostr-d": "abc12345", "nostr-published-at": new Date(FIRST * 1000)})?.publishedAt).toBe(FIRST);
	});

	it("ignores an naddr that belongs to another article", () => {
		const other = readPublishedState({"nostr-d": "abc12345", "nostr-naddr": naddrFor("zzz99999")});
		expect(other?.naddr).toBeNull();
		expect(other?.author).toBeNull();
		const otherKind = readPublishedState({"nostr-d": "abc12345", "nostr-naddr": naddrFor("abc12345", WRITER, 30024)});
		expect(otherKind?.author).toBeNull();
	});
});

describe("planPublish", () => {
	const fixedId = () => "new00001";

	it("plans a new article for a note that has not been published", () => {
		expect(planPublish(null, WRITER, fixedId)).toEqual({mode: "new", identifier: "new00001"});
	});

	it("plans an update that reuses the identifier and first publication time", () => {
		const state = readPublishedState({
			"nostr-d": "abc12345",
			"nostr-naddr": naddrFor("abc12345"),
			"nostr-published-at": isoTime(FIRST),
			"nostr-updated-at": isoTime(LATER),
		});
		expect(planPublish(state, WRITER, fixedId)).toEqual({
			mode: "update",
			identifier: "abc12345",
			publishedAt: FIRST,
			previousCreatedAt: LATER,
		});
	});

	it("plans an update when the author is not recorded", () => {
		const state = readPublishedState({"nostr-d": "abc12345", "nostr-event-id": EVENT_ID});
		expect(planPublish(state, WRITER, fixedId)).toEqual({
			mode: "update",
			identifier: "abc12345",
			publishedAt: null,
			previousCreatedAt: null,
		});
	});

	it("plans a new article when the note was published by another identity", () => {
		const state = readPublishedState({"nostr-d": "abc12345", "nostr-naddr": naddrFor("abc12345", OTHER)});
		expect(planPublish(state, WRITER, fixedId)).toEqual({mode: "new-identity", identifier: "new00001"});
	});
});

describe("building an update event from stored metadata", () => {
	// A first publish, the state it leaves in the note, then an edit published from that state.
	const first = buildArticleEvent({...article, identifier: "abc12345"}, FIRST);
	const frontmatter: Record<string, unknown> = {};
	applyPublishedState(frontmatter, nextPublishedState(signed(first), article.image, RELAYS), article);
	const plan = planPublish(readPublishedState(frontmatter), WRITER);

	it("plans an update from the stored properties", () => {
		expect(plan).toEqual({mode: "update", identifier: "abc12345", publishedAt: FIRST, previousCreatedAt: FIRST});
	});

	it("keeps the d identifier and the original published_at, with a newer created_at", () => {
		if (plan.mode !== "update") throw new Error("expected an update");
		const edit = buildArticleEvent({...article, content: "# Hello again", ...plan}, LATER);

		expect(edit.kind).toBe(KIND_LONG_FORM);
		expect(edit.content).toBe("# Hello again");
		expect(edit.tags).toContainEqual(["d", "abc12345"]);
		expect(edit.tags).toContainEqual(["published_at", String(FIRST)]);
		expect(edit.tags.filter((t) => t[0] === "published_at")).toHaveLength(1);
		expect(edit.created_at).toBe(LATER);
		expect(edit.created_at).toBeGreaterThan(first.created_at);
	});

	it("after the update, changes the event id and update time but not the identifier or first publication time", () => {
		if (plan.mode !== "update") throw new Error("expected an update");
		const edit = buildArticleEvent({...article, ...plan}, LATER);
		const before = {...frontmatter};
		applyPublishedState(frontmatter, nextPublishedState(signed(edit, "2".repeat(64)), article.image, RELAYS), article);

		expect(frontmatter["nostr-d"]).toBe(before["nostr-d"]);
		expect(frontmatter["nostr-published-at"]).toBe(before["nostr-published-at"]);
		expect(frontmatter["nostr-naddr"]).toBe(before["nostr-naddr"]);
		expect(frontmatter["nostr-event-id"]).toBe("2".repeat(64));
		expect(frontmatter["nostr-updated-at"]).toBe(isoTime(LATER));
		expect(frontmatter["nostr-updated-at"]).not.toBe(before["nostr-updated-at"]);
	});
});

describe("nextPublishedState", () => {
	const event = signed(buildArticleEvent({...article, identifier: "abc12345"}, FIRST));
	const state = nextPublishedState(event, article.image, RELAYS);

	it("records the identifier, event id, times and image", () => {
		expect(state.identifier).toBe("abc12345");
		expect(state.eventId).toBe(EVENT_ID);
		expect(state.author).toBe(WRITER);
		expect(state.publishedAt).toBe(FIRST);
		expect(state.updatedAt).toBe(FIRST);
		expect(state.image).toBe(article.image);
	});

	it("builds an naddr for the article with up to three relays that accepted it", () => {
		const decoded = nip19.decode(state.naddr as string);
		expect(decoded.type).toBe("naddr");
		expect(decoded.data).toEqual({
			identifier: "abc12345",
			pubkey: WRITER,
			kind: KIND_LONG_FORM,
			relays: RELAYS.slice(0, 3),
		});
	});

	it("refuses an event with no d identifier", () => {
		expect(() => nextPublishedState({id: EVENT_ID, pubkey: WRITER, created_at: FIRST, tags: []}, "", [])).toThrow();
	});
});

describe("applyPublishedState", () => {
	const state = nextPublishedState(signed(buildArticleEvent({...article, identifier: "abc12345"}, FIRST)), article.image, RELAYS);

	it("writes the six properties and the status, with ISO 8601 UTC times", () => {
		const frontmatter: Record<string, unknown> = {};
		applyPublishedState(frontmatter, state, article);
		expect(Object.keys(frontmatter).filter((key) => key.startsWith("nostr-")).sort())
			.toEqual([...Object.values(PUBLISHED_PROPERTIES), STATUS_PROPERTY].sort());
		expect(frontmatter["nostr-status"]).toBe("published");
		expect(frontmatter["nostr-d"]).toBe("abc12345");
		expect(frontmatter["nostr-event-id"]).toBe(EVENT_ID);
		expect(frontmatter["nostr-published-at"]).toBe("2025-12-06T05:46:40Z");
		expect(frontmatter["nostr-updated-at"]).toBe("2025-12-06T05:46:40Z");
		expect(frontmatter["nostr-image"]).toBe(article.image);
	});

	it("writes back the title, summary and tags as published", () => {
		const frontmatter: Record<string, unknown> = {title: "Old", summary: null, tags: []};
		applyPublishedState(frontmatter, state, {title: "Hello", summary: "A summary", tags: ["nostr", "obsidian"]});
		expect(frontmatter.title).toBe("Hello");
		expect(frontmatter.summary).toBe("A summary");
		expect(frontmatter.tags).toEqual(["nostr", "obsidian"]);
	});

	it("leaves the writer's other properties alone", () => {
		const frontmatter: Record<string, unknown> = {aliases: ["hi"], cssclasses: "wide", "my-status": "final"};
		applyPublishedState(frontmatter, state, article);
		expect(frontmatter.aliases).toEqual(["hi"]);
		expect(frontmatter.cssclasses).toBe("wide");
		expect(frontmatter["my-status"]).toBe("final");
	});

	it("round-trips through readPublishedState", () => {
		const frontmatter: Record<string, unknown> = {};
		applyPublishedState(frontmatter, state, article);
		expect(readPublishedState(frontmatter)).toEqual(state);
	});

	it("removes a stored image when the article no longer has one", () => {
		const frontmatter: Record<string, unknown> = {"nostr-image": "https://old.example/a.png"};
		applyPublishedState(frontmatter, {...state, image: null}, article);
		expect("nostr-image" in frontmatter).toBe(false);
	});
});

describe("draft state", () => {
	const WRAP_ID = "3".repeat(64);
	const DRAFT_RELAYS = ["wss://private.example/", "wss://vault.example/"];
	const wrap = (identifier: string, at: number, id = WRAP_ID, pubkey = WRITER): PublishedEvent =>
		({id, pubkey, created_at: at, tags: buildDraftWrap(identifier, "ciphertext", at).tags});
	const draftOf = (at: number, overrides = {}) =>
		({eventId: WRAP_ID, savedAt: at, identifier: "abc12345", author: WRITER, relays: DRAFT_RELAYS, image: article.image, ...overrides});

	it("records a never-published note as a draft, with who saved it, where, and its image", () => {
		const state = nextDraftState(null, wrap("abc12345", FIRST), article.image, DRAFT_RELAYS);
		expect(state).toEqual({
			identifier: "abc12345",
			eventId: null,
			naddr: null,
			author: null,
			publishedAt: null,
			updatedAt: null,
			image: null,
			status: "draft",
			draft: draftOf(FIRST),
			preset: false,
		});

		const frontmatter: Record<string, unknown> = {};
		applyPublishedState(frontmatter, state, article);
		expect(frontmatter["nostr-status"]).toBe("draft");
		expect(frontmatter["nostr-d"]).toBe("abc12345");
		expect(frontmatter[DRAFT_PROPERTIES.eventId]).toBe(WRAP_ID);
		expect(frontmatter[DRAFT_PROPERTIES.savedAt]).toBe(isoTime(FIRST));
		expect(frontmatter[DRAFT_PROPERTIES.image]).toBe(article.image);
		expect(nip19.decode(frontmatter[DRAFT_PROPERTIES.naddr] as string).data).toEqual({
			identifier: "abc12345",
			pubkey: WRITER,
			kind: 31234,
			relays: DRAFT_RELAYS,
		});
		expect("nostr-event-id" in frontmatter).toBe(false);
		expect("nostr-naddr" in frontmatter).toBe(false);
		expect("nostr-published-at" in frontmatter).toBe(false);
		expect("nostr-image" in frontmatter).toBe(false);
		expect(readPublishedState(frontmatter)).toEqual(state);
	});

	it("saving the draft again keeps the identifier and replaces the draft details", () => {
		const frontmatter: Record<string, unknown> = {};
		applyPublishedState(frontmatter, nextDraftState(null, wrap("abc12345", FIRST), article.image, DRAFT_RELAYS), article);
		const plan = planPublish(readPublishedState(frontmatter), WRITER);
		expect(plan).toEqual({mode: "new", identifier: "abc12345"});

		const again = nextDraftState(readPublishedState(frontmatter), wrap(plan.identifier, LATER, "4".repeat(64)), article.image, ["wss://vault.example/"]);
		applyPublishedState(frontmatter, again, article);
		expect(frontmatter["nostr-d"]).toBe("abc12345");
		expect(frontmatter["nostr-status"]).toBe("draft");
		expect(frontmatter[DRAFT_PROPERTIES.eventId]).toBe("4".repeat(64));
		expect(frontmatter[DRAFT_PROPERTIES.savedAt]).toBe(isoTime(LATER));
		expect(readPublishedState(frontmatter)?.draft?.relays).toEqual(["wss://vault.example/"]);
	});

	it("publishing a drafted note uses the draft's identifier, marks it published and drops the draft", () => {
		const frontmatter: Record<string, unknown> = {};
		applyPublishedState(frontmatter, nextDraftState(null, wrap("abc12345", FIRST), article.image, DRAFT_RELAYS), article);
		const plan = planPublish(readPublishedState(frontmatter), WRITER, () => "should-not-be-used");
		expect(plan.mode).toBe("new");
		expect(plan.identifier).toBe("abc12345");

		const event = signed(buildArticleEvent({...article, identifier: plan.identifier}, LATER));
		applyPublishedState(frontmatter, nextPublishedState(event, article.image, RELAYS), article);
		expect(frontmatter["nostr-d"]).toBe("abc12345");
		expect(frontmatter["nostr-status"]).toBe("published");
		expect(frontmatter["nostr-event-id"]).toBe(EVENT_ID);
		expect(frontmatter["nostr-published-at"]).toBe(isoTime(LATER));
		for (const property of Object.values(DRAFT_PROPERTIES)) {
			expect(property in frontmatter).toBe(false);
		}
		expect(planPublish(readPublishedState(frontmatter), WRITER).mode).toBe("update");
	});

	it("keeps the draft recorded, with the relays that still hold it, when it could not be removed everywhere", () => {
		const frontmatter: Record<string, unknown> = {};
		const leftover = draftOf(FIRST, {relays: ["wss://vault.example/"]});
		const event = signed(buildArticleEvent({...article, identifier: "abc12345"}, LATER));
		applyPublishedState(frontmatter, nextPublishedState(event, article.image, RELAYS, leftover), article);
		expect(frontmatter["nostr-status"]).toBe("published");
		expect(readPublishedState(frontmatter)?.draft).toEqual(leftover);
	});

	it("a draft of changes to a published article leaves it published, with its published image", () => {
		const published = nextPublishedState(signed(buildArticleEvent({...article, identifier: "abc12345"}, FIRST)), article.image, RELAYS);
		const state = nextDraftState(published, wrap("abc12345", LATER), "https://img.example/b.png", DRAFT_RELAYS);
		expect(state).toEqual({...published, draft: draftOf(LATER, {image: "https://img.example/b.png"})});
		expect(state.status).toBe("published");
		expect(state.image).toBe(article.image);
		expect(planPublish(state, WRITER)).toEqual({mode: "update", identifier: "abc12345", publishedAt: FIRST, previousCreatedAt: FIRST});

		const frontmatter: Record<string, unknown> = {};
		applyPublishedState(frontmatter, state, article);
		expect(frontmatter["nostr-image"]).toBe(article.image);
		expect(frontmatter[DRAFT_PROPERTIES.image]).toBe("https://img.example/b.png");
		expect(readPublishedState(frontmatter)).toEqual(state);
	});

	it("remembers that a draft was saved with no feature image", () => {
		const published = nextPublishedState(signed(buildArticleEvent({...article, identifier: "abc12345"}, FIRST)), article.image, RELAYS);
		const state = nextDraftState(published, wrap("abc12345", LATER), "", DRAFT_RELAYS);
		expect(state.draft?.image).toBe("");

		const frontmatter: Record<string, unknown> = {};
		applyPublishedState(frontmatter, state, article);
		expect(frontmatter[DRAFT_PROPERTIES.image]).toBe("");
		expect(readPublishedState(frontmatter)?.draft?.image).toBe("");
		expect(readPublishedState(frontmatter)?.image).toBe(article.image);
	});

	it("does not let another identity take over a draft: it starts an article of its own", () => {
		const frontmatter: Record<string, unknown> = {};
		applyPublishedState(frontmatter, nextDraftState(null, wrap("abc12345", FIRST), article.image, DRAFT_RELAYS), article);
		const state = readPublishedState(frontmatter);
		expect(state?.draft?.author).toBe(WRITER);
		expect(planPublish(state, OTHER, () => "new00001")).toEqual({mode: "new-identity", identifier: "new00001"});
		expect(planPublish(state, WRITER, () => "new00001")).toEqual({mode: "new", identifier: "abc12345"});
	});

	it("treats a note from before drafts existed, with an identifier and no status, as published", () => {
		const state = readPublishedState({"nostr-d": "abc12345", "nostr-event-id": EVENT_ID});
		expect(state?.status).toBe("published");
		expect(state?.draft).toBeNull();
	});

	it("reads a draft saved before its owner and relays were recorded", () => {
		const state = readPublishedState({
			"nostr-d": "abc12345",
			"nostr-status": "draft",
			"nostr-draft-event-id": WRAP_ID,
			"nostr-draft-saved-at": isoTime(FIRST),
		});
		expect(state?.status).toBe("draft");
		expect(state?.draft).toEqual({eventId: WRAP_ID, savedAt: FIRST, identifier: "abc12345", author: null, relays: [], image: null});
		expect(planPublish(state, WRITER)).toEqual({mode: "new", identifier: "abc12345"});
	});

	it("reads a note marked draft even when its draft details are missing", () => {
		const state = readPublishedState({"nostr-d": "abc12345", "nostr-status": "draft"});
		expect(state?.draft).toEqual({eventId: null, savedAt: null, identifier: "abc12345", author: null, relays: [], image: null});
	});

	it("ignores a draft address that is not a draft wrap's", () => {
		const state = readPublishedState({"nostr-d": "abc12345", "nostr-status": "draft", "nostr-draft-naddr": naddrFor("abc12345")});
		expect(state?.draft?.author).toBeNull();
		expect(state?.draft?.relays).toEqual([]);
	});

	it("refuses a draft wrap with no d identifier", () => {
		expect(() => nextDraftState(null, {id: WRAP_ID, pubkey: WRITER, created_at: FIRST, tags: []}, "", DRAFT_RELAYS)).toThrow();
	});
});

describe("newArticleIdentifier", () => {
	it("is eight lowercase hex characters", () => {
		expect(newArticleIdentifier()).toMatch(/^[0-9a-f]{8}$/);
	});

	it("skips values that YAML would read as a number", () => {
		const candidates = ["12345678-0000", "1e234567-0000", "abc12345-0000"];
		expect(newArticleIdentifier(() => candidates.shift() as string)).toBe("abc12345");
	});
});

describe("isoTime", () => {
	it("formats Unix seconds as ISO 8601 UTC without milliseconds", () => {
		expect(isoTime(FIRST)).toBe("2025-12-06T05:46:40Z");
	});
});

describe("slugifyIdentifier", () => {
	it("turns a file name into lowercase kebab-case", () => {
		expect(slugifyIdentifier("web-of-trust")).toBe("web-of-trust");
		expect(slugifyIdentifier("Web of Trust")).toBe("web-of-trust");
		expect(slugifyIdentifier("  Why Nostr?  A 2026 view!  ")).toBe("why-nostr-a-2026-view");
		expect(slugifyIdentifier("snake_case.and.dots")).toBe("snake-case-and-dots");
	});

	it("removes accents and drops what has no plain letter", () => {
		expect(slugifyIdentifier("Café Crème")).toBe("cafe-creme");
		expect(slugifyIdentifier("Ŵyau a ŷd")).toBe("wyau-a-yd");
		expect(slugifyIdentifier("日本語")).toBe("");
		expect(slugifyIdentifier("---")).toBe("");
	});

	it("cuts a long name to the limit without a trailing hyphen", () => {
		const slug = slugifyIdentifier(`${"a".repeat(99)} b`);
		expect(slug).toBe("a".repeat(99));
		expect(slugifyIdentifier("x".repeat(150))).toHaveLength(100);
	});
});

describe("identifierProblem", () => {
	it("accepts lowercase letters, digits and hyphens", () => {
		expect(identifierProblem("web-of-trust")).toBeNull();
		expect(identifierProblem("abc12345")).toBeNull();
		expect(identifierProblem("2026-review")).toBeNull();
	});

	it("refuses an empty identifier", () => {
		expect(identifierProblem("")).not.toBeNull();
	});

	it("refuses anything outside a-z, 0-9 and hyphens", () => {
		for (const bad of ["Web-of-trust", "web of trust", "web_of_trust", "café", "web/trust"]) {
			expect(identifierProblem(bad), bad).not.toBeNull();
		}
	});

	it("refuses what YAML reads back as a number", () => {
		expect(identifierProblem("2026")).not.toBeNull();
		expect(identifierProblem("1e234567")).not.toBeNull();
	});

	it("refuses an identifier longer than 100 characters", () => {
		expect(identifierProblem("a".repeat(100))).toBeNull();
		expect(identifierProblem("a".repeat(101))).not.toBeNull();
	});
});

describe("defaultIdentifier", () => {
	const random = () => "rand0001";

	it("is random by default", () => {
		expect(defaultIdentifier("random", "Web of Trust", random)).toBe("rand0001");
	});

	it("is the slugified file name when chosen", () => {
		expect(defaultIdentifier("file-name", "Web of Trust", random)).toBe("web-of-trust");
	});

	it("falls back to random when the file name gives no usable identifier", () => {
		expect(defaultIdentifier("file-name", "2026", random)).toBe("rand0001");
		expect(defaultIdentifier("file-name", "日本語", random)).toBe("rand0001");
	});
});

describe("a hand-set nostr-d on a never-published note", () => {
	const WRAP_ID = "3".repeat(64);
	const DRAFT_RELAYS = ["wss://private.example/"];
	const wrap = (identifier: string, at: number): PublishedEvent =>
		({id: WRAP_ID, pubkey: WRITER, created_at: at, tags: buildDraftWrap(identifier, "ciphertext", at).tags});

	it("is a preset identifier, not a published article", () => {
		expect(readPublishedState({"nostr-d": "web-of-trust", title: "Web of Trust"})?.preset).toBe(true);
		expect(readPublishedState({"nostr-d": "web-of-trust", "nostr-published-at": "2025-12-06T05:46:40Z"})?.preset).toBe(false);
		expect(readPublishedState({"nostr-d": "web-of-trust", "nostr-status": "published"})?.preset).toBe(false);
		expect(readPublishedState({"nostr-d": "web-of-trust", "nostr-naddr": "not an naddr"})?.preset).toBe(false);
		expect(readPublishedState({"nostr-d": "web-of-trust", [DRAFT_PROPERTIES.eventId]: WRAP_ID})?.preset).toBe(false);
	});

	it("plans a new article under that identifier", () => {
		const state = readPublishedState({"nostr-d": "web-of-trust"});
		expect(planPublish(state, WRITER, () => "should-not-be-used")).toEqual({mode: "new", identifier: "web-of-trust"});
	});

	it("still plans an update when any other published property is recorded", () => {
		const state = readPublishedState({"nostr-d": "web-of-trust", "nostr-published-at": "2025-12-06T05:46:40Z"});
		expect(planPublish(state, WRITER).mode).toBe("update");
	});

	it("publishes with a published_at of its own and writes the identifier back", () => {
		const frontmatter: Record<string, unknown> = {title: "Web of Trust", "nostr-d": "web-of-trust"};
		const plan = planPublish(readPublishedState(frontmatter), WRITER);
		expect(plan.mode).toBe("new");

		const template = buildArticleEvent({...article, identifier: plan.identifier}, LATER);
		expect(template.tags).toContainEqual(["d", "web-of-trust"]);
		expect(template.tags).toContainEqual(["published_at", String(LATER)]);

		applyPublishedState(frontmatter, nextPublishedState(signed(template), article.image, RELAYS), article);
		expect(frontmatter["nostr-d"]).toBe("web-of-trust");
		expect(frontmatter["nostr-published-at"]).toBe(isoTime(LATER));
		expect(frontmatter["nostr-status"]).toBe("published");

		const next = planPublish(readPublishedState(frontmatter), WRITER, () => "should-not-be-used");
		expect(next).toEqual({mode: "update", identifier: "web-of-trust", publishedAt: LATER, previousCreatedAt: LATER});
	});

	it("becomes a draft, not a published article, when saved as a draft first", () => {
		const frontmatter: Record<string, unknown> = {"nostr-d": "web-of-trust"};
		const state = nextDraftState(readPublishedState(frontmatter), wrap("web-of-trust", FIRST), article.image, DRAFT_RELAYS);
		expect(state.status).toBe("draft");
		applyPublishedState(frontmatter, state, article);
		expect(frontmatter["nostr-status"]).toBe("draft");
		expect(planPublish(readPublishedState(frontmatter), WRITER)).toEqual({mode: "new", identifier: "web-of-trust"});
	});
});
