// Pure helpers for the NIP-46 remote-signer session. No Obsidian or network access here, so they
// can be unit tested.

/** What saving a private draft (NIP-37) needs from the signer: the draft wrap, and NIP-44 to the user's own key. */
export const DRAFT_PERMS = ["sign_event:31234", "nip44_encrypt", "nip44_decrypt"];

/**
 * NIP-46 permissions Obstrlish asks a remote signer for: long-form articles, Blossom uploads,
 * private drafts, and logging in (NIP-42) to a private relay that asks before taking a draft.
 */
export const REQUESTED_PERMS = ["sign_event:30023", "sign_event:24242", ...DRAFT_PERMS, "sign_event:22242"];

/** What each requested permission is for, in words a writer can check against what their signer shows. */
const PERM_PURPOSES: Record<string, string> = {
	"sign_event:30023": "sign articles",
	"sign_event:24242": "sign image uploads",
	"sign_event:31234": "sign private drafts",
	"nip44_encrypt": "encrypt drafts to your own key",
	"nip44_decrypt": "read your private relay list",
	"sign_event:22242": "log in to a private relay that asks",
};

/**
 * The requested permissions as one phrase, such as "sign articles, sign image uploads and …".
 * Built from the list itself, so the wording shown to the writer cannot fall behind what is asked
 * for. A permission with no purpose recorded is shown by its name.
 */
export function describeRequestedPerms(perms: string[] = REQUESTED_PERMS): string {
	const purposes = perms.map((perm) => PERM_PURPOSES[perm] ?? perm);
	if (purposes.length <= 1) return purposes.join("");
	return `${purposes.slice(0, -1).join(", ")} and ${purposes[purposes.length - 1]}`;
}

/** Client metadata sent to the remote signer so it can label the connection. */
export const CLIENT_METADATA = {
	name: "Obstrlish",
	url: "https://github.com/threenine/obstrlish",
};

/** Relays used for a nostrconnect:// code when the user has not chosen any. */
export const DEFAULT_SIGNER_RELAYS = ["wss://relay.nsec.app"];

/** How long to wait for the remote signer to answer one request. */
export const SIGNER_REQUEST_TIMEOUT_MS = 60_000;

/** How long to wait for a signer to answer a nostrconnect:// code. */
export const NOSTRCONNECT_WAIT_MS = 5 * 60_000;

/**
 * What Obstrlish keeps in data.json about a remote-signer session. Nothing here is secret: the
 * session's client key lives in Obsidian's SecretStorage under `secretIdFor(sessionId)`.
 */
export interface SignerSession {
	/** Random id naming this session's secret in SecretStorage. */
	sessionId: string;
	/** The remote signer's pubkey (hex) that requests are addressed to. */
	bunkerPubkey: string;
	/** Relays the remote signer listens on. */
	relays: string[];
	/** The user's pubkey (hex): the key that signs published events. */
	userPubkey: string;
	/**
	 * The permissions asked for when this session was connected. Sessions saved before drafts were
	 * added have none recorded.
	 */
	perms?: string[];
}

const HEX_64 = /^[0-9a-f]{64}$/;
const SESSION_ID = /^[0-9a-f]{16,64}$/;
const PERM = /^[a-z0-9_]{1,32}(:[0-9]{1,6})?$/;

/** The SecretStorage id for a session's client key. SecretStorage ids are lowercase with dashes. */
export function secretIdFor(sessionId: string): string {
	if (!SESSION_ID.test(sessionId)) {
		throw new Error("Invalid signer session id");
	}
	return `obstrlish-signer-${sessionId}`;
}

/** A new random session id (32 lowercase hex characters). */
export function newSessionId(random: (length: number) => Uint8Array = randomBytes): string {
	return toHexString(random(16));
}

/** Returns the session if `value` is a complete, well-formed session, otherwise null. */
export function parseSession(value: unknown): SignerSession | null {
	if (!value || typeof value !== "object") return null;
	const v = value as Record<string, unknown>;
	if (typeof v.sessionId !== "string" || !SESSION_ID.test(v.sessionId)) return null;
	if (typeof v.bunkerPubkey !== "string" || !HEX_64.test(v.bunkerPubkey)) return null;
	if (typeof v.userPubkey !== "string" || !HEX_64.test(v.userPubkey)) return null;
	if (!Array.isArray(v.relays) || v.relays.length === 0) return null;
	const relays = v.relays.filter(isRelayUrl);
	if (relays.length !== v.relays.length) return null;
	const session: SignerSession = {
		sessionId: v.sessionId,
		bunkerPubkey: v.bunkerPubkey,
		relays,
		userPubkey: v.userPubkey,
	};
	if (Array.isArray(v.perms)) {
		session.perms = v.perms.filter((perm): perm is string => typeof perm === "string" && PERM.test(perm));
	}
	return session;
}

/**
 * True when the session was connected with the permissions drafts need. A session from before
 * drafts were added was not, so the user has to connect the signer again to save drafts.
 */
export function canSaveDrafts(session: SignerSession | null): boolean {
	const perms = session?.perms;
	return Array.isArray(perms) && DRAFT_PERMS.every((perm) => perms.includes(perm));
}

/** Returns the client secret key if `value` is a 64-character hex string, otherwise null. */
export function parseClientSecret(value: string | null | undefined): Uint8Array | null {
	if (!value || !HEX_64.test(value)) return null;
	return hexToBytes(value);
}

/** True for a ws:// or wss:// URL. */
export function isRelayUrl(value: unknown): value is string {
	if (typeof value !== "string") return false;
	try {
		const url = new URL(value);
		return url.protocol === "wss:" || url.protocol === "ws:";
	} catch {
		return false;
	}
}

/** Signer relays from settings, falling back to the defaults when none are valid. */
export function signerRelaysOrDefault(relays: unknown): string[] {
	const valid = Array.isArray(relays) ? relays.filter(isRelayUrl) : [];
	return valid.length > 0 ? valid : [...DEFAULT_SIGNER_RELAYS];
}

export function toHexString(bytes: Uint8Array): string {
	return Array.from(bytes)
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

function hexToBytes(hex: string): Uint8Array {
	const bytes = new Uint8Array(hex.length / 2);
	for (let i = 0; i < bytes.length; i++) {
		bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
	}
	return bytes;
}

function randomBytes(length: number): Uint8Array {
	const bytes = new Uint8Array(length);
	crypto.getRandomValues(bytes);
	return bytes;
}
