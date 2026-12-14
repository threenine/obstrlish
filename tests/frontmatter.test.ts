import {describe, expect, it} from "vitest";
import {stringListProperty, stringProperty} from "../src/services/frontmatter";

describe("stringProperty", () => {
	it("returns a non-empty string value", () => {
		expect(stringProperty({title: "Hello"}, "title")).toBe("Hello");
	});

	it("ignores empty strings, other types and missing keys", () => {
		expect(stringProperty({title: ""}, "title")).toBeUndefined();
		expect(stringProperty({title: 42}, "title")).toBeUndefined();
		expect(stringProperty({}, "title")).toBeUndefined();
	});

	it("handles front matter that is not an object", () => {
		expect(stringProperty(undefined, "title")).toBeUndefined();
		expect(stringProperty(null, "title")).toBeUndefined();
		expect(stringProperty("title: Hello", "title")).toBeUndefined();
	});
});

describe("stringListProperty", () => {
	it("keeps the string entries of a list", () => {
		expect(stringListProperty({tags: ["nostr", 3, "", "obsidian", null]}, "tags")).toEqual(["nostr", "obsidian"]);
	});

	it("turns a single string into a one-entry list", () => {
		expect(stringListProperty({tags: "nostr"}, "tags")).toEqual(["nostr"]);
	});

	it("gives an empty list for anything else", () => {
		expect(stringListProperty({tags: ""}, "tags")).toEqual([]);
		expect(stringListProperty({tags: {a: 1}}, "tags")).toEqual([]);
		expect(stringListProperty({}, "tags")).toEqual([]);
		expect(stringListProperty(undefined, "tags")).toEqual([]);
	});
});
