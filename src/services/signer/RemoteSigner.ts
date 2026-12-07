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
		default:
			return `a kind ${kind} event`;
	}
}
