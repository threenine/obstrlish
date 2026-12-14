/**
 * Small helpers for vault paths, which always use `/`. They replace Node's `path` module, which
 * Obsidian plugins should not rely on.
 */

/** The last segment of a vault path: `images/cat.png` gives `cat.png`. */
export function basename(vaultPath: string): string {
	return vaultPath.slice(vaultPath.lastIndexOf("/") + 1);
}

/**
 * The extension of a vault path's last segment, with its dot: `images/cat.png` gives `.png`.
 * Empty when there is none, or when the name only starts with a dot, as with `.hidden`.
 */
export function extname(vaultPath: string): string {
	const name = basename(vaultPath);
	const dot = name.lastIndexOf(".");
	return dot > 0 ? name.slice(dot) : "";
}
