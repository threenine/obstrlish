// Help text for the signer settings. No Obsidian access here, so it can be unit tested.

/** Diogel's page for Bancwr, a self-hosted NIP-46 bunker. */
export const BANCWR_URL = "https://diogel.io/bancwr";

/**
 * The sentence about Bancwr, in three parts so the product name can be a link. Bancwr is a Diogel
 * product: this uses only claims Diogel has approved, and must not claim more.
 */
export const BANCWR_HELP = {
	before: "Want to run your own? ",
	link: "Bancwr",
	after: " from Diogel is a self-hosted NIP-46 bunker: one key on your own server, used by the members you choose.",
} as const;

/** The help shown below the bunker URI input. */
export const BUNKER_URI_HELP = "Paste the bunker:// URI from your signer, or a NIP-05 address that names one.";

/** The help shown below the signer relays input. */
export const SIGNER_RELAYS_HELP = "Relays named in the connection code, comma separated. Your signer must be able to reach them.";
