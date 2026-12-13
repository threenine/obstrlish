// Checks for the Blossom server address. No Obsidian access here, so it can be unit tested.

/** Hosts on this computer, where plain http never crosses the network. */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * What is wrong with `value` as a Blossom server address, or null when it can be used.
 *
 * Uploads and their signed authorisations are sent to this address, so it must be `https`. Plain
 * `http` is allowed only to this computer, for a server running locally.
 */
export function blossomUrlProblem(value: string): string | null {
	const trimmed = value.trim();
	if (trimmed === "") {
		return "Enter the address of your Blossom server.";
	}
	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		return "The Blossom server address is not a valid URL.";
	}
	if (url.username !== "" || url.password !== "") {
		return "The Blossom server address must not contain a username or password.";
	}
	if (url.protocol === "https:") {
		return null;
	}
	if (url.protocol === "http:") {
		return LOOPBACK_HOSTS.has(url.hostname)
			? null
			: "The Blossom server address must start with https://. Plain http:// is allowed only for a server on this computer, such as http://localhost.";
	}
	return "The Blossom server address must start with https://.";
}
