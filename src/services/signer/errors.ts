/**
 * Refusals a remote signer sends when it no longer has a connection for Nostrlish's session key:
 * the connection was revoked, replaced or has expired. Only Bancwr's are known (its
 * `backend/src/nip46.rs` `NOT_CONNECTED` and `EXPIRED`); add other signers' when they are seen,
 * rather than matching loosely and mislabelling other failures.
 */
const CONNECTION_ENDED_PREFIXES = [
	"Not connected: connect with a connection token first",
	"This connection has expired",
];

/** What a writer is told when their signer has ended Nostrlish's connection. */
export const SIGNER_ENDED_NOTICE =
	"Your signer has ended Nostrlish's connection. Disconnect and connect again in Settings → Nostrlish.";

/** True when `message` is a signer's refusal because the connection has ended. */
export function isConnectionEndedRefusal(message: string): boolean {
	const text = message.trim();
	return CONNECTION_ENDED_PREFIXES.some((prefix) => text.startsWith(prefix));
}

/** Thrown when the remote signer refuses a request because it has ended the connection. */
export class SignerConnectionEndedError extends Error {
	constructor(readonly signerMessage: string) {
		super(`${SIGNER_ENDED_NOTICE} Your signer said: "${signerMessage}"`);
		this.name = "SignerConnectionEndedError";
	}
}

/**
 * How nostr-tools' NIP-46 signer reports a request whose answer never arrived: the subscription to
 * the signer's relays closed (on a phone, often because Obsidian was in the background), or the
 * request timed out. Signer answers are ephemeral, so one missed while the subscription was closed
 * cannot be fetched again. Matched by prefix, like the refusals above.
 */
const REPLY_MISSED_PREFIXES = [
	"nostr-tools/nip46: subscription to the remote signer was closed",
	"nostr-tools/nip46: timeout after ",
];

/** What a writer is told when their signer's answer did not arrive. */
export const SIGNER_REPLY_MISSED_NOTICE =
	"Your signer's answer did not reach Nostrlish. It may not have answered within a minute, or Obsidian may have been in the background when it did. Try again.";

/** True when `message` is nostr-tools reporting that the signer's answer did not arrive. */
export function isReplyMissed(message: string): boolean {
	const text = message.trim();
	return REPLY_MISSED_PREFIXES.some((prefix) => text.startsWith(prefix));
}

/** Thrown when a request to the remote signer was sent but its answer never arrived. */
export class SignerReplyMissedError extends Error {
	constructor(readonly signerMessage: string) {
		super(SIGNER_REPLY_MISSED_NOTICE);
		this.name = "SignerReplyMissedError";
	}
}

/**
 * True for the signer errors that explain themselves, so callers report them as they are rather
 * than wrapping them in what they were doing.
 */
export function isSignerProblem(error: unknown): error is SignerConnectionEndedError | SignerReplyMissedError {
	return error instanceof SignerConnectionEndedError || error instanceof SignerReplyMissedError;
}
