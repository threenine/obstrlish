// The template for a new article. No Obsidian access here, so it can be unit tested.

/** The frontmatter properties Nostrlish reads from a note to pre-fill the publish dialog. */
export const ARTICLE_PROPERTIES = ["title", "summary", "tags"] as const;

/** The file name, without extension, of a new article. */
export const NEW_ARTICLE_BASENAME = "Untitled article";

/** The line a new article starts with. The writer replaces it with the article. */
export const ARTICLE_PLACEHOLDER = "Write your article here.";

/**
 * The text of a new article note: the properties Nostrlish reads, left empty, then a placeholder
 * line. `tags` is written as an empty list so Obsidian keeps it a list and not a single string.
 */
export function buildArticleTemplate(): string {
	return [
		"---",
		"title:",
		"summary:",
		"tags: []",
		"---",
		"",
		ARTICLE_PLACEHOLDER,
		"",
	].join("\n");
}

/**
 * The first free name for a new article: "Untitled article", then "Untitled article 1",
 * "Untitled article 2" and so on. `isTaken` says whether a name is already in use.
 */
export function nextArticleName(isTaken: (name: string) => boolean): string {
	if (!isTaken(NEW_ARTICLE_BASENAME)) {
		return NEW_ARTICLE_BASENAME;
	}
	let n = 1;
	while (isTaken(`${NEW_ARTICLE_BASENAME} ${n}`)) {
		n++;
	}
	return `${NEW_ARTICLE_BASENAME} ${n}`;
}
