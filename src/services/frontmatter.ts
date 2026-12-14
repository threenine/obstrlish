/**
 * Typed readers for note properties. Obsidian hands front matter over untyped, so each value is
 * checked before it is used.
 */

/** The property's value when it is a non-empty string, otherwise undefined. */
export function stringProperty(frontmatter: unknown, key: string): string | undefined {
	const value = propertyValue(frontmatter, key);
	return typeof value === "string" && value !== "" ? value : undefined;
}

/**
 * The property's strings: a list keeps its non-empty string entries, a single string becomes a
 * one-entry list, and anything else gives an empty list.
 */
export function stringListProperty(frontmatter: unknown, key: string): string[] {
	const value = propertyValue(frontmatter, key);
	if (typeof value === "string") return value !== "" ? [value] : [];
	if (!Array.isArray(value)) return [];
	return value.filter((entry): entry is string => typeof entry === "string" && entry !== "");
}

function propertyValue(frontmatter: unknown, key: string): unknown {
	if (typeof frontmatter !== "object" || frontmatter === null) return undefined;
	return (frontmatter as Record<string, unknown>)[key];
}
