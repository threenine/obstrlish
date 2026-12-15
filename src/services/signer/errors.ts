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
