import type {EventTemplate, VerifiedEvent} from "nostr-tools";

/** Anything that can sign the events Obstrlish publishes. */
export interface PublishSigner {
	/** The pubkey (hex) that signed events will carry. */
	getPublicKey(): Promise<string>;
	/** Signs an event, or rejects if the signer refuses, times out or is unavailable. */
	signEvent(template: EventTemplate): Promise<VerifiedEvent>;
	/**
	 * NIP-44 encrypts `plaintext` to the user's own key, so only they can read it. Rejects if the
	 * signer refuses, times out or is unavailable.
	 */
	nip44EncryptToSelf(plaintext: string): Promise<string>;
	/** NIP-44 decrypts something the user encrypted to their own key. Rejects like `nip44EncryptToSelf`. */
	nip44DecryptFromSelf(ciphertext: string): Promise<string>;
	/** Releases any connections the signer holds. */
	close(): Promise<void>;
}
