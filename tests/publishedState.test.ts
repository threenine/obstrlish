import {describe, expect, it} from "vitest";
import {nip19} from "nostr-tools";
import {buildArticleEvent, KIND_LONG_FORM} from "../src/services/signer/events";
import {
	applyPublishedState,
	isoTime,
	newArticleIdentifier,
	nextPublishedState,
	planPublish,
	PUBLISHED_PROPERTIES,
	PublishedEvent,
	readPublishedState,
} from "../src/services/publishedState";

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
		const state = readPublishedState({"nostr-d": "abc12345"});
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

	it("writes the six properties with ISO 8601 UTC times", () => {
		const frontmatter: Record<string, unknown> = {};
		applyPublishedState(frontmatter, state, article);
		expect(Object.keys(frontmatter).filter((key) => key.startsWith("nostr-")).sort())
			.toEqual(Object.values(PUBLISHED_PROPERTIES).slice().sort());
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
