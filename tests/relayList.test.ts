import {describe, expect, it} from "vitest";
import type {Event} from "nostr-tools";
import {
	canonicalRelayUrl,
	describePublishOutcome,
	KIND_RELAY_LIST,
	latestRelayList,
	lookupResult,
	relayLabel,
	relayListProblem,
	relayListResult,
	selectWriteRelays,
	uniqueRelays,
} from "../src/services/relayList";

const WRITER = "a".repeat(64);
const OTHER = "b".repeat(64);

function relayList(tags: string[][], overrides: Partial<Event> = {}): Event {
	return {
		id: "1".repeat(64),
		sig: "2".repeat(128),
		kind: KIND_RELAY_LIST,
		pubkey: WRITER,
		created_at: 1_765_000_000,
		content: "",
		tags,
		...overrides,
	};
}

describe("selectWriteRelays", () => {
	it("takes relays with no marker and relays marked write", () => {
		const event = relayList([
			["r", "wss://both.example"],
			["r", "wss://write.example", "write"],
		]);
		expect(selectWriteRelays(event)).toEqual(["wss://both.example/", "wss://write.example/"]);
	});

	it("leaves out relays marked read", () => {
		const event = relayList([
			["r", "wss://read.example", "read"],
			["r", "wss://write.example", "write"],
		]);
		expect(selectWriteRelays(event)).toEqual(["wss://write.example/"]);
	});

	it("leaves out relays with a marker it does not know", () => {
		expect(selectWriteRelays(relayList([["r", "wss://odd.example", "inbox"]]))).toEqual([]);
	});

	it("skips values that are not ws:// or wss:// URLs", () => {
		const event = relayList([
			["r", "https://web.example"],
			["r", "not a url"],
			["r"],
			["r", "ws://local.example"],
		]);
		expect(selectWriteRelays(event)).toEqual(["ws://local.example/"]);
	});

	it("ignores tags that are not r tags", () => {
		const event = relayList([
			["p", "wss://pubkey.example"],
			["relay", "wss://other.example"],
		]);
		expect(selectWriteRelays(event)).toEqual([]);
	});

	it("normalises URLs and drops duplicates", () => {
		const event = relayList([
			["r", "wss://relay.example/"],
			["r", "wss://relay.example"],
			["r", " wss://RELAY.example ", "write"],
		]);
		expect(selectWriteRelays(event)).toEqual(["wss://relay.example/"]);
	});

	it("returns nothing for a list with only read relays", () => {
		expect(selectWriteRelays(relayList([["r", "wss://read.example", "read"]]))).toEqual([]);
	});
});

describe("canonicalRelayUrl", () => {
	it("normalises ws:// and wss:// URLs", () => {
		expect(canonicalRelayUrl("wss://relay.example")).toBe("wss://relay.example/");
		expect(canonicalRelayUrl(" ws://relay.example/path/ ")).toBe("ws://relay.example/path");
	});

	it("rejects forms that parse as URLs but do not name a relay host", () => {
		expect(canonicalRelayUrl("ws:relay.example")).toBeNull();
		expect(canonicalRelayUrl("ws:/relay.example/x")).toBeNull();
		expect(canonicalRelayUrl("wss:relay.example")).toBeNull();
		expect(canonicalRelayUrl("wss://")).toBeNull();
	});

	it("rejects other schemes and values that are not strings", () => {
		expect(canonicalRelayUrl("https://relay.example")).toBeNull();
		expect(canonicalRelayUrl("relay.example")).toBeNull();
		expect(canonicalRelayUrl("")).toBeNull();
		expect(canonicalRelayUrl(undefined)).toBeNull();
	});
});

describe("a list with one unusable entry", () => {
	it("keeps the valid write relays", () => {
		const event = relayList([
			["r", "ws:relay.example"],
			["r", "ws:/relay.example/x", "write"],
			["r", "wss://good.example", "write"],
		]);
		expect(selectWriteRelays(event)).toEqual(["wss://good.example/"]);
		expect(uniqueRelays(["ws:relay.example", "wss://good.example"])).toEqual(["wss://good.example/"]);
	});
});

describe("lookupResult", () => {
	const list = relayList([["r", "wss://new.example"]]);

	it("returns the write relays when a list was found", () => {
		expect(lookupResult([list], WRITER, true)).toEqual({kind: "ok", relays: ["wss://new.example/"]});
	});

	it("uses a list that arrived even if no relay finished the query", () => {
		expect(lookupResult([list], WRITER, false)).toEqual({kind: "ok", relays: ["wss://new.example/"]});
	});

	it("reports no list only when a relay answered with nothing", () => {
		expect(lookupResult([], WRITER, true)).toEqual({kind: "none"});
	});

	it("reports unreachable when no relay answered, such as when every relay closed the query", () => {
		expect(lookupResult([], WRITER, false)).toEqual({kind: "unreachable"});
	});

	it("does not take another author's list as an answer", () => {
		const forged = relayList([["r", "wss://forged.example"]], {pubkey: OTHER});
		expect(lookupResult([forged], WRITER, false)).toEqual({kind: "unreachable"});
	});
});

describe("latestRelayList", () => {
	it("picks the newest list", () => {
		const older = relayList([["r", "wss://old.example"]], {created_at: 100});
		const newer = relayList([["r", "wss://new.example"]], {created_at: 200});
		expect(latestRelayList([older, newer], WRITER)).toBe(newer);
		expect(latestRelayList([newer, older], WRITER)).toBe(newer);
	});

	it("ignores a list written by someone else", () => {
		const forged = relayList([["r", "wss://forged.example"]], {pubkey: OTHER, created_at: 999});
		const own = relayList([["r", "wss://own.example"]], {created_at: 100});
		expect(latestRelayList([forged, own], WRITER)).toBe(own);
		expect(latestRelayList([forged], WRITER)).toBeNull();
	});

	it("ignores events of another kind", () => {
		const contacts = relayList([["r", "wss://contacts.example"]], {kind: 3, created_at: 999});
		expect(latestRelayList([contacts], WRITER)).toBeNull();
	});

	it("returns null when there are no events", () => {
		expect(latestRelayList([], WRITER)).toBeNull();
	});
});

describe("relayListResult", () => {
	it("returns the write relays of the newest list", () => {
		const older = relayList([["r", "wss://old.example"]], {created_at: 100});
		const newer = relayList([["r", "wss://new.example"], ["r", "wss://read.example", "read"]], {created_at: 200});
		expect(relayListResult([older, newer], WRITER)).toEqual({kind: "ok", relays: ["wss://new.example/"]});
	});

	it("reports no list when nothing was found", () => {
		expect(relayListResult([], WRITER)).toEqual({kind: "none"});
	});

	it("reports no list when the newest list has no write relays", () => {
		const older = relayList([["r", "wss://old.example"]], {created_at: 100});
		const newer = relayList([["r", "wss://read.example", "read"]], {created_at: 200});
		expect(relayListResult([older, newer], WRITER)).toEqual({kind: "none"});
	});
});

describe("relayLabel", () => {
	it("drops the trailing slash of a normalised URL", () => {
		expect(relayLabel("wss://a.example/")).toBe("wss://a.example");
		expect(relayLabel("wss://a.example/path")).toBe("wss://a.example/path");
	});
});

describe("uniqueRelays", () => {
	it("normalises, drops duplicates and skips invalid URLs", () => {
		expect(uniqueRelays(["wss://a.example/", "wss://a.example", "https://b.example", "wss://c.example"]))
			.toEqual(["wss://a.example/", "wss://c.example/"]);
	});
});

describe("relayListProblem", () => {
	it("has nothing to say when there are relays", () => {
		expect(relayListProblem({kind: "ok", relays: ["wss://a.example"]})).toBeNull();
	});

	it("tells the writer to set a relay list in a Nostr client", () => {
		expect(relayListProblem({kind: "none"})).toContain("Nostr client");
		expect(relayListProblem({kind: "unreachable"})).toContain("Nostr client");
	});
});

describe("describePublishOutcome", () => {
	it("names the relays that accepted and those that did not", () => {
		expect(describePublishOutcome(["wss://a.example/"], ["wss://b.example/"]))
			.toBe("Accepted by wss://a.example. Not accepted by wss://b.example.");
		expect(describePublishOutcome(["wss://a.example", "wss://c.example"], []))
			.toBe("Accepted by wss://a.example, wss://c.example.");
		expect(describePublishOutcome([], ["wss://b.example"])).toBe("Not accepted by wss://b.example.");
	});
});
