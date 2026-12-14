import {describe, expect, it} from "vitest";
import {basename, extname} from "../src/services/vaultPaths";

describe("basename", () => {
	it("returns the last segment of a vault path", () => {
		expect(basename("images/2026/cat.png")).toBe("cat.png");
	});

	it("returns a path with no folders unchanged", () => {
		expect(basename("cat.png")).toBe("cat.png");
	});
});

describe("extname", () => {
	it("returns the extension with its dot", () => {
		expect(extname("images/cat.png")).toBe(".png");
		expect(extname("images/archive.tar.gz")).toBe(".gz");
	});

	it("is empty when the name has no extension", () => {
		expect(extname("images/README")).toBe("");
	});

	it("ignores a dot in a folder name", () => {
		expect(extname("my.images/cat")).toBe("");
	});

	it("treats a leading dot as part of the name", () => {
		expect(extname("images/.hidden")).toBe("");
	});
});
