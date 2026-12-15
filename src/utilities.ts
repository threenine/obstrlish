export const NOSTR_TITLE_TAG = "title";
export const NOSTR_SUMMARY_TAG = "summary";
export const NOSTR_D_TAG = "d";
export const NOSTR_PUBLISHED_AT_TAG = "published_at";
export const NOSTR_TAGS_TAG = "t";
export const NOSTR_IMAGE_TAG = "image";
/** NIP-89: names the app that published an event. */
export const NOSTR_CLIENT_TAG = "client";
export const NOSTRLISH_CLIENT_NAME = "nostrlish";

export function validateURL(url: string): boolean {
	try {
		new URL(url);
		return true;
	} catch {
		return false;
	}
}



