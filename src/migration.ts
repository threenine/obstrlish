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

/** Settings that held the plugin's own publishing relay list in versions before 0.2.0. */
const LEGACY_RELAY_FIELDS = ["relayConfigurationEnabled", "relayURLs"];

export interface LegacyRelayMigration {
	/** The saved settings without the legacy relay fields. */
	data: Record<string, unknown> | null;
	/** True when a field was present, so the settings must be saved again. */
	changed: boolean;
}

/**
 * Removes `relayConfigurationEnabled` and `relayURLs`. Obstrlish now publishes only to the write
 * relays in the writer's Nostr relay list, so a relay that was only in the old plugin list is no
 * longer published to. The fields are not secret, so the user is not told.
 */
export function migrateLegacyRelays(raw: unknown): LegacyRelayMigration {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
		return {data: (raw as Record<string, unknown> | null) ?? null, changed: false};
	}
	if (!LEGACY_RELAY_FIELDS.some((field) => field in raw)) {
		return {data: raw as Record<string, unknown>, changed: false};
	}
	const rest = {...(raw as Record<string, unknown>)};
	for (const field of LEGACY_RELAY_FIELDS) {
		delete rest[field];
	}
	return {data: rest, changed: true};
}

/** Runs every settings migration. `changed` is true when the settings must be saved again. */
export function migrateSettings(raw: unknown): LegacyKeyMigration {
	const key = migrateLegacyKey(raw);
	const relays = migrateLegacyRelays(key.data);
	return {data: relays.data, changed: key.changed || relays.changed, removedKey: key.removedKey};
}

export const LEGACY_KEY_REMOVED_NOTICE =
	"Obstrlish removed the private key (nsec) saved in its settings. It now signs only through a remote signer: " +
	"connect one in the Obstrlish settings to publish. If your vault was synced, backed up or committed to Git " +
	"while it held the key, consider the key exposed and rotate it.";
