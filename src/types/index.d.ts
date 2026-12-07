import {SignerSession} from "../services/signer/session";

export interface NostrPublishConfiguration {
	/** Deprecated: pasted nsec, removed in threenine/workspace#97. */
	privateKey: string;
	/** The connected remote signer's non-secret session details, or null when none is connected. */
	signer: SignerSession | null;
	/** Relays offered to signers in a nostrconnect:// code. */
	signerRelays: string[];
	relayConfigurationEnabled: boolean;
	relayURLs: string[];
	blossomServerURL: string;
}

export interface RelayConnectionResult {
	success: boolean;
	count: number;
}
