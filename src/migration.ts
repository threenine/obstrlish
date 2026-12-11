/**
 * Settings migrations run on load, before defaults are applied.
 */

export interface LegacyKeyMigration {
	/** The saved settings without the legacy `privateKey` field. */
	data: Record<string, unknown> | null;
	/** True when the field was present at all, so the settings must be saved again. */
	changed: boolean;
	/** True when a non-empty key was removed, so the user must be told. */
	removedKey: boolean;
}

/**
 * Removes the `privateKey` field that versions before 0.2.0 used to store a pasted nsec in
 * data.json. Obstrlish now signs only through a remote signer.
 */
export function migrateLegacyKey(raw: unknown): LegacyKeyMigration {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw) || !("privateKey" in raw)) {
		return {data: (raw as Record<string, unknown> | null) ?? null, changed: false, removedKey: false};
	}
	const {privateKey, ...rest} = raw as Record<string, unknown>;
	const removedKey = typeof privateKey === "string" ? privateKey.trim() !== "" : privateKey != null;
	return {data: rest, changed: true, removedKey};
}

export const LEGACY_KEY_REMOVED_NOTICE =
	"Obstrlish removed the private key (nsec) saved in its settings. It now signs only through a remote signer: " +
	"connect one in the Obstrlish settings to publish. If your vault was synced, backed up or committed to Git " +
	"while it held the key, consider the key exposed and rotate it.";
