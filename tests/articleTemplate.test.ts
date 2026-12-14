import {describe, expect, it} from "vitest";
import {
	ARTICLE_PLACEHOLDER,
	ARTICLE_PROPERTIES,
	buildArticleTemplate,
	NEW_ARTICLE_BASENAME,
	nextArticleName,
} from "../src/services/articleTemplate";

/** Splits a note into its frontmatter lines and its body. */
function split(note: string): { frontmatter: string[]; body: string } {
	const lines = note.split("\n");
	expect(lines[0]).toBe("---");
	const end = lines.indexOf("---", 1);
	expect(end).toBeGreaterThan(0);
	return {frontmatter: lines.slice(1, end), body: lines.slice(end + 1).join("\n")};
}

describe("buildArticleTemplate", () => {
	const {frontmatter, body} = split(buildArticleTemplate());

	it("starts with a frontmatter block holding exactly the properties Nostrlish reads", () => {
		const keys = frontmatter.map((line) => line.split(":")[0]);
		expect(keys).toEqual([...ARTICLE_PROPERTIES]);
		expect(keys).toEqual(["title", "summary", "tags"]);
	});

	it("leaves the title and summary empty", () => {
		expect(frontmatter).toContain("title:");
		expect(frontmatter).toContain("summary:");
	});

	it("writes tags as an empty list, not a string", () => {
		expect(frontmatter).toContain("tags: []");
	});

	it("has a placeholder line for the article", () => {
		expect(body.trim()).toBe(ARTICLE_PLACEHOLDER);
	});

	it("has no --- line in the body, which the publish dialog would read as frontmatter", () => {
		expect(body.split("\n")).not.toContain("---");
		expect(body).not.toContain("---");
	});

	it("leaves only the placeholder once the frontmatter is removed, as the publish dialog does", () => {
		const frontMatterRegex = /---\s*[\s\S]*?\s*---/g;
		expect(buildArticleTemplate().replace(frontMatterRegex, "").trim()).toBe(ARTICLE_PLACEHOLDER);
	});

	it("ends with a newline", () => {
		expect(buildArticleTemplate().endsWith("\n")).toBe(true);
	});
});

describe("nextArticleName", () => {
	const takenFrom = (names: string[]) => (name: string) => names.includes(name);

	it("uses the base name when it is free", () => {
		expect(nextArticleName(takenFrom([]))).toBe("Untitled article");
		expect(NEW_ARTICLE_BASENAME).toBe("Untitled article");
	});

	it("adds 1 when the base name is taken", () => {
		expect(nextArticleName(takenFrom(["Untitled article"]))).toBe("Untitled article 1");
	});

	it("skips every taken number", () => {
		const taken = takenFrom(["Untitled article", "Untitled article 1", "Untitled article 2"]);
		expect(nextArticleName(taken)).toBe("Untitled article 3");
	});

	it("fills a gap left by a renamed or deleted article", () => {
		const taken = takenFrom(["Untitled article", "Untitled article 2"]);
		expect(nextArticleName(taken)).toBe("Untitled article 1");
	});

	it("reuses the base name when only numbered articles exist", () => {
		expect(nextArticleName(takenFrom(["Untitled article 1"]))).toBe("Untitled article");
	});
});
