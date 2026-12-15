import type {EventTemplate, VerifiedEvent} from "nostr-tools";
import type {BunkerSigner} from "nostr-tools/nip46";
import {PublishSigner} from "./PublishSigner";
import {checkSignedEvent} from "./verify";
import {isConnectionEndedRefusal, isReplyMissed, SignerConnectionEndedError, SignerReplyMissedError} from "./errors";

export type PendingRunner = <T>(message: string, work: () => Promise<T>) => Promise<T>;

/** Signs through a NIP-46 remote signer. The user's private key never reaches Nostrlish. */
export class RemoteSigner implements PublishSigner {
	constructor(
		private readonly bunker: BunkerSigner,
		private readonly userPubkey: string,
		private readonly pending: PendingRunner,
		/**
		 * Called with true when the signer refuses because it has ended the connection, and with
		 * false when it answers a request, so a writer who reconnected in the signer is not still
		 * told the connection ended.
		 */
		private readonly onConnectionState: (ended: boolean) => void = () => {},
	) {}

	async getPublicKey(): Promise<string> {
		return this.userPubkey;
	}

	async signEvent(template: EventTemplate): Promise<VerifiedEvent> {
		const signed = await this.pending(
			`Waiting for your signer to approve ${describeKind(template.kind)}…`,
			() => this.request(() => this.bunker.signEvent(template)),
		);
		checkSignedEvent(template, signed, this.userPubkey);
		return signed;
	}

	async nip44EncryptToSelf(plaintext: string): Promise<string> {
		const encrypted = await this.pending(
			"Waiting for your signer to encrypt the draft…",
			() => this.request(() => this.bunker.nip44Encrypt(this.userPubkey, plaintext)),
		);
		if (typeof encrypted !== "string" || encrypted === "" || encrypted === plaintext) {
			throw new Error("The remote signer did not encrypt the draft.");
		}
		return encrypted;
	}

	async nip44DecryptFromSelf(ciphertext: string): Promise<string> {
		return this.pending(
			"Waiting for your signer to read your private relay list…",
			() => this.request(() => this.bunker.nip44Decrypt(this.userPubkey, ciphertext)),
		);
	}

	/**
	 * Sends one request to the signer. A refusal because the signer has ended the connection
	 * becomes a SignerConnectionEndedError, so callers report it as that rather than as whatever
	 * they were doing. An answer that never arrived becomes a SignerReplyMissedError, and leaves the
	 * connection's state alone. Every other error passes through unchanged.
	 */
	private async request<T>(send: () => Promise<T>): Promise<T> {
		let result: T;
		try {
			result = await send();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (isConnectionEndedRefusal(message)) {
				this.onConnectionState(true);
				throw new SignerConnectionEndedError(message);
			}
			if (isReplyMissed(message)) {
				throw new SignerReplyMissedError(message);
			}
			throw error;
		}
		this.onConnectionState(false);
		return result;
	}

	async close(): Promise<void> {
		await this.bunker.close();
	}
}

function describeKind(kind: number): string {
	switch (kind) {
		case 30023:
			return "the article";
		case 24242:
			return "the image upload";
		case 31234:
			return "the draft";
		case 22242:
			return "a relay login";
		default:
			return `a kind ${kind} event`;
	}
}
