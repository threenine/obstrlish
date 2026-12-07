import {EventTemplate, finalizeEvent, getPublicKey, VerifiedEvent} from "nostr-tools";
import {hexToBytes} from "@noble/hashes/utils.js";
import {toHex} from "../../utilities";
import {PublishSigner} from "./PublishSigner";

/**
 * Signs with an nsec pasted into the settings. Deprecated: kept only until local-key signing is
 * removed (threenine/workspace#97). A connected remote signer always takes precedence.
 */
export class LocalKeySigner implements PublishSigner {
	private readonly secretKey: Uint8Array;

	constructor(nsecOrHex: string) {
		this.secretKey = hexToBytes(toHex(nsecOrHex));
	}

	async getPublicKey(): Promise<string> {
		return getPublicKey(this.secretKey);
	}

	async signEvent(template: EventTemplate): Promise<VerifiedEvent> {
		return finalizeEvent(template, this.secretKey);
	}

	async close(): Promise<void> {
		// Nothing to release.
	}
}
