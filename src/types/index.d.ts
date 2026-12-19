import {SignerSession} from "../services/signer/session";
import type {ArticleIdentifierMode} from "../services/publishedState";

export interface NostrPublishConfiguration {
	/** The connected remote signer's non-secret session details, or null when none is connected. */
	signer: SignerSession | null;
	/** Relays offered to signers in a nostrconnect:// code. */
	signerRelays: string[];
	blossomServerURL: string;
	/** How a new article's `d` identifier is chosen before the writer edits it: random or from the file name. */
	articleIdentifier: ArticleIdentifierMode;
}
