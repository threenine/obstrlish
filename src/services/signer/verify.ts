import type {EventTemplate, VerifiedEvent} from "nostr-tools";

/**
 * Checks that a remote signer signed what was asked, as the expected user. nostr-tools has already
 * verified the signature; this makes sure the signer did not change the event or sign as another key.
 */
export function checkSignedEvent(template: EventTemplate, signed: VerifiedEvent, expectedPubkey: string): void {
	if (signed.pubkey !== expectedPubkey) {
		throw new Error("The remote signer signed with a different key than the one connected.");
	}
	if (
		signed.kind !== template.kind ||
		signed.content !== template.content ||
		JSON.stringify(signed.tags) !== JSON.stringify(template.tags)
	) {
		throw new Error("The remote signer returned a different event than the one requested.");
	}
}
