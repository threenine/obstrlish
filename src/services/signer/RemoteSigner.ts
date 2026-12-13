import type {EventTemplate, VerifiedEvent} from "nostr-tools";
import type {BunkerSigner} from "nostr-tools/nip46";
import {PublishSigner} from "./PublishSigner";
import {checkSignedEvent} from "./verify";

export type PendingRunner = <T>(message: string, work: () => Promise<T>) => Promise<T>;

/** Signs through a NIP-46 remote signer. The user's private key never reaches Obstrlish. */
export class RemoteSigner implements PublishSigner {
	constructor(
		private readonly bunker: BunkerSigner,
		private readonly userPubkey: string,
		private readonly pending: PendingRunner,
	) {}

	async getPublicKey(): Promise<string> {
		return this.userPubkey;
	}

	async signEvent(template: EventTemplate): Promise<VerifiedEvent> {
		const signed = await this.pending(
			`Waiting for your signer to approve ${describeKind(template.kind)}…`,
			() => this.bunker.signEvent(template),
		);
		checkSignedEvent(template, signed, this.userPubkey);
		return signed;
	}

	async nip44EncryptToSelf(plaintext: string): Promise<string> {
		const encrypted = await this.pending(
			"Waiting for your signer to encrypt the draft…",
			() => this.bunker.nip44Encrypt(this.userPubkey, plaintext),
		);
		if (typeof encrypted !== "string" || encrypted === "" || encrypted === plaintext) {
			throw new Error("The remote signer did not encrypt the draft.");
		}
		return encrypted;
	}

	async nip44DecryptFromSelf(ciphertext: string): Promise<string> {
		return this.pending(
			"Waiting for your signer to read your private relay list…",
			() => this.bunker.nip44Decrypt(this.userPubkey, ciphertext),
		);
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
