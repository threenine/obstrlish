import {App, Notice} from "obsidian";
import {generateSecretKey, getPublicKey} from "nostr-tools";
import {BunkerSigner, BunkerSignerParams, createNostrConnectURI, parseBunkerInput} from "nostr-tools/nip46";
import type NostrArticlePublishPlugin from "../../../main";
import {withPendingNotice} from "../../ui/pending";
import {PublishSigner} from "./PublishSigner";
import {RemoteSigner} from "./RemoteSigner";
import {
	canSaveDrafts,
	CLIENT_METADATA,
	newSessionId,
	NOSTRCONNECT_WAIT_MS,
	parseClientSecret,
	parseSession,
	REQUESTED_PERMS,
	secretIdFor,
	SIGNER_REQUEST_TIMEOUT_MS,
	signerRelaysOrDefault,
	toHexString,
} from "./session";

export type SignerStatus =
	| { kind: "remote"; userPubkey: string; relays: string[] }
	/**
	 * A session is saved and its key is here, but the signer refused a request because it has
	 * ended the connection (revoked, replaced or expired). Kept in memory only: data.json syncs to
	 * other devices, whose own connections may be fine.
	 */
	| { kind: "remote-ended"; userPubkey: string; relays: string[] }
	/** A session is saved in data.json, but its key is not in this device's SecretStorage. */
	| { kind: "remote-unavailable" }
	| { kind: "none" };

export interface PendingNostrConnect {
	/** The nostrconnect:// code to show the user. */
	uri: string;
	/** Resolves once a signer answers the code and the session is saved. */
	done: Promise<void>;
	/** Stops waiting for a signer. */
	cancel(): void;
}

const LOGOUT_WAIT_MS = 5_000;

/**
 * Owns the plugin's signer. A NIP-46 remote signer is used whenever one is connected; the session's
 * client key is kept in Obsidian's SecretStorage (per device, never synced) and only non-secret
 * session details go in data.json.
 */
export class SignerManager {
	private signer: PublishSigner | null = null;
	private bunker: BunkerSigner | null = null;
	/**
	 * Set when the signer refuses because it has ended the connection; cleared when it answers a
	 * request again, or by a new connection.
	 */
	private ended = false;

	constructor(private readonly plugin: NostrArticlePublishPlugin) {}

	private get app(): App {
		return this.plugin.app;
	}

	/** Recreates the signer from saved settings. Called on load and after settings change. */
	async restore(): Promise<void> {
		await this.closeCurrent();
		const session = parseSession(this.plugin.configuration.signer);
		if (session) {
			const secret = parseClientSecret(this.secrets().getSecret(secretIdFor(session.sessionId)));
			if (secret) {
				this.bunker = BunkerSigner.fromBunker(
					secret,
					{pubkey: session.bunkerPubkey, relays: session.relays, secret: null},
					this.bunkerParams(),
				);
				this.signer = this.remoteSigner(this.bunker, session.userPubkey);
			}
		}
	}

	status(): SignerStatus {
		const session = parseSession(this.plugin.configuration.signer);
		if (session) {
			if (!this.bunker) return {kind: "remote-unavailable"};
			return {kind: this.ended ? "remote-ended" : "remote", userPubkey: session.userPubkey, relays: session.relays};
		}
		return {kind: "none"};
	}

	isReady(): boolean {
		return this.signer !== null;
	}

	/**
	 * True when the connected session asked the signer for what private drafts need. A connection
	 * made before drafts were added did not, and has to be made again.
	 */
	canSaveDrafts(): boolean {
		return this.signer !== null && canSaveDrafts(parseSession(this.plugin.configuration.signer));
	}

	/** The active signer, or an error telling the user to connect one. */
	requireSigner(): PublishSigner {
		if (!this.signer) {
			throw new Error("Connect a remote signer in the Nostrlish settings before publishing.");
		}
		return this.signer;
	}

	/** Connects with a bunker:// URI or a NIP-05 address the user pasted. */
	async connectWithBunker(input: string): Promise<void> {
		const pointer = await parseBunkerInput(input.trim());
		if (!pointer) {
			throw new Error("That is not a valid bunker:// URI or NIP-05 address.");
		}
		const clientSecret = generateSecretKey();
		const bunker = BunkerSigner.fromBunker(clientSecret, pointer, this.bunkerParams());
		try {
			await withPendingNotice("Waiting for your signer to approve the connection…", () =>
				bunker.sendRequest("connect", [
					pointer.pubkey,
					pointer.secret ?? "",
					REQUESTED_PERMS.join(","),
					JSON.stringify(CLIENT_METADATA),
				]),
			);
			await bunker.switchRelays();
			const userPubkey = await bunker.getPublicKey();
			await this.saveSession(clientSecret, bunker, userPubkey);
		} catch (error) {
			await bunker.close();
			throw error;
		}
	}

	/** Creates a nostrconnect:// code and waits for a signer to answer it. */
	startNostrConnect(): PendingNostrConnect {
		const clientSecret = generateSecretKey();
		const random = new Uint8Array(16);
		crypto.getRandomValues(random);
		const uri = createNostrConnectURI({
			clientPubkey: getPublicKey(clientSecret),
			relays: signerRelaysOrDefault(this.plugin.configuration.signerRelays),
			secret: toHexString(random),
			perms: REQUESTED_PERMS,
			...CLIENT_METADATA,
		});
		const abort = new AbortController();
		const timer = window.setTimeout(() => abort.abort(), NOSTRCONNECT_WAIT_MS);
		const done = (async () => {
			try {
				const bunker = await BunkerSigner.fromURI(clientSecret, uri, this.bunkerParams(), abort.signal);
				try {
					const userPubkey = await bunker.getPublicKey();
					await this.saveSession(clientSecret, bunker, userPubkey);
				} catch (error) {
					await bunker.close();
					throw error;
				}
			} finally {
				window.clearTimeout(timer);
			}
		})();
		return {uri, done, cancel: () => abort.abort()};
	}

	/** Ends the remote-signer session: logs out, forgets the session key and clears the settings. */
	async disconnect(): Promise<void> {
		const session = parseSession(this.plugin.configuration.signer);
		if (this.bunker) {
			const bunker = this.bunker;
			try {
				await Promise.race([
					bunker.logout(),
					new Promise((_, reject) => window.setTimeout(() => reject(new Error("logout timed out")), LOGOUT_WAIT_MS)),
				]);
			} catch (error) {
				console.warn("Nostrlish: the remote signer did not confirm logout", error);
			}
		}
		if (session) {
			// SecretStorage has no delete: overwrite the key, and never reuse the session id.
			this.secrets().setSecret(secretIdFor(session.sessionId), "");
		}
		this.plugin.configuration.signer = null;
		await this.plugin.saveConfiguration();
		await this.restore();
	}

	/** Closes connections without ending the session, for plugin unload. */
	async close(): Promise<void> {
		await this.closeCurrent();
	}

	private async saveSession(clientSecret: Uint8Array, bunker: BunkerSigner, userPubkey: string): Promise<void> {
		const previous = parseSession(this.plugin.configuration.signer);
		await this.closeCurrent();
		if (previous) {
			this.secrets().setSecret(secretIdFor(previous.sessionId), "");
		}
		const sessionId = newSessionId();
		this.secrets().setSecret(secretIdFor(sessionId), toHexString(clientSecret));
		this.plugin.configuration.signer = {
			sessionId,
			bunkerPubkey: bunker.bp.pubkey,
			relays: [...bunker.bp.relays],
			userPubkey,
			perms: [...REQUESTED_PERMS],
		};
		await this.plugin.saveConfiguration();
		this.bunker = bunker;
		this.signer = this.remoteSigner(bunker, userPubkey);
	}

	private remoteSigner(bunker: BunkerSigner, userPubkey: string): RemoteSigner {
		return new RemoteSigner(bunker, userPubkey, withPendingNotice, (ended) => {
			// Only the current signer changes the session's state, not one replaced since.
			if (this.bunker === bunker) this.ended = ended;
		});
	}

	private async closeCurrent(): Promise<void> {
		const signer = this.signer;
		this.signer = null;
		this.bunker = null;
		this.ended = false;
		if (signer) {
			try {
				await signer.close();
			} catch (error) {
				console.warn("Nostrlish: closing the signer failed", error);
			}
		}
	}

	private secrets() {
		if (!this.app.secretStorage) {
			throw new Error("This version of Obsidian has no secret storage. Update Obsidian to 1.11.4 or later.");
		}
		return this.app.secretStorage;
	}

	private bunkerParams(): BunkerSignerParams {
		return {
			timeout: SIGNER_REQUEST_TIMEOUT_MS,
			onauth: (url: string) => openAuthUrl(url),
		};
	}
}

/** Opens a signer's auth challenge (NIP-46 `auth_url`) in the browser, for http(s) URLs only. */
function openAuthUrl(url: string): void {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		new Notice("Your signer asked for approval with an invalid link.");
		return;
	}
	if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
		new Notice("Your signer asked for approval with a link Nostrlish will not open.");
		return;
	}
	new Notice("Your signer needs approval. Opening it in your browser.");
	window.open(parsed.toString());
}
